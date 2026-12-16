/**
 * Connects Claude Code: hooks in its settings.json tell the island what it does, its status line tells it the usage
 * limits, and a skill lets it use the island.
 */

import { fromHex, toHex } from "../core/limits";

/** Claude Code waits for a hook unless it is told not to. The end of a tool may come late; the rest must stay in order. */
const EVENTS: Record<string, { async?: boolean }> = {
  SessionStart: {},
  UserPromptSubmit: {},
  PreToolUse: {},
  PostToolUse: { async: true },
  PostToolUseFailure: { async: true },
  Notification: {},
  Interrupt: {},
  Stop: {},
  SessionEnd: {},
};
/** The commands the hooks run; also how they are recognised later. */
export const HOOK = "claude-hook";
/** Runs beside the work and waits for the Continue button: a hook with asyncRewake wakes Claude Code by ending with 2. */
export const CLAUDE_WAIT = "claude-wait";
/** Run as the status line: saves the usage limits, then shows the status line that was there before, if any. */
export const CLAUDE_STATUS = "claude-status";
const DAY = 86_400;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const quote = (path: string) => `'${path.replaceAll("'", "'\\''")}'`;
const isOurs = (hook: unknown) => isObject(hook) && typeof hook.command === "string" && (hook.command.includes(` ${HOOK} `) || hook.command.includes(` ${CLAUDE_WAIT} `));

/** Settings with the island's hooks added, or brought up to date. `program` is the path of this tool. */
export function connect(settings: Json, program: string): Json {
  const clean = disconnect(settings);
  const hooks: Json = { ...(clean.hooks as Json | undefined) };
  // Silent and never failing, also when the island has been removed since.
  const command = `test -f ${quote(program)} && gjs -m ${quote(program)} ${HOOK} >/dev/null 2>&1 || true`;
  const wait = `test -f ${quote(program)} || exit 0; gjs -m ${quote(program)} ${CLAUDE_WAIT} 2>/dev/null; test $? = 2 && exit 2; exit 0`;
  for (const [event, extra] of Object.entries(EVENTS)) {
    const groups = hooks[event];
    const ours: Json[] = [{ type: "command", command, timeout: 5, ...extra }];
    if (event === "UserPromptSubmit") ours.push({ type: "command", command: wait, timeout: DAY, asyncRewake: true });
    hooks[event] = [...(Array.isArray(groups) ? groups : []), { hooks: ours }];
  }
  return { ...clean, hooks, statusLine: statusLine(clean.statusLine, program) };
}

/** Ours, with the one it replaces inside, so that it still shows and comes back later. */
function statusLine(before: unknown, program: string): Json {
  const kept = isObject(before) ? before : {};
  const inside = isObject(before) ? ` ${toHex(JSON.stringify(before))}` : "";
  const command = `test -f ${quote(program)} && gjs -m ${quote(program)} ${CLAUDE_STATUS}${inside} 2>/dev/null || true`;
  return { ...kept, type: "command", command };
}

/** The status line inside ours: undefined when there was none, null when this is not ours. */
function ownStatusLine(value: unknown): Json | undefined | null {
  if (!isObject(value) || typeof value.command !== "string") return null;
  const match = new RegExp(` ${CLAUDE_STATUS}(?: ([0-9a-f]+))? `).exec(value.command);
  if (!match) return null;
  if (!match[1]) return undefined;
  const before = fromHex(match[1]);
  try {
    const parsed: unknown = before === null ? null : JSON.parse(before);
    return isObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** The status line command to run after ours, from its arguments. */
export function earlierStatusLine(hex: string | undefined): string | null {
  const before = hex ? fromHex(hex) : null;
  try {
    const parsed: unknown = before === null ? null : JSON.parse(before);
    return isObject(parsed) && typeof parsed.command === "string" ? parsed.command : null;
  } catch {
    return null;
  }
}

/** Takes out only what connect() put in. */
export function disconnect(settings: Json): Json {
  const before = ownStatusLine(settings.statusLine);
  if (before !== null) {
    settings = { ...settings };
    if (before) settings.statusLine = before;
    else delete settings.statusLine;
  }
  const { hooks } = settings;
  if (hooks === undefined) return settings;
  if (!isObject(hooks)) throw new Error('"hooks" is not an object');
  const kept: Json = {};
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) {
      kept[event] = groups;
      continue;
    }
    const others = groups.flatMap((group: unknown) => {
      if (!isObject(group) || !Array.isArray(group.hooks) || !group.hooks.some(isOurs)) return [group];
      const left = group.hooks.filter((hook) => !isOurs(hook));
      return left.length ? [{ ...group, hooks: left }] : [];
    });
    if (others.length || !groups.length) kept[event] = others;
  }
  const out: Json = { ...settings, hooks: kept };
  if (!Object.keys(kept).length) delete out.hooks;
  return out;
}

export const isConnected = (settings: Json) =>
  isObject(settings.hooks) && Object.values(settings.hooks).flat().some((group) => isObject(group) && Array.isArray(group.hooks) && group.hooks.some(isOurs));

/** Teaches an agent the commands of the island. */
export const skill = (program: string) => `---
name: bun-island
description: Control Bun Island, the Dynamic Island at the top of this GNOME desktop. Use when the user asks to start, pause, extend or finish a focus session or timer, to plan a task for today, to see the plan, or to connect or disconnect Claude Code or OpenCode and the island.
---

# Bun Island

Run the commands below as \`gjs -m ${quote(program)} <command>\`.

| Command | What it does |
| --- | --- |
| \`start "Title" --min 25\` | start a focus session now |
| \`pause\` | pause or resume it |
| \`extend --min 5\`, \`shorten --min 5\` | change its length |
| \`done\` | finish it |
| \`add "Title" --at 15:00 --min 45\` | plan a task for today (\`--at\` is optional) |
| \`next\` | start the next planned task |
| \`status\` | show the session and the plan |
| \`claude status\`, \`claude on\`, \`claude off\` | whether the island shows what Claude Code does |
| \`opencode status\`, \`opencode on\`, \`opencode off\` | the same for OpenCode |

- A focus session may hide windows and silence notifications, so start one only when the user asks.
- \`clear\` empties the whole plan: ask first.
- What you read, write and run appears in the island by itself. Do not announce it.
`;
