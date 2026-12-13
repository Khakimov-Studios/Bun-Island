import type Cairo from "cairo";
import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Rgb } from "../core/color";
import { GENTLE, Spring } from "./motion";

const GREEN: Rgb = [48, 209, 88];
const RED: Rgb = [255, 69, 58];
/** Measures of the drawing, for a square of 88. Corners are concentric: 14 - 5.5 = 8.5. */
const SQUARE = 88;
const CASE = { x: 5, y: 23, w: 71, h: 42, r: 14, line: 3 };
const INSET = 5.5;

/** A battery that fills with liquid, which sloshes and calms down. */
export class Cell {
  readonly actor: St.DrawingArea;
  private readonly level: Spring;
  private readonly clock: Clutter.Timeline;
  private shown = 0;
  private seconds = 0;
  private color = GREEN;
  private bolt = true;

  constructor(size: number) {
    this.actor = new St.DrawingArea({ width: size, height: size });
    this.actor.connect("repaint", () => this.paint());
    this.level = new Spring(this.actor, 0, (value) => (this.shown = value), 0.001);
    this.clock = new Clutter.Timeline({ actor: this.actor, duration: 6000 });
    this.clock.connect("new-frame", () => {
      this.seconds = this.clock.get_elapsed_time() / 1000;
      this.actor.queue_repaint();
    });
    this.actor.connect("destroy", () => this.clock.stop());
  }

  fill(percent: number, low: boolean): void {
    this.color = low ? RED : GREEN;
    this.bolt = !low;
    this.level.snap(low ? 0.6 : 0);
    this.level.to(percent / 100, GENTLE);
    this.seconds = 0;
    this.clock.stop();
    this.clock.start();
  }

  private paint(): void {
    const cr = this.actor.get_context() as unknown as Cairo.Context;
    const [size] = this.actor.get_surface_size();
    cr.scale(size / SQUARE, size / SQUARE);
    const { x, y, w, h, r, line } = CASE;

    cr.setSourceRGBA(1, 1, 1, 0.38);
    cr.setLineWidth(line);
    rounded(cr, x + line / 2, y + line / 2, w - line, h - line, r - line / 2);
    cr.stroke();
    rounded(cr, x + w + 2.5, y + h / 2 - 7, 4, 14, 2);
    cr.fill();

    const [ix, iy, iw, ih] = [x + INSET, y + INSET, w - 2 * INSET, h - 2 * INSET];
    cr.save();
    rounded(cr, ix, iy, iw, ih, r - INSET);
    cr.clip();
    const [red, green, blue] = this.color;
    const calm = Math.exp(-this.seconds * 0.75);
    // Two waves out of step, the further one fainter, give the liquid some depth.
    for (const [alpha, phase, ahead] of [[0.45, 2.1, 3], [1, 0, 0]] as const) {
      const edge = ix + iw * this.shown + (this.shown < 0.99 ? ahead * calm : 0);
      cr.setSourceRGBA(red / 255, green / 255, blue / 255, alpha);
      cr.moveTo(ix - 1, iy - 1);
      for (let i = 0; i <= 16; i++) {
        const down = i / 16;
        const wave = Math.sin(down * 5.2 + this.seconds * 8 + phase) * 5.5 * calm;
        cr.lineTo(edge + wave, iy - 1 + down * (ih + 2));
      }
      cr.lineTo(ix - 1, iy + ih + 1);
      cr.closePath();
      cr.fill();
    }
    cr.restore();

    if (this.bolt) {
      const [cx, cy] = [x + w / 2, y + h / 2];
      const points = [[2.5, -12], [-7.5, 2], [-0.8, 2], [-2.5, 12], [7.5, -2], [0.8, -2]] as const;
      points.forEach(([px, py], i) => (i ? cr.lineTo(cx + px, cy + py) : cr.moveTo(cx + px, cy + py)));
      cr.closePath();
      cr.setLineJoin(1 as Cairo.LineJoin); // round
      // A dark outline keeps it readable on the liquid.
      cr.setSourceRGBA(0, 0, 0, 0.55);
      cr.setLineWidth(5);
      cr.strokePreserve();
      cr.setSourceRGBA(1, 1, 1, 1);
      cr.setLineWidth(1.5);
      cr.strokePreserve();
      cr.fill();
    }
    cr.$dispose();
  }
}

function rounded(cr: Cairo.Context, x: number, y: number, w: number, h: number, r: number): void {
  const q = Math.PI / 2;
  cr.newSubPath();
  cr.arc(x + w - r, y + r, r, -q, 0);
  cr.arc(x + w - r, y + h - r, r, 0, q);
  cr.arc(x + r, y + h - r, r, q, 2 * q);
  cr.arc(x + r, y + r, r, 2 * q, 3 * q);
  cr.closePath();
}
