import type Cairo from "cairo";
import St from "gi://St";

import type { Rgb } from "../core/color";
import { ACCENTS } from "../core/settings";
import { GENTLE, Spring } from "./motion";

/** A circular progress ring. `fraction` is how much of the circle is lit, clockwise from the top. */
export class Ring {
  readonly actor: St.DrawingArea;
  private fraction = 0;
  private readonly spring: Spring;
  private dimmed = false;
  private color: Rgb = ACCENTS.white;

  constructor(size: number, private readonly stroke: number) {
    this.actor = new St.DrawingArea({ width: size, height: size });
    this.actor.connect("repaint", () => this.paint());
    this.spring = new Spring(this.actor, 0, (value) => {
      this.fraction = value;
      this.actor.queue_repaint();
    }, 0.001);
  }

  /** Draws itself again from empty. */
  sweep(): void {
    const { target } = this.spring;
    this.spring.snap(0);
    this.spring.to(target, GENTLE);
  }

  set(fraction: number, dimmed: boolean, color: Rgb): void {
    if (this.actor.mapped) this.spring.to(fraction, GENTLE);
    else this.spring.snap(fraction);
    if (dimmed === this.dimmed && color === this.color) return;
    this.dimmed = dimmed;
    this.color = color;
    this.actor.queue_repaint();
  }

  private paint(): void {
    const cr = this.actor.get_context() as unknown as Cairo.Context;
    const [w, h] = this.actor.get_surface_size();
    const radius = (Math.min(w, h) - this.stroke) / 2;
    const top = -Math.PI / 2;
    cr.setLineWidth(this.stroke);
    cr.setSourceRGBA(1, 1, 1, 0.17);
    cr.arc(w / 2, h / 2, radius, 0, 2 * Math.PI);
    cr.stroke();
    if (this.fraction > 0.001) {
      cr.setLineCap(1 as Cairo.LineCap); // round
      const [r, g, b] = this.color;
      cr.setSourceRGBA(r / 255, g / 255, b / 255, this.dimmed ? 0.5 : 1);
      cr.arc(w / 2, h / 2, radius, top, top + 2 * Math.PI * Math.min(1, this.fraction));
      cr.stroke();
    }
    cr.$dispose();
  }
}

/** The small concave corner that blends the notch into the top edge of the screen. */
export function createEar(side: "left" | "right", size: number): St.DrawingArea {
  const ear = new St.DrawingArea({ width: size, height: size });
  ear.connect("repaint", () => {
    const cr = ear.get_context() as unknown as Cairo.Context;
    const [w, h] = ear.get_surface_size();
    cr.setSourceRGBA(0, 0, 0, 1);
    if (side === "left") {
      cr.moveTo(0, 0);
      cr.arc(0, h, h, -Math.PI / 2, 0);
      cr.lineTo(w, 0);
    } else {
      cr.moveTo(w, 0);
      cr.arcNegative(w, h, h, -Math.PI / 2, -Math.PI);
      cr.lineTo(0, 0);
    }
    cr.closePath();
    cr.fill();
    cr.$dispose();
  });
  return ear;
}
