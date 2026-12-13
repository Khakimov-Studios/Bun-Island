import Clutter from "gi://Clutter";
import Shell from "gi://Shell";
import St from "gi://St";

import { SpringState, type SpringFeel } from "../core/spring";

/** Set from the settings page. */
const tuning = { speed: 1, bounce: true };

export function tuneMotion(speed: "calm" | "normal" | "fast", bounce: boolean): void {
  tuning.speed = { calm: 0.7, normal: 1, fast: 1.45 }[speed];
  tuning.bounce = bounce;
}

export const paced = (ms: number) => Math.round(ms / tuning.speed);

export const OPEN: SpringFeel = { response: 0.42, damping: 0.72 };
export const CLOSE: SpringFeel = { response: 0.36, damping: 0.86 };
export const SNAPPY: SpringFeel = { response: 0.3, damping: 0.78 };
/** For small things that should not bounce. */
export const CALM: SpringFeel = { response: 0.32, damping: 1 };
export const GENTLE: SpringFeel = { response: 0.7, damping: 1 };

const { EASE_OUT_QUAD, EASE_OUT_CUBIC, EASE_OUT_BACK } = Clutter.AnimationMode;

/** Drives any number from JavaScript with a spring, one step per screen frame. */
export class Spring {
  private readonly state: SpringState;
  private readonly timeline: Clutter.Timeline;
  private feel = OPEN;

  constructor(actor: Clutter.Actor, value: number, private readonly apply: (value: number) => void, precision = 0.5) {
    this.state = new SpringState(value, precision);
    this.timeline = new Clutter.Timeline({ actor, duration: 1000, repeat_count: -1 });
    this.timeline.connect("new-frame", () => {
      const ms = (this.timeline.get_delta() * tuning.speed) / St.Settings.get().slow_down_factor;
      const feel = tuning.bounce ? this.feel : { ...this.feel, damping: 1 };
      if (this.state.step(ms, feel)) this.timeline.stop();
      this.apply(this.state.value);
    });
    actor.connect("destroy", () => this.timeline.stop());
  }

  get target(): number {
    return this.state.target;
  }

  get moving(): boolean {
    return this.timeline.is_playing();
  }

  to(target: number, feel: SpringFeel): void {
    this.feel = feel;
    if (target === this.state.target || !Number.isFinite(target)) return;
    if (!St.Settings.get().enable_animations) {
      this.snap(target);
      return;
    }
    this.state.aim(target);
    if (!this.timeline.is_playing()) this.timeline.start();
  }

  snap(value: number): void {
    this.timeline.stop();
    this.state.snap(value);
    this.apply(this.state.value);
  }
}

/** Content comes into focus as it appears and goes out of focus as it leaves. */
export class Focus {
  private readonly blur = new Shell.BlurEffect({ name: "focus", mode: Shell.BlurMode.ACTOR, radius: 0, enabled: false });

  constructor(private readonly actor: Clutter.Actor) {
    actor.set_pivot_point(0.5, 0);
    actor.add_effect(this.blur);
  }

  show(delay: number): void {
    const { actor } = this;
    actor.visible = true;
    if (actor.opacity === 0) {
      actor.set_scale(0.9, 0.9);
      this.blur.radius = 24;
    }
    this.animate(255, 1, 0, delay, 280);
  }

  hide(): void {
    this.animate(0, 0.9, 24, 0, 150);
  }

  private animate(opacity: number, scale: number, radius: number, delay: number, duration: number): void {
    const { actor, blur } = this;
    delay = paced(delay);
    duration = paced(duration);
    blur.enabled = true;
    actor.ease_property("@effects.focus.radius", radius, { delay, duration, mode: EASE_OUT_QUAD });
    actor.ease({
      opacity,
      scale_x: scale,
      scale_y: scale,
      delay,
      duration,
      mode: EASE_OUT_CUBIC,
      // Runs for interrupted animations too, so check where we actually ended up.
      onStopped: (finished: boolean) => {
        if (!finished) return;
        blur.enabled = false; // text is only perfectly sharp without the effect
        actor.visible = opacity > 0;
      },
    } as object);
  }
}

/** Parts rise into place one after another. */
export function cascade(parts: Clutter.Actor[], from: { x?: number; y?: number }, delay = 0): void {
  parts.forEach((part, i) => {
    part.remove_all_transitions();
    part.set({ translation_x: from.x ?? 0, translation_y: from.y ?? 0, opacity: 0 });
    part.ease({
      translation_x: 0,
      translation_y: 0,
      opacity: 255,
      delay: paced(delay + i * 45),
      duration: paced(380),
      mode: EASE_OUT_CUBIC,
    } as object);
  });
}

/** Swings up into view from small, for something worth a look. */
export function entrance(actor: Clutter.Actor, delay: number, spin = 0): void {
  actor.set_pivot_point(0.5, 0.5);
  actor.remove_all_transitions();
  actor.set({ scale_x: 0.3, scale_y: 0.3, rotation_angle_z: spin, opacity: 0 });
  actor.ease({ opacity: 255, delay: paced(delay), duration: paced(200), mode: EASE_OUT_QUAD });
  actor.ease({ scale_x: 1, scale_y: 1, rotation_angle_z: 0, delay: paced(delay), duration: paced(620), mode: EASE_OUT_BACK } as object);
}

/** Buttons sink under the finger and spring back. */
export function pressable(button: St.Button, depth = 0.86): void {
  button.set_pivot_point(0.5, 0.5);
  button.connect("notify::pressed", () => {
    const scale = button.pressed ? depth : 1;
    button.ease({
      scale_x: scale,
      scale_y: scale,
      duration: paced(button.pressed ? 90 : 320),
      mode: button.pressed ? EASE_OUT_QUAD : EASE_OUT_BACK,
    } as object);
  });
}

/** A quick pop, for something that just changed. */
export function pop(actor: Clutter.Actor, from = 0.6): void {
  actor.set_pivot_point(0.5, 0.5);
  actor.remove_all_transitions();
  actor.set_scale(from, from);
  actor.ease({ scale_x: 1, scale_y: 1, duration: paced(380), mode: EASE_OUT_BACK } as object);
}

/** Changes a play/pause icon with a pop; does nothing when it is already right. */
export function swapIcon(button: St.Button, name: string): void {
  const icon = button.child as St.Icon;
  if (icon.icon_name === name) return;
  const first = !icon.mapped;
  icon.icon_name = name;
  if (!first) pop(icon, 0.5);
}
