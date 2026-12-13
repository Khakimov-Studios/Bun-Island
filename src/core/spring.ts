export interface SpringFeel {
  /** Roughly how long it takes to get there, in seconds. */
  response: number;
  /** 1 stops dead on the target; lower overshoots and settles. */
  damping: number;
}

/**
 * A damped spring, the motion model Apple uses. Unlike a fixed curve it keeps its speed when the target
 * changes halfway, so an interrupted animation bends instead of jerking.
 */
export class SpringState {
  velocity = 0;
  target: number;

  constructor(public value: number, private readonly precision = 0.5) {
    this.target = value;
  }

  /** A number that is none would never leave again, so it is ignored. */
  aim(target: number): void {
    if (Number.isFinite(target)) this.target = target;
  }

  /** Moves forward and reports whether it has come to rest. */
  step(ms: number, { response, damping }: SpringFeel): boolean {
    const stiffness = (2 * Math.PI / response) ** 2;
    const friction = (4 * Math.PI * damping) / response;
    // Small fixed steps stay stable even when frames are dropped.
    for (let left = Math.min(ms, 64) / 1000; left > 0; left -= 0.004) {
      const dt = Math.min(left, 0.004);
      this.velocity += (stiffness * (this.target - this.value) - friction * this.velocity) * dt;
      this.value += this.velocity * dt;
    }
    const resting = Math.abs(this.target - this.value) < this.precision && Math.abs(this.velocity) < this.precision * 10;
    if (resting) this.snap(this.target);
    return resting;
  }

  snap(value: number): void {
    if (!Number.isFinite(value)) return;
    this.value = this.target = value;
    this.velocity = 0;
  }
}
