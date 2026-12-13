import type { Session } from "./session";
import { DEFAULTS, parseSettings, type Settings } from "./settings";

export interface Task {
  title: string;
  minutes: number;
  /** "HH:MM", or null for "any time today". */
  at: string | null;
}

/** Everything the island remembers. Written to disk so it survives screen lock and logout. */
export interface State {
  /** Local date (YYYY-MM-DD) the task list belongs to. */
  date: string;
  tasks: Task[];
  session: Session | null;
  /** Finished focus sessions today. */
  stats: { sessions: number; focusMs: number };
  settings: Settings;
}

export const DEFAULT_TITLE = "Deep work";
export const DEFAULT_MINUTES = 25;
export const MAX_MINUTES = 24 * 60;

export function localDate(now: number): string {
  const d = new Date(now);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

export function emptyState(now: number): State {
  return { date: localDate(now), tasks: [], session: null, stats: { sessions: 0, focusMs: 0 }, settings: DEFAULTS };
}

/** "9:05" → "09:05"; null when it is not a time. */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1]!.padStart(2, "0")}:${m[2]}`;
}

export function validMinutes(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_MINUTES;
}

/** Reads what people type into the notch: "Weekly report 15:00 45m" in any order. */
export function parseTaskInput(text: string, defaultMinutes = DEFAULT_MINUTES): Task | null {
  let at: string | null = null;
  let minutes = defaultMinutes;
  const words = text.trim().split(/\s+/).filter((word) => {
    const time = parseTime(word);
    if (time !== null && at === null) {
      at = time;
      return false;
    }
    const amount = /^(\d+)(m|min|h)$/i.exec(word);
    const value = amount ? Number(amount[1]) * (amount[2]!.toLowerCase() === "h" ? 60 : 1) : 0;
    if (validMinutes(value)) {
      minutes = value;
      return false;
    }
    return true;
  });
  const title = words.join(" ");
  return title ? { title, minutes, at } : null;
}

/** Timed tasks in clock order, then untimed ones in the order they were added. */
export function addTask(tasks: Task[], task: Task): Task[] {
  return [...tasks, task].sort((a, b) => (a.at ?? "99").localeCompare(b.at ?? "99"));
}

/** On a new day yesterday's clock times mean nothing, so unfinished tasks carry over untimed. */
export function rollOver(state: State, now: number): State {
  const today = localDate(now);
  if (state.date === today) return state;
  return { ...state, date: today, stats: { sessions: 0, focusMs: 0 }, tasks: state.tasks.map((t) => ({ ...t, at: null })) };
}

/** Reads saved JSON, falling back to an empty day if it is missing pieces or damaged. */
export function parseState(json: string, now: number): State {
  try {
    const raw = JSON.parse(json) as Partial<State>;
    // A plan beyond repair is no reason to forget the settings too.
    if (typeof raw.date !== "string" || !Array.isArray(raw.tasks)) return { ...emptyState(now), settings: parseSettings(raw.settings ?? raw) };
    const tasks = raw.tasks.filter(
      (t) => typeof t?.title === "string" && validMinutes(t.minutes) && (t.at === null || parseTime(String(t.at)) !== null),
    );
    const s = raw.session;
    const sessionOk =
      !!s && typeof s.title === "string" && s.durationMs > 0 && Number.isFinite(s.startedAt) &&
      Number.isFinite(s.pausedMs) && (s.pausedAt === null || Number.isFinite(s.pausedAt));
    const stats = raw.stats;
    const statsOk = !!stats && Number.isFinite(stats.sessions) && Number.isFinite(stats.focusMs);
    return rollOver(
      {
        date: raw.date,
        tasks,
        // Files written by older versions have no kind, stats or settings.
        session: sessionOk ? { ...s, kind: s.kind === "break" ? "break" : "focus" } : null,
        stats: statsOk ? { sessions: stats.sessions, focusMs: stats.focusMs } : { sessions: 0, focusMs: 0 },
        settings: parseSettings(raw.settings ?? raw), // 0.2 kept autoBreak at the top level
      },
      now,
    );
  } catch {
    return emptyState(now);
  }
}
