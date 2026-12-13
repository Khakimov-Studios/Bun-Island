import type Cairo from "cairo";
import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Rgb } from "../core/color";
import { Drag } from "./drag";
import { CALM, GENTLE, Spring } from "./motion";

const THIN = 5;
const THICK = 10;
const PLAIN: Rgb = [230, 230, 234];

/** A progress bar that can be dragged, and swells under the pointer to say so. */
export class SeekBar {
  /** Painted rather than built from boxes: boxes snap to whole pixels, which made the swelling stutter. */
  readonly actor: St.DrawingArea;
  private readonly progress: Spring;
  private readonly swell: Spring;
  private readonly drag: Drag;
  private shown = 0;
  private thickness: number;
  private color: Rgb = PLAIN;
  private enabled = true;

  constructor(
    width: number,
    height: number,
    private readonly s: number,
    private readonly on: {
      /** A drag began or ended. */
      hold(held: boolean): void;
      /** While dragging. */
      preview(fraction: number): void;
      /** Let go here. */
      seek(fraction: number): void;
    },
  ) {
    this.thickness = THIN * s;
    this.actor = new St.DrawingArea({
      reactive: true,
      track_hover: true,
      width,
      height,
      y_align: Clutter.ActorAlign.CENTER,
      accessible_name: "Position",
    });
    this.actor.connect("repaint", () => this.paint());
    this.progress = new Spring(this.actor, 0, (fraction) => {
      this.shown = Math.min(1, Math.max(0, fraction));
      this.actor.queue_repaint();
    }, 0.0002);
    this.swell = new Spring(this.actor, this.thickness, (thickness) => {
      this.thickness = thickness;
      this.actor.queue_repaint();
    }, 0.02);
    this.actor.connect("notify::hover", () => this.fit());

    this.drag = new Drag(this.actor, () => width, {
      enabled: () => this.enabled,
      start: () => {
        this.on.hold(true);
        this.fit();
      },
      move: (fraction) => {
        this.progress.snap(fraction);
        this.on.preview(fraction);
      },
      end: (fraction) => {
        if (fraction !== null) this.on.seek(fraction);
        this.fit();
        this.on.hold(false);
      },
    });
  }

  get dragging(): boolean {
    return this.drag.active;
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.fit();
  }

  set(fraction: number): void {
    if (this.dragging) return;
    const target = Math.min(1, Math.max(0, fraction));
    if (this.actor.mapped) this.progress.to(target, GENTLE);
    else this.progress.snap(target);
  }

  tint(color: Rgb | null): void {
    const next = color ?? PLAIN;
    if (next.join() === this.color.join()) return;
    this.color = next;
    this.actor.queue_repaint();
  }

  private fit(): void {
    const thickness = (this.enabled && (this.actor.hover || this.drag?.active) ? THICK : THIN) * this.s;
    if (this.actor.mapped) this.swell.to(thickness, CALM);
    else this.swell.snap(thickness);
  }

  private paint(): void {
    const cr = this.actor.get_context() as unknown as Cairo.Context;
    const [w, h] = this.actor.get_surface_size();
    const r = this.thickness / 2;
    const y = h / 2;
    // The groove, which also cuts off whatever is drawn after it.
    cr.arc(r, y, r, Math.PI / 2, 1.5 * Math.PI);
    cr.arc(w - r, y, r, -Math.PI / 2, Math.PI / 2);
    cr.closePath();
    cr.clipPreserve();
    cr.setSourceRGBA(1, 1, 1, 0.17);
    cr.fill();
    if (this.shown > 0) {
      const end = this.shown * w;
      cr.setSourceRGBA(this.color[0] / 255, this.color[1] / 255, this.color[2] / 255, 1);
      cr.moveTo(end - r, y + r);
      cr.arcNegative(end - r, y, r, Math.PI / 2, -Math.PI / 2);
      cr.lineTo(-w, y - r);
      cr.lineTo(-w, y + r);
      cr.closePath();
      cr.fill();
    }
    cr.$dispose();
  }
}
