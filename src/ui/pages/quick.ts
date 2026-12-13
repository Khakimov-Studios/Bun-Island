import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Switch } from "../../services/quick";
import { LevelSlider, type Level } from "../level";
import { pop, pressable } from "../motion";
import { GAP, TRAY_WIDTH, WIDTH, column, label, lines, row, setText, type Page } from "../widgets";

const TILE = 56;
const COLUMNS = 2;
const FULL = TRAY_WIDTH - 2 * GAP;
const HALF = (FULL - GAP) / COLUMNS;

/** Switches and sliders, after the Control Center of macOS and iOS. */
export class QuickPage implements Page {
  readonly height: number;
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly tiles: Tile[];
  private readonly sliders: { level: Level; slider: LevelSlider }[];

  constructor(switches: Switch[], levels: Level[], private readonly s: number, hold: (held: boolean) => void) {
    this.tiles = switches.map((it) => new Tile(it, s, () => this.refresh()));
    this.sliders = levels.map((level) => ({ level, slider: new LevelSlider(level, HALF * s, TILE * s, hold) }));

    const rows: St.BoxLayout[] = [];
    for (let i = 0; i < this.tiles.length; i += COLUMNS) rows.push(row("bi-quick-row", this.tiles.slice(i, i + COLUMNS).map((tile) => tile.actor)));
    rows.push(row("bi-quick-row", this.sliders.map(({ slider }) => slider.actor)));
    this.parts = rows;
    this.actor = column("bi-quick", rows, { width: WIDTH * s });
    // 2 above the tray and 8 below it, 8 around and between the rows.
    this.height = 2 + GAP + rows.length * (TILE + GAP) + GAP;
  }

  refresh(): void {
    for (const tile of this.tiles) tile.refresh();
    const usable = this.sliders.filter(({ level }) => level.get() !== null);
    const shown = usable.length > 0 ? usable : this.sliders.slice(0, 1);
    for (const entry of this.sliders) {
      entry.slider.actor.visible = shown.includes(entry);
      entry.slider.setWidth((shown.length === 1 ? FULL : HALF) * this.s);
      entry.slider.refresh();
    }
  }
}

class Tile {
  readonly actor: St.Button;
  private readonly badge: St.Bin;
  private readonly status = label("bi-meta", { y_align: Clutter.ActorAlign.START });
  private shown: boolean | null | undefined;

  constructor(private readonly it: Switch, s: number, pressed: () => void) {
    const icon = new St.Icon({ icon_name: it.icon, icon_size: 18, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER });
    this.badge = new St.Bin({ style_class: "bi-tile-badge", child: icon, y_align: Clutter.ActorAlign.CENTER });
    const content = row("bi-tile-content", [this.badge, lines("", [label("bi-title", { text: it.name }), this.status])], { x_expand: true, x_align: Clutter.ActorAlign.FILL });
    this.actor = new St.Button({ style_class: "bi-tile", width: HALF * s, height: TILE * s, can_focus: true, accessible_name: it.name, child: content });
    pressable(this.actor, 0.95);
    this.actor.connect("clicked", () => {
      it.press();
      pressed();
    });
  }

  refresh(): void {
    const on = this.it.on();
    setText(this.status, on === null ? "Not available" : this.it.detail() || (on ? "On" : "Off"));
    if (on === this.shown) return;
    const first = this.shown === undefined;
    this.shown = on;
    this.actor.reactive = on !== null;
    this.actor.opacity = on === null ? 110 : 255;
    this.badge.style_class = `bi-tile-badge ${on ? this.it.color : ""}`.trim();
    if (!first && this.badge.mapped) pop(this.badge, 0.75);
  }
}
