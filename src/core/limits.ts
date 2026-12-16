/** How much of their usage limits Claude Code and Codex have spent. Plain logic: the files are read elsewhere. */

export type LimitAgent = "claude" | "codex";

export const LIMIT_AGENTS: Record<LimitAgent, string> = { claude: "Claude Code", codex: "Codex" };

export interface LimitWindow {
  /** Length of the window: 300 for five hours, 10080 for a week. */
  minutes: number;
  /** 0 to 1. */
  used: number;
  /** In ms since the epoch; null when it was not told. */
  resetsAt: number | null;
}

export interface Limits {
  /** When it was read from the agent, in ms. */
  at: number;
  /** Shortest first. */
  windows: LimitWindow[];
}

const FIVE_HOURS = 300;
const WEEK = 10_080;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const fraction = (percent: number) => Math.min(1, Math.max(0, percent / 100));
const sorted = (windows: LimitWindow[]) => windows.sort((a, b) => a.minutes - b.minutes);

/** From the JSON Claude Code gives its status line: `rate_limits.five_hour.used_percentage`, `resets_at` in seconds. */
export function fromClaudeStatus(input: unknown, now: number): Limits | null {
  const limits = isObject(input) && isObject(input.rate_limits) ? input.rate_limits : null;
  if (!limits) return null;
  const windows: LimitWindow[] = [];
  for (const [key, minutes] of [["five_hour", FIVE_HOURS], ["seven_day", WEEK]] as const) {
    const window = limits[key];
    const used = isObject(window) ? num(window.used_percentage) : null;
    if (used === null) continue;
    const resets = num((window as Json).resets_at);
    windows.push({ minutes, used: fraction(used), resetsAt: resets === null ? null : resets * 1000 });
  }
  return windows.length ? { at: now, windows: sorted(windows) } : null;
}

/**
 * From the end of a Codex session log: the last `token_count` event that carries `rate_limits`. Older versions of
 * Codex give `resets_in_seconds` from the time of the line instead of `resets_at`.
 */
export function fromCodexLog(text: string): Limits | null {
  const rows = text.split("\n");
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!;
    if (!row.includes('"rate_limits"')) continue;
    let line: unknown;
    try {
      line = JSON.parse(row);
    } catch {
      continue; // cut off at the start of what was read, or still being written
    }
    if (!isObject(line)) continue;
    const payload = isObject(line.payload) ? line.payload : line;
    const limits = isObject(payload.rate_limits) ? payload.rate_limits : null;
    if (!limits) continue;
    const at = typeof line.timestamp === "string" ? Date.parse(line.timestamp) : NaN;
    const windows: LimitWindow[] = [];
    for (const key of ["primary", "secondary"]) {
      const window = limits[key];
      if (!isObject(window)) continue;
      const used = num(window.used_percent);
      const minutes = num(window.window_minutes);
      if (used === null || minutes === null || minutes <= 0) continue;
      const resetsAt = num(window.resets_at);
      const resetsIn = num(window.resets_in_seconds);
      windows.push({
        minutes,
        used: fraction(used),
        resetsAt: resetsAt !== null ? resetsAt * 1000 : resetsIn !== null && !Number.isNaN(at) ? at + resetsIn * 1000 : null,
      });
    }
    if (windows.length) return { at: Number.isNaN(at) ? 0 : at, windows: sorted(windows) };
  }
  return null;
}

/** A saved reading, or null when it is not one. */
export function parseLimits(json: string): Limits | null {
  try {
    const raw: unknown = JSON.parse(json);
    if (!isObject(raw) || num(raw.at) === null || !Array.isArray(raw.windows)) return null;
    const windows = raw.windows.filter(
      (w): w is LimitWindow => isObject(w) && num(w.minutes) !== null && num(w.used) !== null && (w.resetsAt === null || num(w.resetsAt) !== null),
    );
    return windows.length ? { at: raw.at as number, windows: sorted(windows) } : null;
  } catch {
    return null;
  }
}

/** A window that has started again since it was read is empty now. */
export function current(limits: Limits, now: number): LimitWindow[] {
  return limits.windows.map((w) => (w.resetsAt !== null && w.resetsAt <= now ? { minutes: w.minutes, used: 0, resetsAt: null } : w));
}

/** "5-hour", "Weekly", "90-minute". */
export function windowName(minutes: number): string {
  if (minutes === WEEK) return "Weekly";
  if (minutes % 1440 === 0) return `${minutes / 1440}-day`;
  return minutes % 60 === 0 ? `${minutes / 60}-hour` : `${minutes}-minute`;
}

/** "2h 14m", "3d 4h", "40m". */
export function formatReset(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  return hours % 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours / 24}d`;
}

export interface LimitLine {
  name: string;
  percent: string;
  reset: string;
}

/** One line for each window: its name, how much is used, and when it starts again. */
export function limitLines(windows: LimitWindow[], now: number): LimitLine[] {
  return windows.map((w) => ({
    name: windowName(w.minutes),
    percent: `${Math.round(w.used * 100)}%`,
    reset: w.resetsAt === null ? (w.used ? "" : "not started") : `resets in ${formatReset(w.resetsAt - now)}`,
  }));
}

/** The status line command Claude Code ran before, kept in ours as hex so that it is safe in a shell. */
export function toHex(text: string): string {
  return [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(hex: string): string | null {
  if (!/^(?:[0-9a-f]{2})*$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return new TextDecoder().decode(bytes);
}
