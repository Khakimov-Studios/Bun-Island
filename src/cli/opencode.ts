/** Connects OpenCode 2: a small plugin passes on what it does to the command below. */
export const OPENCODE_HOOK = "opencode-hook";
/** Ends with 2 when the Continue button is pressed. */
export const OPENCODE_WAIT = "opencode-wait";
/** The environment variable that holds the event; unlike arguments, other users cannot read it. */
export const OPENCODE_EVENT = "BUN_ISLAND_EVENT";

/**
 * The plugin, as a file for OpenCode's plugins folder. OpenCode starts one copy for every project it has open, each
 * of which hears about all of them, so the copies share one memory and each event is told only once.
 */
export const plugin = (program: string) => `// Written by \`bun-island opencode on\`. Shows in Bun Island what OpenCode is doing.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const PROGRAM = ${JSON.stringify(program)};
const TOLD = new Set([
  "session.execution.started", "session.execution.succeeded", "session.execution.failed", "session.execution.interrupted",
  "session.tool.called", "session.tool.success", "session.tool.failed", "session.deleted",
  "permission.asked", "permission.replied", "form.created", "form.replied", "form.cancelled",
]);
const shared = (globalThis[Symbol.for("bun-island")] ??= { seen: new Set(), tools: new Map(), sessions: new Map(), waiting: [], busy: false, paused: new Map() });

/** Follows a helper up to the session the user talks to. */
async function lookUp(ctx, id) {
  const known = shared.sessions.get(id);
  if (known) return known;
  let found = { session: id, helper: false, cwd: ctx.location.directory };
  try {
    const answer = await ctx.session.get({ sessionID: id });
    const info = answer.data ?? answer;
    found.cwd = info.location?.directory ?? found.cwd;
    if (info.parentID) found = { ...(await lookUp(ctx, info.parentID)), helper: true };
  } catch {
    return found; // deleted meanwhile
  }
  shared.sessions.set(id, found);
  return found;
}

/** Only short texts: what is written into files stays here. */
function brief(input) {
  const out = {};
  for (const key of ["path", "pattern", "query", "url", "command", "description", "id"]) {
    if (typeof input?.[key] === "string") out[key] = input[key].slice(0, 300);
  }
  const patched = /^\\*\\*\\* (?:Add|Update|Delete) File: (.+)$/m.exec(input?.patchText ?? "");
  if (patched) out.path = patched[1];
  return out;
}

/** How to pass on an event; null when there is nobody to tell. */
function message({ type, data }, about) {
  if (!existsSync(PROGRAM)) return null; // the island was removed
  const tool = shared.tools.get(data.id);
  if (type === "session.tool.success" || type === "session.tool.failed") shared.tools.delete(data.id);
  if (type === "session.deleted") shared.sessions.delete(data.sessionID);
  const event = JSON.stringify({ type, ...about, pid: process.pid, id: data.id, tool, input: brief(data.input) });
  return ["gjs", ["-m", PROGRAM, "${OPENCODE_HOOK}"], { stdio: "ignore", timeout: 3000, env: { ...process.env, ${OPENCODE_EVENT}: event } }];
}

const sessionOf = ({ data }) => data.sessionID ?? data.form?.sessionID;

/** After an interruption: goes on when the Continue button is pressed. */
function offer(ctx, event, about) {
  const id = event.data.sessionID;
  release(id);
  if (about.helper || event.data.reason !== "user") return;
  const call = message(event, about);
  if (!call) return;
  const child = spawn(call[0], ["-m", PROGRAM, "${OPENCODE_WAIT}"], { ...call[2], timeout: undefined });
  shared.paused.set(id, { child, ctx });
  child.on("error", () => {});
  child.on("close", (code) => {
    if (shared.paused.get(id)?.child !== child) return;
    shared.paused.delete(id);
    if (code === 2) ctx.session.prompt({ sessionID: id, text: "Continue where you left off." }).catch(() => {});
  });
}

function release(id) {
  const paused = shared.paused.get(id);
  shared.paused.delete(id);
  paused?.child.kill();
}

/** One after another, so the island hears them in order. OpenCode does not wait for this. */
async function pass(ctx) {
  if (shared.busy) return;
  shared.busy = true;
  while (shared.waiting.length) {
    const about = await lookUp(ctx, sessionOf(shared.waiting[0]));
    const event = shared.waiting.shift();
    const call = event && message(event, about);
    if (!call) continue;
    await new Promise((done) => {
      const child = spawn(call[0], call[1], { ...call[2], detached: true });
      child.on("error", done);
      child.on("close", done);
    });
    if (event.type === "session.execution.interrupted") offer(ctx, event, about);
  }
  shared.busy = false;
}

/** OpenCode may close right after its last news, so tell what is left without letting go. */
function passNow() {
  for (const event of shared.waiting.splice(0)) {
    const call = message(event, shared.sessions.get(sessionOf(event)));
    if (call) spawnSync(...call);
  }
}

function hear(ctx, event) {
  const named = event.type === "session.tool.input.started";
  if ((!named && !TOLD.has(event.type)) || shared.seen.has(event.id)) return;
  shared.seen.add(event.id);
  if (shared.seen.size > 1000) shared.seen.delete(shared.seen.values().next().value);
  if (named) shared.tools.set(event.data.id, event.data.name);
  else if (String(sessionOf(event)).startsWith("ses")) {
    if (event.type === "session.execution.started" || event.type === "session.deleted") release(event.data.sessionID);
    shared.waiting.push(event);
    pass(ctx).catch(() => (shared.busy = false));
  }
}

export default {
  id: "bun-island",
  setup(ctx) {
    const stop = new AbortController();
    (async () => {
      while (!stop.signal.aborted) {
        try {
          for await (const event of ctx.event.subscribe({ signal: stop.signal })) hear(ctx, event);
        } catch {}
        // The stream ends when it cannot keep up: listen again.
        if (!stop.signal.aborted) await new Promise((next) => setTimeout(next, 1000));
      }
    })();
    return () => {
      stop.abort();
      passNow();
      for (const [id, paused] of shared.paused) if (paused.ctx === ctx) release(id);
    };
  },
};
`;
