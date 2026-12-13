import Gio from "gi://Gio";
import GLib from "gi://GLib";
import type St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

/** The switches of GNOME's own quick settings menu. Ours press those, so both always agree. */
type GnomeToggle = St.Button & { title?: string | null; subtitle?: string | null };
interface Indicator {
  quickSettingsItems?: GnomeToggle[];
  _wirelessToggle?: GnomeToggle;
}
type QuickSettings = Partial<Record<"_network" | "_bluetooth" | "_doNotDisturb" | "_darkMode" | "_nightLight", Indicator>>;

export interface Switch {
  name: string;
  icon: string;
  color: "blue" | "purple" | "orange" | "green" | "gray";
  /** null: this computer does not have it. */
  on(): boolean | null;
  /** What it is connected to, for example; may be empty. */
  detail(): string;
  press(): void;
}

const menu = (): QuickSettings => (Main.panel.statusArea.quickSettings ?? {}) as unknown as QuickSettings;

function fromGnome(name: string, icon: string, color: Switch["color"], find: () => GnomeToggle | undefined): Switch {
  return {
    name,
    icon,
    color,
    on: () => {
      const toggle = find();
      return toggle?.visible ? toggle.checked : null;
    },
    detail: () => find()?.subtitle ?? "",
    press: () => {
      const toggle = find();
      if (!toggle?.visible || !toggle.reactive) return;
      if (toggle.toggle_mode) toggle.checked = !toggle.checked;
      else toggle.emit("clicked", 1);
    },
  };
}

/** Keeps the screen on, like caffeinate on a Mac. */
export class KeepAwake {
  private static readonly IDLE = 8;
  private wanted: boolean;
  private cookie = 0;

  /** on: it was on before a screen lock. */
  constructor(private readonly changed: () => void, on = false) {
    this.wanted = on;
    if (on) this.inhibit();
  }

  get on(): boolean {
    return this.wanted;
  }

  toggle(): void {
    this.wanted = !this.wanted;
    if (this.wanted) this.inhibit();
    else this.release();
    this.changed();
  }

  destroy(): void {
    this.wanted = false;
    this.release();
  }

  private inhibit(): void {
    const args = new GLib.Variant("(susu)", ["bun-island", 0, "Keep awake", KeepAwake.IDLE]);
    Gio.DBus.session.call(
      "org.gnome.SessionManager", "/org/gnome/SessionManager", "org.gnome.SessionManager", "Inhibit", args, null,
      Gio.DBusCallFlags.NONE, -1, null,
      (bus, result) => {
        try {
          const [cookie] = bus!.call_finish(result).deepUnpack() as [number];
          this.release(); // switched off and on again faster than the answers came
          this.cookie = cookie;
          if (!this.wanted) this.release();
        } catch (e) {
          console.warn("bun-island: keep awake:", e);
          this.wanted = false;
          this.changed();
        }
      },
    );
  }

  private release(): void {
    if (!this.cookie) return;
    Gio.DBus.session.call(
      "org.gnome.SessionManager", "/org/gnome/SessionManager", "org.gnome.SessionManager", "Uninhibit",
      new GLib.Variant("(u)", [this.cookie]), null, Gio.DBusCallFlags.NONE, -1, null, null,
    );
    this.cookie = 0;
  }
}

export function switches(awake: KeepAwake): Switch[] {
  return [
    fromGnome("Wi-Fi", "network-wireless-signal-excellent-symbolic", "blue", () => menu()._network?._wirelessToggle),
    fromGnome("Bluetooth", "bluetooth-active-symbolic", "blue", () => menu()._bluetooth?.quickSettingsItems?.[0]),
    fromGnome("Do Not Disturb", "notifications-disabled-symbolic", "purple", () => menu()._doNotDisturb?.quickSettingsItems?.[0]),
    fromGnome("Dark Mode", "dark-mode-symbolic", "gray", () => menu()._darkMode?.quickSettingsItems?.[0]),
    fromGnome("Night Light", "night-light-symbolic", "orange", () => menu()._nightLight?.quickSettingsItems?.[0]),
    { name: "Keep Awake", icon: "preferences-desktop-screensaver-symbolic", color: "green", on: () => awake.on, detail: () => (awake.on ? "Screen stays on" : ""), press: () => awake.toggle() },
  ];
}
