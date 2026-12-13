/** What a coding agent such as Claude Code is doing. Knows nothing of GNOME or of how the news arrives. */

export const AGENTS = { claude: "Claude", opencode: "OpenCode" } as const;
export type AgentName = keyof typeof AGENTS;

export interface AgentEvent {
  agent: AgentName;
  /**
   * "tool" begins a tool and "toolDone" ends it; "asks" waits for the user until "answered";
   * "idle" stops quietly, "done" proudly, "failed" with an error; "resumable" says that it can be told to go on; "end" is the agent closing.
   */
  kind: "start" | "prompt" | "tool" | "toolDone" | "asks" | "answered" | "idle" | "done" | "failed" | "resumable" | "end";
  session: string;
  /** Folder it works in. */
  cwd: string;
  /** Process of the agent; 0 when unknown. */
  pid: number;
  /** File the agent writes its conversation to, where an interruption can be found; empty when it tells of those itself. */
  transcript: string;
  /** Comes from a helper the agent started, not from the agent itself. */
  helper: boolean;
  /** For tools: which one, and what to show, such as "Read index.ts". */
  id: string;
  label: string;
  /** The tool waits for an answer from the user. */
  question: boolean;
}

export interface AgentNews {
  agent: AgentName;
  kind: "done" | "failed" | "asks";
  project: string;
}

export interface AgentView {
  agent: AgentName;
  label: string;
  asks: boolean;
  /** Stopped by the user not long ago, and able to go on. */
  paused: boolean;
  /** When it began the work it is doing. */
  since: number;
}

export interface AgentStep {
  label: string;
  at: number;
}

/** Everything the open notch tells about an agent. */
export interface AgentDetail extends AgentView {
  project: string;
  status: Session["status"];
  /** How the last work ended; "stopped" by the user or with its terminal. */
  outcome: Outcome;
  /** When it ended. */
  until: number;
  /** What it did before, latest first. */
  steps: AgentStep[];
  /** Whether it can be told to go on, or has just been told. */
  resume: "no" | "ready" | "told";
  /** The other agents that are busy. */
  others: (AgentView & { project: string })[];
}

type Outcome = "done" | "failed" | "stopped";

interface Session {
  id: string;
  agent: AgentName;
  status: "idle" | "working" | "asks";
  label: string;
  since: number;
  /** Last heard of. */
  at: number;
  /** Tools that are running. */
  running: Set<string>;
  /** The tool that asked; empty when the question came from elsewhere. */
  asked: string;
  cwd: string;
  pid: number;
  transcript: string;
  outcome: Outcome;
  until: number;
  resumable: boolean;
  /** When it was told to go on; 0 when it was not. */
  told: number;
  /** Latest first. */
  steps: AgentStep[];
}

const THINKING = "Thinking…";
/** A tool that is done stays readable for this long. */
const LINGER_MS = 1500;
const MAX_LABEL = 60;
const MAX_STEPS = 5;
/** News of an agent that has just finished still comes before other things. */
const FRESH_MS = 10_000;
/** A paused agent keeps its place in the notch for this long; its page can make it go on at any time. */
const PAUSED_MS = 120_000;
/** An agent that was told to go on does so well within this time, or not at all. */
const TOLD_MS = 6000;

const basename = (path: string) => path.replace(/[/\\]+$/, "").split(/[/\\]/).pop() ?? "";

/** Several agents may run at once, in different terminals. */
export class Agents {
  private readonly sessions = new Map<string, Session>();
  /** The one that worked last, also when it is closed by now. */
  private last: Session | null = null;

  /** Returns what is worth telling the user loudly. */
  handle(event: AgentEvent, now: number): AgentNews | null {
    if (event.kind === "end") {
      const closed = this.sessions.get(event.session);
      if (closed) {
        rest(closed, now);
        closed.resumable = false;
      }
      this.sessions.delete(event.session);
      return null;
    }
    let s = this.sessions.get(event.session);
    if (!s) {
      s = { id: event.session, agent: event.agent, status: "idle", label: THINKING, since: now, at: now, running: new Set(), asked: "", cwd: "", pid: 0, transcript: "", outcome: "stopped", until: 0, resumable: false, told: 0, steps: [] };
      this.sessions.set(event.session, s);
    }
    s.cwd = event.cwd || s.cwd;
    s.pid = event.pid || s.pid;
    s.transcript = event.transcript || s.transcript;
    if (event.kind === "resumable") {
      s.resumable = true;
      return null;
    }
    // Helpers may go on in the background after the agent has finished; nobody would say when they stop.
    if (event.helper && s.status === "idle" && event.kind !== "asks") return null;

    const project = basename(s.cwd);
    switch (event.kind) {
      case "start":
        rest(s, now);
        break;
      case "prompt":
        rest(s, now);
        Object.assign(s, { status: "working", since: now, label: THINKING, steps: [], told: 0 });
        this.last = s;
        break;
      case "tool":
        this.last = s;
        s.steps = [{ label: event.label, at: now }, ...s.steps].slice(0, MAX_STEPS);
        if (s.status === "idle") s.since = now; // the island was switched on halfway
        s.running.add(event.id);
        s.label = event.label;
        s.at = now;
        if (event.question) {
          s.asked = event.id;
          return ask(s, project);
        }
        if (s.status === "idle") s.status = "working";
        break;
      case "toolDone":
        // Told in the background, so it may arrive after later news.
        if (!s.running.delete(event.id)) return null;
        if (s.status === "asks" && (!s.asked || s.asked === event.id)) Object.assign(s, { status: "working", asked: "" });
        break;
      case "asks":
        s.at = now;
        return ask(s, project);
      case "answered":
        if (s.status === "asks") Object.assign(s, { status: "working", asked: "" });
        break;
      case "idle":
        if (s.status !== "idle") this.last = s;
        rest(s, now);
        break;
      case "done":
      case "failed":
        rest(s, now, event.kind);
        s.resumable = false;
        this.last = s;
        s.at = now;
        return { agent: s.agent, kind: event.kind, project };
    }
    s.at = now;
    return null;
  }

  /** What to show: a question before work, and the latest work before older. */
  view(now: number): AgentView | null {
    const s = this.busiest() ?? (this.last && isPaused(this.last, now) ? this.last : null);
    return s && look(s, now);
  }

  /** Marks the agent of detail() as told to go on. Returns its session, or null when it cannot. */
  resume(now: number): string | null {
    const s = this.busiest() ? null : this.last;
    if (!s || !canResume(s)) return null;
    s.told = now;
    return s.id;
  }

  private busiest(): Session | null {
    let best: Session | null = null;
    for (const s of this.sessions.values()) {
      if (s.status === "idle") continue;
      if (!best || (s.status === best.status ? s.at > best.at : s.status === "asks")) best = s;
    }
    return best;
  }

  /** Whether an agent is the most interesting thing going on. */
  leads(now: number): boolean {
    return !!this.view(now) || (!!this.last && this.last.outcome !== "stopped" && now - this.last.until < FRESH_MS);
  }

  /** The agent of view(), or else the one that worked last. */
  detail(now: number): AgentDetail | null {
    const s = this.busiest() ?? this.last;
    if (!s) return null;
    const seen = look(s, now);
    const others = [...this.sessions.values()].filter((other) => other !== s && other.status !== "idle").sort((a, b) => b.at - a.at);
    return {
      ...seen,
      project: basename(s.cwd),
      status: s.status,
      outcome: s.outcome,
      until: s.until,
      resume: !canResume(s) ? "no" : now - s.told < TOLD_MS ? "told" : "ready",
      steps: s.steps.slice(s.status !== "idle" && s.steps[0]?.label === seen.label ? 1 : 0),
      others: others.map((other) => ({ ...look(other, now), project: basename(other.cwd) })),
    };
  }

  /**
   * Nobody tells when an agent is killed, or interrupted with Escape. Forgets those whose process is gone and
   * stops those whose conversation ends in an interruption.
   */
  check(alive: (pid: number) => boolean, tail: (path: string) => string): void {
    for (const [id, s] of this.sessions) {
      if (s.pid && !alive(s.pid)) {
        rest(s, s.at);
        s.resumable = false;
        this.sessions.delete(id);
      } else if (s.status !== "idle" && s.transcript && interruptedAfter(tail(s.transcript), s.at)) rest(s, s.at);
    }
  }
}

const canResume = (s: Session) => s.status === "idle" && s.outcome === "stopped" && s.resumable;
const isPaused = (s: Session, now: number) => canResume(s) && now - Math.max(s.until, s.told) < PAUSED_MS;

function look(s: Session, now: number): AgentView {
  const asks = s.status === "asks";
  const paused = isPaused(s, now);
  const label = paused ? `${AGENTS[s.agent]} paused` : asks ? `${AGENTS[s.agent]} needs you` : s.running.size === 0 && now - s.at > LINGER_MS ? THINKING : s.label;
  return { agent: s.agent, label, asks, paused, since: s.since };
}

function rest(s: Session, now: number, outcome: Outcome = "stopped"): void {
  if (s.status !== "idle") Object.assign(s, { outcome, until: now });
  s.status = "idle";
  s.asked = "";
  s.running.clear();
}

function ask(s: Session, project: string): AgentNews | null {
  if (s.status === "asks") return null; // said already
  s.status = "asks";
  return { agent: s.agent, kind: "asks", project };
}

/** Reads the last lines of a conversation; the first of them may be cut in half. */
export function interruptedAfter(tail: string, time: number): boolean {
  return tail.split("\n").some((line) => {
    if (!line.includes("[Request interrupted by user")) return false;
    try {
      const entry = JSON.parse(line) as { type?: string; timestamp?: string; message?: { content?: unknown } };
      const { content } = entry.message ?? {};
      const texts = Array.isArray(content) ? content.map((part) => (part as { text?: unknown } | null)?.text) : [content];
      return entry.type === "user" && Date.parse(entry.timestamp ?? "") > time && texts.some((t) => typeof t === "string" && t.startsWith("[Request interrupted by user"));
    } catch {
      return false;
    }
  });
}

/** Tools of Claude Code that wait for an answer. */
const QUESTIONS = ["AskUserQuestion", "ExitPlanMode"];

/** Turns what Claude Code gives its hooks into an event. Null for what does not matter here. */
export function fromClaude(raw: unknown, pid: number): AgentEvent | null {
  const hook = record(raw);
  const tool = text(hook.tool_name);
  const session = text(hook.session_id);
  const kind = claudeKind(hook);
  if (!kind || !session) return null;
  return {
    agent: "claude",
    kind,
    session,
    pid,
    cwd: text(hook.cwd),
    transcript: text(hook.transcript_path),
    helper: !!hook.agent_id,
    id: text(hook.tool_use_id),
    label: kind === "tool" ? describeTool(tool, record(hook.tool_input)) : "",
    question: kind === "tool" && QUESTIONS.includes(tool),
  };
}

function claudeKind(hook: Record<string, unknown>): AgentEvent["kind"] | null {
  switch (hook.hook_event_name) {
    case "SessionStart":
      return hook.source === "compact" ? null : "start"; // compacting happens in the middle of work
    case "UserPromptSubmit":
      return "prompt";
    case "PreToolUse":
      return "tool";
    case "PostToolUse":
      return "toolDone";
    case "PostToolUseFailure":
      return hook.is_interrupt ? "idle" : "toolDone";
    case "Notification":
      if (hook.notification_type === "permission_prompt" || hook.notification_type === "elicitation_dialog") return "asks";
      return hook.notification_type === "idle_prompt" ? "idle" : null;
    case "Interrupt":
      return "idle";
    case "Stop":
      return "done";
    case "SessionEnd":
      return "end";
    default:
      return null;
  }
}

/** What the plugin of src/cli/opencode.ts sends along with the type of an event of OpenCode. */
const OPENCODE_KINDS: Record<string, AgentEvent["kind"]> = {
  "session.execution.started": "prompt",
  "session.execution.succeeded": "done",
  "session.execution.failed": "failed",
  "session.execution.interrupted": "idle",
  "session.tool.called": "tool",
  "session.tool.success": "toolDone",
  "session.tool.failed": "toolDone",
  "permission.asked": "asks",
  "permission.replied": "answered",
  "form.created": "asks",
  "form.replied": "answered",
  "form.cancelled": "answered",
  "session.deleted": "end",
};

/** The tools of OpenCode by the names Claude Code has for them. */
const OPENCODE_TOOLS: Record<string, string> = {
  read: "Read",
  write: "Write",
  edit: "Edit",
  patch: "Edit",
  shell: "Bash",
  grep: "Grep",
  glob: "Glob",
  webfetch: "WebFetch",
  websearch: "WebSearch",
  subagent: "Agent",
  skill: "Skill",
  question: "AskUserQuestion",
};

export function fromOpenCode(raw: unknown): AgentEvent | null {
  const event = record(raw);
  const type = text(event.type);
  const kind = Object.hasOwn(OPENCODE_KINDS, type) ? OPENCODE_KINDS[type]! : null;
  const session = text(event.session);
  const helper = event.helper === true;
  if (!kind || !session) return null;
  // A helper that starts or stops says nothing about the agent it works for.
  if (helper && (type.startsWith("session.execution.") || kind === "end")) return null;
  const tool = text(event.tool);
  const input = record(event.input);
  const name = Object.hasOwn(OPENCODE_TOOLS, tool) ? OPENCODE_TOOLS[tool]! : tool;
  return {
    agent: "opencode",
    kind,
    session,
    helper,
    cwd: text(event.cwd),
    pid: typeof event.pid === "number" ? event.pid : 0,
    transcript: "",
    id: text(event.id),
    label: kind === "tool" ? describeTool(name, { ...input, file_path: input.path, skill: input.id }) : "",
    question: kind === "tool" && QUESTIONS.includes(name),
  };
}

/** "Read index.ts", "Write Hello.tsx", "Install packages". */
export function describeTool(tool: string, input: Record<string, unknown>): string {
  const [verb, object] = words(tool, input);
  const line = `${verb} ${object}`.replace(/\s+/g, " ").trim();
  const letters = [...line];
  return letters.length > MAX_LABEL ? `${letters.slice(0, MAX_LABEL - 1).join("")}…` : line;
}

function words(tool: string, input: Record<string, unknown>): [string, string] {
  const file = basename(text(input.file_path) || text(input.notebook_path));
  switch (tool) {
    case "MultiEdit":
    case "NotebookEdit":
      return ["Edit", file];
    case "Bash":
      // The command itself could hold a password, and this is on screen for all to see: only its first word.
      if (input.description) return [text(input.description), ""];
      return ["Run", basename(text(input.command).trim().split(/\s/)[0]!.replace(/^\w+=.*/, "command"))];
    case "Grep":
    case "Glob":
      return ["Search", text(input.pattern)];
    case "WebSearch":
      return ["Search", text(input.query)];
    case "WebFetch":
      return ["Fetch", /^\w+:\/\/(?:[^/@]*@)?([^/:?#]+)/.exec(text(input.url))?.[1] ?? ""];
    case "Task":
    case "Agent":
      return ["Agent", text(input.description)];
    case "AskUserQuestion":
      return ["Question", ""];
    case "execute":
      return ["Run code", ""];
    case "Skill":
      return ["Skill", text(input.skill)];
  }
  if (tool.startsWith("mcp__")) return [tool.split("__").slice(1).join(" ").replaceAll("_", " "), ""];
  return [tool, file];
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const record = (value: unknown) => (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
