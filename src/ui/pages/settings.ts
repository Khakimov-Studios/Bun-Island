import Clutter from "gi://Clutter";
import Shell from "gi://Shell";
import St from "gi://St";

import type { Controller } from "../../core/controller";
import { formatAmount } from "../../core/session";
import { RANGES, type Settings } from "../../core/settings";
import { segmented, stepper, swatches, toggle, type Control } from "../controls";
import { cascade, pressable } from "../motion";
import { TRAY_WIDTH, WIDTH, column, label, row, type Page } from "../widgets";

const ROW = 32;
/** Above the tray 2, gap 16, category picker 40, gap 8, 14 below the rows, and 8 below the tray. */
const FRAME = 88;
const PICKER_GAP = 16;
const MAX_APPS = 8;

type Category = "timer" | "deep" | "island" | "extras" | "look";
const CATEGORIES = [["timer", "Timer"], ["deep", "Deep work"], ["island", "Island"], ["extras", "Extras"], ["look", "Look"]] as const;

type KeysOf<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];

export class SettingsPage implements Page {
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private category: Category = "timer";
  private readonly picker: Control;
  private readonly cards: Record<Category, St.BoxLayout>;
  private readonly controls: Control[] = [];
  private readonly apps = new St.BoxLayout({ style_class: "bi-apps", y_align: Clutter.ActorAlign.CENTER });
  private shownApps = "";

  /** onResize is called when another category needs a different height. */
  constructor(private readonly controller: Controller, private readonly s: number, private readonly onResize: () => void) {
    this.picker = segmented(s, CATEGORIES, (TRAY_WIDTH - 2 * PICKER_GAP) / CATEGORIES.length, () => this.category, (c) => this.choose(c), 40);
    this.picker.actor.x_align = Clutter.ActorAlign.CENTER;

    const minutes = (n: number) => `${n} min`;
    this.cards = {
      timer: this.card([
        this.number("Focus length", "alarm-symbolic", "blue", "focusMinutes", minutes),
        this.number("Short break", "weather-clear-night-symbolic", "green", "shortBreak", minutes),
        this.number("Long break", "weather-clear-night-symbolic", "teal", "longBreak", minutes),
        this.number("Daily goal", "starred-symbolic", "orange", "dailyGoal", (n) => (n === 0 ? "Off" : formatAmount(n * 60_000))),
        this.flag("Start breaks automatically", "media-playlist-repeat-symbolic", "purple", "autoBreak"),
        this.flag("Sounds", "audio-volume-high-symbolic", "red", "sounds"),
      ]),
      deep: this.card([
        this.flag("Silence notifications", "notifications-disabled-symbolic", "purple", "silence"),
        this.flag("Hide the dock", "view-app-grid-symbolic", "blue", "hideDock"),
        this.flag("Clear the top bar", "view-more-horizontal-symbolic", "gray", "cleanBar"),
        this.flag("Minimize other windows", "window-minimize-symbolic", "orange", "minimizeOthers"),
        this.row("Block apps", "action-unavailable-symbolic", "red", this.apps),
      ]),
      island: this.card([
        this.choice("Open on", "input-mouse-symbolic", "gray", "openOn", [["hover", "Hover"], ["click", "Click"]]),
        this.flag("Volume and brightness", "display-brightness-symbolic", "orange", "levels"),
        this.flag("Show playing music", "audio-x-generic-symbolic", "red", "music"),
        this.flag("Battery alerts", "battery-level-80-symbolic", "green", "batteryAlerts"),
        this.flag("Headphones", "audio-headphones-symbolic", "teal", "headphones"),
        this.flag("Scroll to change volume", "audio-volume-medium-symbolic", "blue", "scrollVolume"),
        this.flag("Keyboard, Wi-Fi and privacy", "input-keyboard-symbolic", "purple", "live"),
      ]),
      extras: this.card([
        this.flag("Claude Code and OpenCode", "utilities-terminal-symbolic", "orange", "agents"),
        this.flag("Weather", "weather-few-clouds-symbolic", "blue", "weather"),
        this.flag("Weather in the closed notch", "weather-clear-symbolic", "teal", "idleWeather"),
        this.flag("Clipboard history", "edit-paste-symbolic", "purple", "clipboard"),
      ]),
      look: this.card([
        this.row("Accent colour", "applications-graphics-symbolic", "purple", this.use(swatches(() => controller.settings.accent, (accent) => controller.configure({ accent })))),
        this.choice("Animation speed", "power-profile-performance-symbolic", "blue", "speed", [["calm", "Calm"], ["normal", "Normal"], ["fast", "Fast"]]),
        this.flag("Bouncy motion", "media-playlist-shuffle-symbolic", "orange", "bounce"),
        this.flag("Glow in the colour of the album", "weather-clear-symbolic", "red", "glow"),
        this.flag("Confetti when a session is done", "starred-symbolic", "green", "confetti"),
      ]),
    };

    const holder = new St.Widget({ layout_manager: new Clutter.FixedLayout() });
    for (const [name, card] of Object.entries(this.cards)) {
      card.visible = name === this.category;
      holder.add_child(card);
    }
    this.parts = [this.picker.actor, holder];
    this.actor = column("bi-settings", this.parts, { width: WIDTH * s });
  }

  get height(): number {
    return FRAME + this.cards[this.category].get_n_children() * ROW;
  }

  refresh(): void {
    for (const control of this.controls) control.sync();
    if (this.category === "deep") this.refreshApps();
  }

  private choose(category: Category): void {
    if (category === this.category) return;
    const at = (c: Category) => CATEGORIES.findIndex(([name]) => name === c);
    const direction = Math.sign(at(category) - at(this.category));
    this.cards[this.category].visible = false;
    this.category = category;
    this.cards[category].visible = true;
    this.picker.sync();
    this.refresh();
    cascade(this.cards[category].get_children(), { x: direction * 26 * this.s });
    this.onResize();
  }

  // ── Rows ────────────────────────────────────────────────────────────────

  private card(rows: St.Widget[]): St.BoxLayout {
    return column("", rows, { width: TRAY_WIDTH * this.s });
  }

  private row(text: string, icon: string, color: string, control: St.Widget): St.Widget {
    const badge = new St.Icon({ style_class: `bi-badge ${color}`, icon_name: icon, icon_size: 14, y_align: Clutter.ActorAlign.CENTER });
    return row("bi-setting", [badge, label("bi-row-title", { text, x_expand: true }), control], { height: ROW * this.s });
  }

  private use(control: Control): St.Widget {
    this.controls.push(control);
    return control.actor;
  }

  private flag(text: string, icon: string, color: string, key: KeysOf<boolean>): St.Widget {
    const { controller } = this;
    return this.row(text, icon, color, this.use(toggle(this.s, text, () => controller.settings[key], (on) => controller.configure({ [key]: on }))));
  }

  private number(text: string, icon: string, color: string, key: keyof typeof RANGES, format: (n: number) => string): St.Widget {
    const { controller } = this;
    return this.row(text, icon, color, this.use(stepper(this.s, text, RANGES[key], format, () => controller.settings[key], (n) => controller.configure({ [key]: n }))));
  }

  private choice<K extends "openOn" | "speed">(text: string, icon: string, color: string, key: K, options: [Settings[K], string][]): St.Widget {
    const { controller } = this;
    return this.row(text, icon, color, this.use(segmented<Settings[K]>(this.s, options, 62, () => controller.settings[key], (v) => controller.configure({ [key]: v }))));
  }

  /** Running apps, plus the ones already blocked. A click blocks or allows one. */
  private refreshApps(): void {
    const system = Shell.AppSystem.get_default();
    const { blockedApps } = this.controller.settings;
    const blocked = blockedApps.map((id) => system.lookup_app(id)).filter((app) => app !== null);
    const running = system.get_running().filter((app) => !blockedApps.includes(app.get_id()));
    const apps = [...blocked, ...running].slice(0, MAX_APPS);
    const key = JSON.stringify(apps.map((app) => [app.get_id(), blockedApps.includes(app.get_id())]));
    if (key === this.shownApps) return;
    this.shownApps = key;

    this.apps.destroy_all_children();
    if (apps.length === 0) this.apps.add_child(label("bi-meta", { text: "Open an app to see it here" }));
    for (const app of apps) {
      const id = app.get_id();
      const isBlocked = blockedApps.includes(id);
      const b = new St.Button({
        style_class: isBlocked ? "bi-app blocked" : "bi-app",
        can_focus: true,
        accessible_name: `${isBlocked ? "Allow" : "Block"} ${app.get_name()}`,
        child: app.create_icon_texture(20) as St.Widget,
      });
      pressable(b);
      b.connect("clicked", () =>
        this.controller.configure({ blockedApps: isBlocked ? blockedApps.filter((a) => a !== id) : [...blockedApps, id] }),
      );
      this.apps.add_child(b);
    }
  }
}
