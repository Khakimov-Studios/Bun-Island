import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Rgb } from "../core/color";
import { paced } from "./motion";

const STEADY = 200;
/** It swings between these with the music. */
const BREATH = [235, 130] as const;

/** Coloured light around the notch. */
export class Glow {
  readonly actor = new St.Widget({ style_class: "bi-glow", opacity: 0 });
  private strength = 0;
  private inhaled = false;

  /** null puts it out. While breathing, each call aims for the other strength, so call it twice a second. */
  set(color: Rgb | null, breathing: boolean, done: () => void): void {
    if (color) this.actor.style = `box-shadow: 0 4px 40px 3px rgba(${color.join(",")}, 0.8);`;
    this.inhaled = !this.inhaled;
    const strength = !color ? 0 : breathing ? BREATH[this.inhaled ? 0 : 1] : STEADY;
    if (strength === this.strength) return;
    this.strength = strength;
    this.actor.ease({
      opacity: strength,
      duration: paced(!color ? 260 : breathing ? 520 : 500),
      mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
      onComplete: done,
    } as object);
  }
}
