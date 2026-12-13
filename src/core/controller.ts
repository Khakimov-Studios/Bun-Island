import { DEFAULT_TITLE, MAX_MINUTES, addTask, localDate, parseTime, rollOver, validMinutes, type State, type Task } from "./day";
import { elapsedMs, remainingMs, startSession, togglePause, type Session } from "./session";
import type { Settings } from "./settings";

/** Every fourth session earns the long break. */
const SESSIONS_PER_LONG_BREAK = 4;
/** A session that ended longer ago than this, while nobody was looking, is not news any more. */
const STALE_MS = 5 * 60_000;

/** The only place state changes. The UI and the D-Bus service both go through here. */
export class Controller {
  constructor(
    public state: State,
    private readonly hooks: {
      changed(state: State): void;
      /** The timer ran out by itself (not the ✓ button). */
      timeUp(session: Session): void;
    },
  ) {}

  get next(): Task | null {
    return this.state.tasks[0] ?? null;
  }

  get settings(): Settings {
    return this.state.settings;
  }

  start(title: string, minutes: number): void {
    if (!validMinutes(minutes)) throw new Error("minutes must be a whole number between 1 and 1440");
    const { session, stats } = this.state;
    this.update({
      stats: session ? this.statsWith(session) : stats, // starting something new ends the current session
      session: startSession(title.trim() || DEFAULT_TITLE, minutes, Date.now()),
    });
  }

  /** Starts the next task, or a plain focus session if the list is empty. */
  startNext(): void {
    if (this.next) this.startTask(0);
    else this.start(DEFAULT_TITLE, this.settings.focusMinutes);
  }

  startTask(index: number): void {
    const task = this.state.tasks[index];
    if (!task) return;
    this.state = { ...this.state, tasks: this.state.tasks.toSpliced(index, 1) };
    this.start(task.title, task.minutes);
  }

  removeTask(index: number): void {
    this.update({ tasks: this.state.tasks.toSpliced(index, 1) });
  }

  /** Adds minutes, or takes them away when negative. Always leaves at least the last minute. */
  extend(minutes: number): void {
    const s = this.state.session;
    if (!s) return;
    const least = Math.min(s.durationMs, elapsedMs(s, Date.now()) + 60_000);
    const durationMs = Math.min(MAX_MINUTES * 60_000, Math.max(least, s.durationMs + minutes * 60_000));
    if (durationMs !== s.durationMs) this.update({ session: { ...s, durationMs } });
  }

  configure(patch: Partial<Settings>): void {
    this.update({ settings: { ...this.settings, ...patch } });
  }

  togglePause(): void {
    if (this.state.session) this.update({ session: togglePause(this.state.session, Date.now()) });
  }

  finish(): void {
    if (this.state.session) this.update({ session: null, stats: this.statsWith(this.state.session) });
  }

  add(title: string, at: string, minutes: number): void {
    if (!title.trim()) throw new Error("title is empty");
    if (!validMinutes(minutes)) throw new Error("minutes must be a whole number between 1 and 1440");
    const time = at === "" ? null : parseTime(at);
    if (at !== "" && time === null) throw new Error(`"${at}" is not a time like 15:00`);
    this.update({ tasks: addTask(this.state.tasks, { title: title.trim(), minutes, at: time }) });
  }

  clear(): void {
    this.update({ tasks: [] });
  }

  /** The computer slept, or its clock was changed, for this long: a running focus session carries on where it was. */
  skip(ms: number): void {
    const s = this.state.session;
    if (s?.kind === "focus" && s.pausedAt === null) this.update({ session: { ...s, startedAt: s.startedAt + ms } });
  }

  /** Called once after loading. Quietly puts away a session that ran out long ago, counting it only on its own day. */
  settle(): void {
    const s = this.state.session;
    if (!s || s.pausedAt !== null) return;
    const now = Date.now();
    const end = s.startedAt + s.pausedMs + s.durationMs;
    if (now - end < STALE_MS) return;
    this.update({ session: null, stats: localDate(end) === localDate(now) ? this.statsWith(s) : this.state.stats });
  }

  /** Called regularly; ends the session when its time is up and rolls the list over at midnight. */
  tick(): void {
    const now = Date.now();
    const rolled = rollOver(this.state, now);
    if (rolled !== this.state) this.update(rolled);
    const s = this.state.session;
    if (s && remainingMs(s, now) === 0) {
      const stats = this.statsWith(s);
      const long = stats.sessions % SESSIONS_PER_LONG_BREAK === 0;
      const rest = s.kind === "focus" && this.settings.autoBreak;
      this.update({
        stats,
        session: rest ? startSession(long ? "Long break" : "Short break", long ? this.settings.longBreak : this.settings.shortBreak, now, "break") : null,
      });
      this.hooks.timeUp(s);
    }
  }

  /** Breaks, and sessions stopped within a minute, do not count. */
  private statsWith(s: Session): State["stats"] {
    const spent = elapsedMs(s, Date.now());
    const { stats } = this.state;
    if (s.kind === "break" || spent < 60_000) return stats;
    return { sessions: stats.sessions + 1, focusMs: stats.focusMs + spent };
  }

  private update(patch: Partial<State>): void {
    this.state = { ...this.state, ...patch };
    this.hooks.changed(this.state);
  }
}
