/** Moves a level (1 is 100%) by a step. Never past max, but one that is already beyond it stays put instead of dropping. */
export function stepLevel(now: number, by: number, max = 1): number {
  return by > 0 ? Math.max(now, Math.min(max, now + by)) : Math.max(0, now + by);
}
