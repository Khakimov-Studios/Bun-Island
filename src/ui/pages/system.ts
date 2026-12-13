import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Rgb } from "../../core/color";
import { ACCENTS } from "../../core/settings";
import { formatBytes } from "../../core/usage";
import { UsageMeter } from "../../services/usage";
import { Ring } from "../ring";
import { GAP, TRAY_WIDTH, WIDTH, column, label, lines, row, setText, stack, type Page } from "../widgets";

const TILE = 56;
const HALF = (TRAY_WIDTH - 3 * GAP) / 2;
const BUSY = 0.85;
const RED: Rgb = [255, 69, 58];
/** Measured on every second tick, so once a second. */
const EVERY = 2;

/** How busy the computer is: the tiles of Controls, each with a ring in place of its badge. */
export class SystemPage implements Page {
  readonly height = 2 + GAP + 2 * (TILE + GAP) + GAP;
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly meter = new UsageMeter();
  private readonly cpu: Tile;
  private readonly memory: Tile;
  private readonly disk: Tile;
  private readonly network: Tile;
  private ticks = 0;

  constructor(s: number) {
    this.cpu = new Tile("Processor", "power-profile-performance-symbolic", ACCENTS.blue, s);
    this.memory = new Tile("Memory", "view-app-grid-symbolic", ACCENTS.purple, s);
    this.disk = new Tile("Storage", "drive-harddisk-symbolic", ACCENTS.orange, s);
    this.network = new Tile("Network", "network-transmit-receive-symbolic", ACCENTS.green, s);
    this.parts = [row("bi-quick-row", [this.cpu.actor, this.memory.actor]), row("bi-quick-row", [this.disk.actor, this.network.actor])];
    this.actor = column("bi-quick", this.parts, { width: WIDTH * s });
  }

  appear(): void {
    this.meter.reset();
    this.ticks = 0;
    this.measure();
  }

  refresh(): void {}

  tick(): void {
    if (++this.ticks % EVERY === 0) this.measure();
  }

  private measure(): void {
    const { cpu, heat, memory, disk, network } = this.meter.read();
    const percent = this.ticks === 0 ? "…" : `${Math.round(cpu * 100)}%`;
    this.cpu.set(cpu, heat === null ? percent : `${percent} · ${Math.round(heat)}°C`);
    this.memory.set(memory.total ? memory.used / memory.total : 0, `${formatBytes(memory.used, 1024)} of ${formatBytes(memory.total, 1024)}`);
    this.disk.set(disk?.total ? disk.used / disk.total : 0, disk ? `${formatBytes(disk.total - disk.used)} free` : "Unknown");
    // There is no full scale for a network; this one shows a trickle as well as a flood.
    const flow = network ? Math.min(1, Math.log10(1 + (network.down + network.up) / 1000) / 5) : 0;
    this.network.set(flow, network ? `↓ ${formatBytes(network.down)}/s  ↑ ${formatBytes(network.up)}/s` : "Offline", false);
  }
}

class Tile {
  readonly actor: St.Widget;
  private readonly ring: Ring;
  private readonly status = label("bi-meta", { y_align: Clutter.ActorAlign.START });

  constructor(name: string, icon: string, private readonly color: Rgb, s: number) {
    this.ring = new Ring(40 * s, 4 * s);
    const sign = new St.Icon({ icon_name: icon, icon_size: 16, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true });
    const badge = stack([this.ring.actor, sign], { y_align: Clutter.ActorAlign.CENTER });
    this.actor = new St.Bin({
      style_class: "bi-tile bi-gauge",
      width: HALF * s,
      height: TILE * s,
      child: row("bi-tile-content", [badge, lines("", [label("bi-title", { text: name }), this.status])], { x_expand: true, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.CENTER }),
    });
  }

  set(fraction: number, status: string, alarm = true): void {
    this.ring.set(fraction, false, alarm && fraction > BUSY ? RED : this.color);
    setText(this.status, status);
  }
}
