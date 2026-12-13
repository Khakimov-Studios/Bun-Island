import type Cairo from "cairo";
import Clutter from "gi://Clutter";
import St from "gi://St";

import type { AgentName } from "../core/agents";
import type { Rgb } from "../core/color";

/** The light around the notch when an agent has news. */
export const AGENT_COLORS: Record<AgentName, Rgb> = { claude: [217, 119, 87], opencode: [226, 226, 232] };

/** A little less than the half second between two calls. */
const FLICKER_MS = 460;
const BLOOM_MS = 800;
/** Of the running light: how dark the frame is without it, and the length of its two ends in turns. */
const DIM = 0.34;
const HEAD = 1 / 14;
const TAIL = 0.62;

/** The squares of the frame, 4 across and 5 down, clockwise from the top left. */
const FRAME = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [2, 4], [1, 4], [0, 4], [0, 3], [0, 2], [0, 1]] as const;

/** A drawing that is nothing but a few numbers, so that moving it is moving the numbers. */
interface Look {
  ink: Rgb;
  /** The disc behind it, in a splash. */
  disc: Rgb;
  rest: number[];
  /** Where it opens from. */
  shut: number[];
  flickerMs: number;
  easing: Clutter.AnimationMode;
  flicker(beat: number, shape: number[]): number[];
  /** Where it comes to rest from a shape. */
  settle(shape: number[]): number[];
  /** Around the middle of the area. */
  paint(cr: Cairo.Context, shape: number[], radius: number, ink: Rgb): void;
}

/** Length of each ray, uneven as if drawn by hand. */
const RAYS = [1, 0.86, 0.97, 0.84, 1, 0.9, 0.95, 0.85, 1, 0.88, 0.94, 0.86];

const LOOKS: Record<AgentName, Look> = {
  /** A burst of rays, which reach out and draw back like a small flame. */
  claude: {
    ink: AGENT_COLORS.claude,
    disc: AGENT_COLORS.claude,
    rest: RAYS,
    shut: RAYS.map(() => 0.15),
    flickerMs: FLICKER_MS,
    easing: Clutter.AnimationMode.EASE_IN_OUT_SINE,
    settle: () => RAYS,
    flicker: (beat) => RAYS.map((length, i) => length * (i % 2 === beat % 2 ? 1 : 0.5 + 0.2 * Math.random())),
    paint(cr, rays, radius, ink) {
      const width = radius * 0.17;
      setColor(cr, ink, 1);
      cr.setLineWidth(width);
      cr.setLineCap(1 as Cairo.LineCap); // round
      rays.forEach((length, i) => {
        const angle = (i / rays.length) * 2 * Math.PI;
        const reach = radius * length - width / 2;
        cr.moveTo(0, 0);
        cr.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
      });
      cr.stroke();
    },
  },
  /**
   * An upright frame of squares around a still block; a light runs from square to square, and its tail fades behind it.
   * Numbers: how far it has grown, where the light is in turns, and how much of the light there is.
   */
  opencode: {
    ink: [240, 240, 244],
    disc: [58, 58, 62],
    rest: [1, 0, 0],
    shut: [0.25, 0, 0],
    flickerMs: 600, // more than the time between two calls, so the light never halts
    easing: Clutter.AnimationMode.LINEAR,
    flicker: (_beat, [, turn]) => [1, turn! + 0.36, 1],
    settle: ([, turn]) => [1, turn! + 0.3, 0],
    paint(cr, [size, turn, light], radius, ink) {
      let cell = (1.7 * radius * size!) / 5;
      if (size! > 0.99) cell = Math.round(cell); // whole pixels, so that the squares are sharp
      const [left, top] = [-2 * cell, Math.floor(-2.5 * cell)];
      setColor(cr, ink, 0.2 + 0.2 * (1 - light!));
      cr.rectangle(left + cell, top + 2 * cell, 2 * cell, 2 * cell);
      cr.fill();
      FRAME.forEach(([x, y], i) => {
        const behind = (((turn! - i / FRAME.length) % 1) + 1) % 1;
        const bright = behind > 1 - HEAD ? (behind - 1 + HEAD) / HEAD : Math.max(0, 1 - behind / TAIL) ** 1.3;
        const shade = 1 - light! * (1 - DIM) * (1 - bright);
        setColor(cr, [ink[0] * shade, ink[1] * shade, ink[2] * shade], 1);
        cr.rectangle(left + x * cell, top + y * cell, cell, cell);
        cr.fill();
      });
    },
  },
};

/** Stands for a coding agent. By itself, or in white on a disc that fills `disc` of the square. */
export class AgentMark {
  readonly actor: St.Widget;
  private readonly look: Look;
  private readonly clock: Clutter.Timeline;
  private shape: number[];
  private from: number[];
  private to: number[];
  private beat = 0;
  private flickering = false;

  constructor(name: AgentName, size: number, disc = 0) {
    const look = (this.look = LOOKS[name]);
    this.shape = this.from = this.to = look.rest;
    const area = new St.DrawingArea({ width: size, height: size });
    area.connect("repaint", () => {
      const cr = area.get_context() as unknown as Cairo.Context;
      const [w, h] = area.get_surface_size();
      cr.translate(w / 2, h / 2);
      look.paint(cr, this.shape, (disc ? disc * 0.64 : 0.94) * (w / 2), disc ? [255, 255, 255] : look.ink);
      cr.$dispose();
    });
    this.clock = new Clutter.Timeline({ actor: area, duration: FLICKER_MS });
    this.clock.connect("new-frame", () => {
      const done = this.clock.get_progress();
      this.shape = this.to.map((value, i) => this.from[i]! + (value - this.from[i]!) * done);
      area.queue_repaint();
    });
    area.connect("destroy", () => this.clock.stop());

    this.actor = new St.Widget({ layout_manager: new Clutter.FixedLayout(), width: size, height: size, y_align: Clutter.ActorAlign.CENTER });
    if (disc) {
      const across = Math.round(size * disc);
      const plate = new St.Widget({ width: across, height: across, style: `border-radius: ${across}px; background-color: rgb(${look.disc.join(",")});` });
      plate.set_position(Math.round((size - across) / 2), Math.round((size - across) / 2));
      this.actor.add_child(plate);
    }
    this.actor.add_child(area);
  }

  /** One small movement, for while the agent works. */
  flicker(): void {
    this.flickering = true;
    this.move(this.look.flicker(this.beat++, this.shape), this.look.flickerMs, this.look.easing);
  }

  /** Comes to rest, if it was moving. */
  settle(): void {
    if (!this.flickering) return;
    this.flickering = false;
    this.move(this.look.settle(this.shape), BLOOM_MS);
  }

  /** Opens from the middle, and stays open. */
  bloom(): void {
    this.flickering = false;
    this.shape = this.look.shut;
    this.move(this.look.rest, BLOOM_MS);
  }

  private move(to: number[], duration: number, easing = Clutter.AnimationMode.EASE_IN_OUT_SINE): void {
    this.from = this.shape;
    this.to = to;
    this.clock.stop();
    this.clock.duration = duration;
    this.clock.progress_mode = easing;
    this.clock.start();
  }
}

function setColor(cr: Cairo.Context, [r, g, b]: Rgb, alpha: number): void {
  cr.setSourceRGBA(r / 255, g / 255, b / 255, alpha);
}
