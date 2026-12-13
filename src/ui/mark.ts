import type Cairo from "cairo";
import St from "gi://St";

import type { Rgb } from "../core/color";
import { Timer } from "../timer";
import { GENTLE, Spring, paced } from "./motion";

type Point = readonly [number, number];

/** Strokes as fractions of the circle they sit in, balanced around the middle. */
const MARKS: Record<"tick" | "cross" | "alert" | "question", { color: Rgb; strokes: Point[][] }> = {
  tick: { color: [48, 209, 88], strokes: [[[0.295, 0.515], [0.44, 0.66], [0.71, 0.365]]] },
  alert: { color: [255, 69, 58], strokes: [[[0.5, 0.28], [0.5, 0.55]], [[0.5, 0.7], [0.5, 0.72]]] },
  question: { color: [240, 140, 26], strokes: [[[0.37, 0.4], [0.39, 0.33], [0.44, 0.285], [0.5, 0.27], [0.56, 0.285], [0.61, 0.33], [0.63, 0.395], [0.61, 0.455], [0.56, 0.5], [0.515, 0.54], [0.5, 0.59]], [[0.5, 0.73], [0.5, 0.75]]] },
  cross: { color: [72, 72, 76], strokes: [[[0.355, 0.355], [0.645, 0.645]], [[0.645, 0.355], [0.355, 0.645]]] },
};

/** A tick or a cross in a circle, which writes itself. */
export class Mark {
  readonly actor: St.DrawingArea;
  private kind: keyof typeof MARKS = "tick";
  private drawn = 0;
  private readonly timer = new Timer();
  private readonly spring: Spring;

  constructor(size: number) {
    this.actor = new St.DrawingArea({ width: size, height: size });
    this.actor.connect("repaint", () => this.paint());
    this.spring = new Spring(this.actor, 0, (value) => {
      this.drawn = Math.min(1, Math.max(0, value));
      this.actor.queue_repaint();
    }, 0.001);
    this.actor.connect("destroy", () => this.timer.clear());
  }

  /** Starts as a bare circle and draws the mark after a while. */
  write(kind: keyof typeof MARKS, delay: number): void {
    this.kind = kind;
    this.spring.snap(0);
    this.timer.set(paced(delay) * St.Settings.get().slow_down_factor, () => this.spring.to(1, GENTLE));
  }

  private paint(): void {
    const cr = this.actor.get_context() as unknown as Cairo.Context;
    const [size] = this.actor.get_surface_size();
    const { color, strokes } = MARKS[this.kind];
    cr.setSourceRGBA(color[0] / 255, color[1] / 255, color[2] / 255, 1);
    cr.arc(size / 2, size / 2, size / 2, 0, 2 * Math.PI);
    cr.fill();

    cr.setSourceRGBA(1, 1, 1, 1);
    cr.setLineWidth(size * 0.095);
    cr.setLineCap(1 as Cairo.LineCap); // round
    cr.setLineJoin(1 as Cairo.LineJoin);
    const length = (points: Point[]) => points.slice(1).reduce((sum, p, i) => sum + distance(points[i]!, p), 0);
    let ink = this.drawn * strokes.reduce((sum, points) => sum + length(points), 0);
    for (const points of strokes) {
      if (ink < 0.001) break;
      cr.moveTo(points[0]![0] * size, points[0]![1] * size);
      for (let i = 1; i < points.length && ink > 0; i++) {
        const [a, b] = [points[i - 1]!, points[i]!];
        const part = Math.min(1, ink / distance(a, b));
        cr.lineTo((a[0] + (b[0] - a[0]) * part) * size, (a[1] + (b[1] - a[1]) * part) * size);
        ink -= distance(a, b);
      }
      cr.stroke();
    }
    cr.$dispose();
  }
}

const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
