/** A focus session. Pure data + functions, so it can be tested without GNOME. All times are epoch ms. */
export interface Session {
  kind: "focus" | "break";
  title: string;
  durationMs: number;
  startedAt: number;
  /** Set while paused. */
  pausedAt: number | null;
  /** Total time spent in pauses that have already ended. */
  pausedMs: number;
}

export function startSession(title: string, minutes: number, now: number, kind: Session["kind"] = "focus"): Session {
  return { kind, title, durationMs: minutes * 60_000, startedAt: now, pausedAt: null, pausedMs: 0 };
}

export function togglePause(s: Session, now: number): Session {
  return s.pausedAt === null
    ? { ...s, pausedAt: now }
    : { ...s, pausedAt: null, pausedMs: s.pausedMs + (now - s.pausedAt) };
}

export function remainingMs(s: Session, now: number): number {
  const elapsed = (s.pausedAt ?? now) - s.startedAt - s.pausedMs;
  return Math.min(s.durationMs, Math.max(0, s.durationMs - elapsed));
}

/** 0 at the start, 1 when the time is up. */
export function progress(s: Session, now: number): number {
  return 1 - remainingMs(s, now) / s.durationMs;
}

export function endsAt(s: Session, now: number): number {
  return now + remainingMs(s, now);
}

/** Time actually spent, not counting pauses. */
export function elapsedMs(s: Session, now: number): number {
  return s.durationMs - remainingMs(s, now);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 1081000 → "18:01", 3723000 → "1:02:03" */
export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(total % 60)}` : `${pad(m)}:${pad(total % 60)}`;
}

export function formatClock(epochMs: number): string {
  const d = new Date(epochMs);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 4500000 → "1h 15m", 300000 → "5m" */
export function formatAmount(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  if (h === 0) return `${minutes}m`;
  return minutes % 60 === 0 ? `${h}h` : `${h}h ${minutes % 60}m`;
}
