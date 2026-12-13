import Clutter from "gi://Clutter";
import St from "gi://St";

import { AGENTS, type AgentDetail, type AgentName, type Agents } from "../../core/agents";
import { formatRemaining } from "../../core/session";
import { AgentMark } from "../agent-mark";
import { cascade, entrance, pressable } from "../motion";
import { WIDTH, column, label, lines, row, setText, stack, type Page } from "../widgets";

/** The tray is a capsule of 72, with 2 above and 8 below. */
const PLAIN = 82;
const ROW = 28;
/** Above and below the rows: 4 and 14. */
const FRAME = 18;
const MAX_STEPS = 4;
const MAX_OTHERS = 2;

const ENDED = { done: "Finished", failed: "Stopped by an error", stopped: "Stopped" } as const;

/** By the first word of what is being done. */
const ICONS: Record<string, string> = {
  Read: "document-open-symbolic",
  Write: "document-edit-symbolic",
  Edit: "document-edit-symbolic",
  Search: "system-search-symbolic",
  Fetch: "web-browser-symbolic",
};

interface Line {
  icon: string;
  text: string;
  detail: string;
}

/** What a coding agent is doing, and did just before. */
export class AiPage implements Page {
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly marks: Record<AgentName, AgentMark>;
  private readonly top: St.BoxLayout;
  private readonly status = label("bi-meta");
  private readonly heading = label("bi-heading");
  private readonly time = label("bi-ai-time");
  /** Tells a paused agent to go on. */
  private readonly resume: St.Button;
  private readonly resumeText = label("bi-ai-resume-text");
  private readonly list: St.BoxLayout;
  private readonly rows: { actor: St.BoxLayout; icon: St.Icon; text: St.Label; detail: St.Label }[];
  private shownRows = 0;
  private shownStep = 0;

  constructor(private readonly agents: Agents, s: number, private readonly onResize: () => void, onResume: () => void) {
    this.marks = { claude: new AgentMark("claude", 56 * s, 1), opencode: new AgentMark("opencode", 56 * s, 1) };
    const mark = stack(Object.values(this.marks).map((m) => m.actor), { y_align: Clutter.ActorAlign.CENTER });
    const text = lines("bi-focus-text", [this.status, this.heading]);
    const face = row("bi-ai-resume-face", [new St.Icon({ icon_name: "media-playback-start-symbolic", icon_size: 18, y_align: Clutter.ActorAlign.CENTER }), this.resumeText]);
    this.resume = new St.Button({ style_class: "bi-ai-resume", child: face, can_focus: true, accessible_name: "Continue", visible: false, y_align: Clutter.ActorAlign.CENTER });
    this.resume.connect("clicked", onResume);
    pressable(this.resume, 0.94);
    this.top = row("bi-focus-top bi-ai-top", [mark, text, this.time, this.resume]);

    this.rows = Array.from({ length: MAX_STEPS + MAX_OTHERS }, () => {
      const icon = new St.Icon({ style_class: "bi-ai-step-icon", icon_size: 14, y_align: Clutter.ActorAlign.CENTER });
      const [text, detail] = [label("bi-row-title", { x_expand: true }), label("bi-meta")];
      return { actor: row("bi-ai-step", [icon, text, detail], { height: ROW * s, visible: false }), icon, text, detail };
    });
    this.list = column("bi-ai-steps", this.rows.map((r) => r.actor), { visible: false });

    this.actor = column("bi-page", [this.top, this.list], { width: WIDTH * s });
    this.parts = [mark, text, this.time, this.resume, this.list];
  }

  get height(): number {
    return this.shownRows ? PLAIN + FRAME + this.shownRows * ROW : PLAIN;
  }

  appear(): void {
    for (const mark of Object.values(this.marks)) if (mark.actor.visible) mark.bloom();
  }

  tick(): void {
    const working = this.agents.view(Date.now());
    for (const [name, mark] of Object.entries(this.marks)) {
      if (name === working?.agent && !working.paused) mark.flicker();
      else mark.settle();
    }
  }

  refresh(): void {
    const now = Date.now();
    const detail = this.agents.detail(now);
    for (const [name, mark] of Object.entries(this.marks)) mark.actor.visible = name === (detail?.agent ?? "claude");
    const busy = !!detail && detail.status !== "idle";
    const { resume = "no" } = detail ?? {};
    const took = detail && resume !== "no" ? ` · ${formatRemaining(detail.until - detail.since)}` : "";
    setText(this.status, detail ? `${AGENTS[detail.agent]}${detail.project && ` · ${detail.project}`}${took}` : "Claude Code and OpenCode");
    setText(this.heading, !detail ? "Nobody is working" : detail.asks ? "Waiting for your answer" : busy ? detail.label : resume === "told" ? "Going on…" : resume === "ready" ? "Paused" : ENDED[detail.outcome]);
    setText(this.time, detail ? formatRemaining((busy ? now : detail.until) - detail.since) : "");
    this.offer(resume, detail?.agent ?? "claude");
    const style = `bi-focus-top bi-ai-top${detail?.asks ? " asks" : ""}`;
    if (this.top.style_class !== style) this.top.style_class = style;
    this.fill(detail ? toLines(detail, now) : []);

    const step = detail?.steps[0]?.at ?? 0;
    if (step !== this.shownStep && this.list.mapped) cascade(this.rows.slice(0, this.shownRows).map((r) => r.actor), { y: -10 });
    this.shownStep = step;
  }

  private offer(resume: AgentDetail["resume"], agent: AgentName): void {
    const fresh = !this.resume.visible && resume !== "no";
    this.resume.visible = resume !== "no";
    this.time.visible = resume === "no";
    if (resume === "no") return;
    const style = `bi-ai-resume ${agent}`;
    if (this.resume.style_class !== style) this.resume.style_class = style;
    this.resume.reactive = resume === "ready";
    this.resume.opacity = resume === "ready" ? 255 : 130;
    setText(this.resumeText, "Continue");
    if (fresh && this.resume.mapped) entrance(this.resume, 0);
  }

  private fill(wanted: Line[]): void {
    this.rows.forEach((r, i) => {
      const line = wanted[i];
      r.actor.visible = !!line;
      if (!line) return;
      if (r.icon.icon_name !== line.icon) r.icon.icon_name = line.icon;
      setText(r.text, line.text);
      setText(r.detail, line.detail);
    });
    if (wanted.length === this.shownRows) return;
    this.shownRows = wanted.length;
    this.list.visible = wanted.length > 0;
    this.onResize();
  }
}

/** Other agents first, as they are still at it. */
function toLines({ steps, others }: AgentDetail, now: number): Line[] {
  return [
    ...others.slice(0, MAX_OTHERS).map((other) => ({
      icon: "system-run-symbolic",
      text: `${AGENTS[other.agent]} · ${other.asks ? "needs you" : other.label}`,
      detail: other.project,
    })),
    ...steps.slice(0, MAX_STEPS).map((step) => ({
      icon: ICONS[step.label.split(" ")[0]!] ?? "utilities-terminal-symbolic",
      text: step.label,
      detail: ago(now - step.at),
    })),
  ];
}

function ago(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  return seconds < 3600 ? `${Math.floor(seconds / 60)}m ago` : `${Math.floor(seconds / 3600)}h ago`;
}
