import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Rgb } from "../../core/color";
import { LIMIT_AGENTS, current, formatReset, limitLines, type LimitAgent, type LimitWindow } from "../../core/limits";
import { ACCENTS } from "../../core/settings";
import { readLimits, type AgentLimits } from "../../services/limits";
import { AGENT_COLORS, AgentMark } from "../agent-mark";
import { codexMark } from "../codex-mark";
import { Ring } from "../ring";
import { GAP, TRAY_WIDTH, WIDTH, column, label, lines, row, setText, stack, type Page } from "../widgets";

const TILE = 76;
/** Read again every ten seconds while it can be seen. */
const EVERY = 20;
/** Nearly spent: that ring turns red. */
const NEARLY = 0.9;
const RED: Rgb = [255, 69, 58];
/** An older reading says how old it is. */
const STALE_MS = 15 * 60_000;

const COLORS: Record<LimitAgent, Rgb> = { claude: AGENT_COLORS.claude, codex: ACCENTS.green };
const EMPTY: Record<LimitAgent, string> = {
  claude: "Shows after its next answer",
  codex: "Shows after its next answer",
};

/** Lighter, for the inner ring: the longer window. */
const lighter = ([r, g, b]: Rgb): Rgb => [r + (255 - r) * 0.45, g + (255 - g) * 0.45, b + (255 - b) * 0.45].map(Math.round) as Rgb;

/**
 * How much of their usage limits the coding agents have spent. A pair of rings for each, as on a watch: the outer one
 * for the five hours, the inner one for the week, with a line of words for each beside them.
 */
export class LimitsPage implements Page {
  readonly height = 2 + GAP + 2 * (TILE + GAP) + GAP;
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly tiles: Record<LimitAgent, Tile>;
  private ticks = 0;

  constructor(s: number) {
    this.tiles = {
      claude: new Tile("claude", new AgentMark("claude", 16 * s).actor, s),
      codex: new Tile("codex", codexMark(16 * s, COLORS.codex), s),
    };
    this.parts = Object.values(this.tiles).map((t) => t.actor);
    this.actor = column("bi-quick", this.parts, { width: WIDTH * s });
  }

  appear(): void {
    this.ticks = 0;
    this.read();
    for (const tile of Object.values(this.tiles)) tile.sweep();
  }

  refresh(): void {}

  tick(): void {
    if (++this.ticks % EVERY === 0) this.read();
  }

  private read(): void {
    const now = Date.now();
    const all = readLimits();
    for (const [name, tile] of Object.entries(this.tiles)) tile.set(all[name as LimitAgent], now);
  }
}

/** One window: a dot in the colour of its ring, its name, how much is used, and when it starts again. */
class Line {
  readonly actor: St.BoxLayout;
  private readonly dot = new St.Widget({ style_class: "bi-limit-dot", y_align: Clutter.ActorAlign.CENTER });
  private readonly name = label("bi-limit-name");
  private readonly percent = label("bi-limit-percent");
  private readonly reset = label("bi-meta", { x_expand: true });

  constructor(s: number) {
    this.name.width = 58 * s;
    this.percent.width = 40 * s;
    this.actor = row("bi-limit-line", [this.dot, this.name, this.percent, this.reset]);
  }

  show(name: string, percent: string, reset: string, color: Rgb | null): void {
    this.actor.visible = true;
    this.name.visible = !!name;
    this.percent.visible = !!percent;
    setText(this.name, name);
    setText(this.percent, percent);
    setText(this.reset, reset);
    this.dot.visible = !!color;
    const style = color ? `background-color: rgb(${color.join(",")});` : "";
    if ((this.dot.style ?? "") !== style) this.dot.style = style || null;
  }

  hide(): void {
    this.actor.visible = false;
  }
}

class Tile {
  readonly actor: St.Widget;
  private readonly outer: Ring;
  private readonly inner: Ring;
  private readonly age = label("bi-meta");
  private readonly lines: [Line, Line];

  constructor(private readonly agent: LimitAgent, mark: Clutter.Actor, s: number) {
    this.outer = new Ring(52 * s, 5 * s);
    this.inner = new Ring(38 * s, 5 * s);
    for (const a of [this.inner.actor, mark]) {
      a.x_align = a.y_align = Clutter.ActorAlign.CENTER;
      a.x_expand = a.y_expand = true;
    }
    const badge = stack([this.outer.actor, this.inner.actor, mark], { y_align: Clutter.ActorAlign.CENTER });
    this.lines = [new Line(s), new Line(s)];
    const title = row("bi-limit-title", [label("bi-title", { text: LIMIT_AGENTS[agent], x_expand: true }), this.age]);
    const text = lines("bi-limit-text", [title, ...this.lines.map((l) => l.actor)]);
    this.actor = new St.Bin({
      style_class: "bi-tile bi-gauge",
      width: (TRAY_WIDTH - 2 * GAP) * s,
      height: TILE * s,
      child: row("bi-tile-content bi-limit", [badge, text], { x_expand: true, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.CENTER }),
    });
  }

  sweep(): void {
    this.outer.sweep();
    this.inner.sweep();
  }

  set({ installed, limits }: AgentLimits, now: number): void {
    const windows = limits ? current(limits, now) : [];
    const colors = [COLORS[this.agent], lighter(COLORS[this.agent])];
    const tone = (w: LimitWindow | undefined, i: number) => (w && w.used >= NEARLY ? RED : colors[i]!);
    // Outer ring: the shortest window. Inner ring: the longest, when there are two.
    const [short, long] = [windows[0], windows.length > 1 ? windows[windows.length - 1] : undefined];
    this.outer.set(short?.used ?? 0, !short, tone(short, 0));
    this.inner.set(long?.used ?? 0, !long, tone(long, 1));

    if (!short) {
      this.lines[0].show("", "", installed ? EMPTY[this.agent] : "Not on this computer", null);
      this.lines[1].hide();
      setText(this.age, "");
      return;
    }
    const shown = long ? [short, long] : [short];
    limitLines(shown, now).forEach((line, i) => this.lines[i]!.show(line.name, line.percent, line.reset, tone(shown[i], i)));
    if (!long) this.lines[1].hide();
    setText(this.age, limits && now - limits.at > STALE_MS ? `${formatReset(now - limits.at)} ago` : "");
  }
}
