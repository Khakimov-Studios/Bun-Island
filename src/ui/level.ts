import type Cairo from "cairo";
import Clutter from "gi://Clutter";
import St from "gi://St";

import { Drag } from "./drag";
import { SNAPPY, Spring, pop } from "./motion";
import { label, setText } from "./widgets";

const STEP = 0.05;

export interface Level {
  name: string;
  icon(value: number): string;
  /** null when this computer has nothing to set. */
  get(): number | null;
  set(value: number): void;
  /** Moves by a step and returns the new value, or null when there is nothing to set. */
  change(by: number): number | null;
}

/** A thick slider that fills up like a glass, as in the iPhone's Control Center. */
export class LevelSlider {
  readonly actor: St.Widget;
  private readonly canvas: St.DrawingArea;
  private readonly icon = new St.Icon({ style_class: "bi-level-icon", icon_size: 18, x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true });
  private readonly value = label("bi-level-value", { x_align: Clutter.ActorAlign.END, x_expand: true, y_expand: true });
  private readonly spring: Spring;
  private readonly drag: Drag;
  private shown = 0;

  constructor(private readonly level: Level, width: number, height: number, hold: (held: boolean) => void) {
    this.canvas = new St.DrawingArea({ x_expand: true, y_expand: true });
    this.canvas.connect("repaint", () => this.paint());
    this.actor = new St.Widget({ reactive: true, track_hover: true, width, height, layout_manager: new Clutter.BinLayout(), accessible_name: level.name });
    for (const child of [this.canvas, this.icon, this.value]) this.actor.add_child(child);
    this.spring = new Spring(this.actor, 0, (v) => {
      this.shown = Math.min(1, Math.max(0, v));
      this.canvas.queue_repaint();
    }, 0.001);
    this.drag = new Drag(this.actor, () => this.actor.width, {
      enabled: () => level.get() !== null,
      start: () => hold(true),
      move: (fraction) => this.apply(fraction),
      end: () => hold(false),
    });
    this.actor.connect("scroll-event", (_a, event) => {
      if (event.is_pointer_emulated()) return Clutter.EVENT_STOP; // the same turn of the wheel, told twice
      const direction = event.get_scroll_direction();
      const by =
        direction === Clutter.ScrollDirection.UP ? STEP
        : direction === Clutter.ScrollDirection.DOWN ? -STEP
        : direction === Clutter.ScrollDirection.SMOOTH ? -event.get_scroll_delta()[1] * STEP
        : 0;
      const now = by === 0 ? null : level.change(by);
      if (now !== null) this.display(now);
      return Clutter.EVENT_STOP;
    });
  }

  setWidth(width: number): void {
    this.actor.width = width;
  }

  refresh(): void {
    const now = this.level.get();
    this.actor.opacity = now === null ? 90 : 255;
    if (!this.drag.active) this.display(now ?? 0);
  }

  private apply(value: number): void {
    this.level.set(value);
    this.display(value);
  }

  private display(value: number): void {
    const full = Math.min(1, value);
    if (this.drag.active || !this.actor.mapped) this.spring.snap(full);
    else this.spring.to(full, SNAPPY);
    setText(this.value, `${Math.round(value * 100)}%`);
    const icon = this.level.icon(value);
    if (this.icon.icon_name !== icon) {
      this.icon.icon_name = icon;
      if (this.icon.mapped) pop(this.icon, 0.75);
    }
    // Dark on the light part, light on the dark part.
    tone(this.icon, value > 0.12);
    tone(this.value, value > 0.9);
  }

  private paint(): void {
    const cr = this.canvas.get_context() as unknown as Cairo.Context;
    const [w, h] = this.canvas.get_surface_size();
    const r = h / 2;
    cr.arc(r, r, r, Math.PI / 2, 1.5 * Math.PI);
    cr.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2);
    cr.closePath();
    cr.clipPreserve();
    cr.setSourceRGBA(0x2c / 255, 0x2c / 255, 0x2e / 255, 1);
    cr.fill();
    cr.setSourceRGBA(0.92, 0.92, 0.94, 1);
    cr.rectangle(0, 0, this.shown * w, h);
    cr.fill();
    cr.$dispose();
  }
}

function tone(widget: St.Widget, dark: boolean): void {
  if (dark) widget.add_style_class_name("dark");
  else widget.remove_style_class_name("dark");
}
