import Clutter from "gi://Clutter";
import Cogl from "gi://Cogl";
import St from "gi://St";

import type { Rgb } from "../core/color";

const PIECES = 140;
const DURATION_MS = 3400;
const DRAG = 2.1;

interface Piece {
  actor: Clutter.Actor;
  x: number;
  speedX: number;
  speedY: number;
  fall: number;
  spin: number;
  flutter: number;
  phase: number;
}

const between = (a: number, b: number) => a + Math.random() * (b - a);

/** `parent` has the notch, `below`, in its middle. Throws a handful of paper from behind the notch, which flutters down over the desktop. */
export function burst(parent: Clutter.Actor, below: Clutter.Actor, width: number, colors: Rgb[], s: number): void {
  const settings = St.Settings.get();
  if (!settings.enable_animations) return;
  const layer = new Clutter.Actor({ x: parent.width / 2, y: 24 * s, reactive: false });
  parent.insert_child_below(layer, below);

  const pieces: Piece[] = Array.from({ length: PIECES }, (_, i) => {
    const color = colors[i % colors.length]!;
    const long = between(8, 15) * s;
    const actor = new Clutter.Actor({
      width: long,
      height: i % 3 === 0 ? long : long * 0.5,
      background_color: new Cogl.Color({ red: color[0], green: color[1], blue: color[2], alpha: 255 }),
    });
    actor.set_pivot_point(0.5, 0.5);
    layer.add_child(actor);
    const side = between(-1, 1);
    return {
      actor,
      x: (side * width) / 2.3,
      speedX: (side * 620 + between(-160, 160)) * s,
      speedY: between(180, 1050) * s,
      fall: between(70, 170) * s,
      spin: between(-420, 420),
      flutter: between(5, 12),
      phase: between(0, 2 * Math.PI),
    };
  });

  const timeline = new Clutter.Timeline({ actor: layer, duration: DURATION_MS * settings.slow_down_factor });
  timeline.connect("new-frame", () => {
    const progress = timeline.get_progress();
    const t = (progress * DURATION_MS) / 1000;
    const thrown = (1 - Math.exp(-DRAG * t)) / DRAG;
    layer.opacity = 255 * Math.min(1, (1 - progress) / 0.3);
    for (const p of pieces) {
      const turn = p.flutter * t + p.phase;
      p.actor.translation_x = p.x + p.speedX * thrown + 9 * s * Math.sin(turn * 0.6);
      p.actor.translation_y = p.fall * t + p.speedY * thrown;
      p.actor.rotation_angle_z = p.spin * t;
      p.actor.scale_y = Math.cos(turn); // seen edge-on now and then, as paper is
    }
  });
  timeline.connect("completed", () => layer.destroy());
  layer.connect("destroy", () => timeline.stop());
  timeline.start();
}
