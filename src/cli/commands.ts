import { DEFAULT_MINUTES, DEFAULT_TITLE, parseTime, validMinutes, type State } from "../core/day";
import { AGENTS, type AgentName } from "../core/agents";
import { formatAmount, formatRemaining, remainingMs } from "../core/session";

const HELP = `Bun Island

  bun-island on | off                               show or hide the island
  bun-island start ["title"] [--min 25]             start focusing now
  bun-island add "title" [--at 15:00] [--min 25]    plan a task for today
  bun-island next                                   start the next planned task
  bun-island pause                                  pause / resume
  bun-island extend [--min 5]                       add time to the current session
  bun-island shorten [--min 5]                      take time away
  bun-island breaks on|off                          start breaks automatically
  bun-island done                                   finish the current session
  bun-island status                                 show the session and the plan
  bun-island show <name>                            play an animation: connect, disconnect, charging, low, party, unlock, wifi, caps, claude, opencode, asks
  bun-island claude on|off|status                   show what Claude Code does, and its usage limits, in the island
  bun-island opencode on|off|status                 the same for OpenCode
  bun-island clear                                  empty the plan`;

const PREVIEWS = ["connect", "disconnect", "charging", "low", "party", "unlock", "wifi", "caps", "claude", "opencode", "asks"];

/** What the commands need from the system. */
export interface Runtime {
  /** Calls a method of the running extension and returns its answer, if it has one. */
  call(method: string, signature?: string, ...args: (string | number | boolean)[]): unknown;
  /** Switches the extension on or off. */
  enable(on: boolean): void;
  /** Connects a coding agent to the island or takes it off. Returns whether it is connected now. */
  agent(name: AgentName, action: "on" | "off" | "status"): boolean;
  print(text: string): void;
}

/** A problem to tell the user about, without a stack trace. */
export class Failure extends Error {}

function fail(message: string): never {
  throw new Failure(message);
}

const OPTIONS: Record<string, "min" | "at" | "help"> = { "--min": "min", "-m": "min", "--at": "at", "-a": "at", "--help": "help", "-h": "help" };

function parse(args: string[]): { words: string[]; min?: string; at?: string; help: boolean } {
  const out: ReturnType<typeof parse> = { words: [], help: false };
  for (let i = 0; i < args.length; i++) {
    const [flag, inline] = args[i]!.startsWith("--") ? splitOnce(args[i]!) : [args[i]!, undefined];
    const option = OPTIONS[flag];
    if (option === "help") out.help = true;
    else if (option) out[option] = inline ?? args[++i] ?? fail(`${flag} needs a value`);
    else if (flag.startsWith("-") && flag.length > 1) fail(`Unknown option ${flag}\n\n${HELP}`);
    else out.words.push(args[i]!);
  }
  return out;
}

function splitOnce(arg: string): [string, string | undefined] {
  const at = arg.indexOf("=");
  return at < 0 ? [arg, undefined] : [arg.slice(0, at), arg.slice(at + 1)];
}

export function run(argv: string[], { call, enable, agent, print }: Runtime): void {
  const options = parse(argv);
  const [command, ...words] = options.words;
  const title = words.join(" ").trim();
  const minutes = options.min === undefined ? DEFAULT_MINUTES : Number(options.min);
  if (!validMinutes(minutes)) fail("--min must be a whole number between 1 and 1440");
  const at = options.at === undefined ? "" : (parseTime(options.at) ?? fail("--at must be a time like 15:00"));

  switch (options.help ? undefined : command) {
    case "on":
    case "off":
      enable(command === "on");
      break;
    case "start":
      call("Start", "su", title || DEFAULT_TITLE, minutes);
      break;
    case "add":
      if (!title) fail('Give the task a title: bun-island add "Weekly report" --at 15:00');
      call("Add", "ssu", title, at, minutes);
      break;
    case "next":
      call("StartNext");
      break;
    case "pause":
      call("TogglePause");
      break;
    case "extend":
      call("Extend", "i", options.min === undefined ? 5 : minutes);
      break;
    case "shorten":
      call("Extend", "i", -(options.min === undefined ? 5 : minutes));
      break;
    case "breaks":
      if (title !== "on" && title !== "off") fail("Use: bun-island breaks on|off");
      call("SetAutoBreak", "b", title === "on");
      break;
    case "claude":
    case "opencode": {
      const agentName = command as AgentName;
      const name = agentName === "claude" ? "Claude Code" : AGENTS[agentName];
      if (title !== "on" && title !== "off" && title !== "status") fail(`Use: bun-island ${command} on|off|status`);
      const connected = agent(agentName, title);
      print(`${name} is ${connected ? "" : "not "}connected to the island.`);
      if (title === "on") print(command === "opencode" ? "If it is running already, run: opencode service restart" : "If it is open already and nothing shows, start it again.");
      break;
    }
    case "done":
      call("Finish");
      break;
    case "clear":
      call("Clear");
      break;
    case "show":
      if (!PREVIEWS.includes(title)) fail(`Choose one of: ${PREVIEWS.join(", ")}`);
      if (call("Preview", "s", title) === false) fail("A fullscreen window is covering the island. Leave fullscreen and try again.");
      break;
    case "status": {
      const state = JSON.parse(String(call("Status"))) as State;
      const s = state.session;
      print(s ? `${s.pausedAt === null ? "▶" : "⏸"} ${s.title}: ${formatRemaining(remainingMs(s, Date.now()))} left` : "No session running");
      print(`Today: ${state.stats.sessions} sessions, ${formatAmount(state.stats.focusMs)} focused`);
      for (const t of state.tasks) print(`  ${t.at ?? "  ·  "}  ${t.title} (${t.minutes} min)`);
      break;
    }
    default:
      print(HELP);
      if (command && !options.help) fail(`Unknown command "${command}"`);
  }
}
