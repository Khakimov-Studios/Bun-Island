import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import type GObject from "gi://GObject";
import Meta from "gi://Meta";
import Shell from "gi://Shell";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

import type { Settings } from "../core/settings";

const FADE_MS = 350;
/** Both Dash to Dock and Ubuntu Dock use this name. */
const DOCK = "dashtodockContainer";
/** Never hidden from the bar: the clock, the system menu, and anything that says you are being recorded. */
const KEEP_IN_BAR = ["quickSettings", "dateMenu", "screenRecording", "screenSharing", "remoteAccess", "keyboard", "a11y"];

interface Feature {
  setting: "silence" | "hideDock" | "cleanBar" | "minimizeOthers";
  on: boolean;
  apply(resumed: boolean): void;
  restore(): void;
}

/**
 * Puts everything but your work out of sight during a focus session, and back afterwards.
 * Nothing is ever closed: apps keep running, so no work can be lost.
 */
export class Distractions {
  private active = false;
  private blocked: string[] = [];
  private bar: Clutter.Actor[] = [];
  private minimized: Meta.Window[] = [];
  private readonly display = Shell.Global.get().display;
  private readonly notifications = new Gio.Settings({ schema_id: "org.gnome.desktop.notifications" });
  /** Exists while notifications are off because of us, so that even a crash cannot leave them off for good. */
  private readonly marker = GLib.build_filenamev([GLib.get_user_state_dir(), "bun-island", "notifications-off"]);
  private readonly focusId: number;
  private readonly overviewIds: number[];

  private readonly features: Feature[] = [
    { setting: "silence", on: false, apply: () => this.silence(), restore: () => this.unsilence() },
    { setting: "hideDock", on: false, apply: () => this.docks().forEach(fadeOut), restore: () => this.docks().forEach(fadeIn) },
    { setting: "cleanBar", on: false, apply: () => this.clearBar(), restore: () => this.restoreBar() },
    // After a screen lock the windows are where you left them, and adopt() knows them; leave the others alone.
    { setting: "minimizeOthers", on: false, apply: (resumed) => void (resumed || this.minimizeOthers()), restore: () => this.unminimize() },
  ];

  constructor(private readonly onBlocked: (app: Shell.App) => void) {
    this.unsilence();
    this.focusId = this.display.connect("notify::focus-window", () => this.block());
    const overview = Main.overview as unknown as GObject.Object;
    const inOverview = (dock: (a: Clutter.Actor) => void) => () => {
      if (this.features[1]!.on) this.docks().forEach(dock);
    };
    // The overview is where apps are started, so the dock belongs there even now.
    this.overviewIds = [
      overview.connect("showing" as never, inOverview(fadeIn)),
      overview.connect("hidden" as never, inOverview(fadeOut)),
    ];
  }

  /** resumed: the session was already running, for example before the screen was locked. */
  update(active: boolean, settings: Settings, resumed = false): void {
    for (const feature of this.features) {
      const wanted = active && settings[feature.setting];
      if (wanted === feature.on) continue;
      feature.on = wanted;
      if (wanted) feature.apply(resumed);
      else feature.restore();
    }
    const changed = active !== this.active || settings.blockedApps !== this.blocked;
    this.active = active;
    this.blocked = settings.blockedApps;
    if (changed && active) this.block();
    if (!active) this.unminimize();
  }

  /** Takes over what destroy() returned. Call before update(), which brings the windows back if the session is over. */
  adopt(windows: Meta.Window[]): void {
    const open = openWindows();
    for (const w of windows) {
      if (!open.has(w)) continue;
      if (w.minimized) this.minimized.push(w);
      else this.minimize(w);
    }
  }

  /** Returns the windows that were out of the way. With keepWindows they stay there, for a screen lock. */
  destroy(keepWindows = false): Meta.Window[] {
    const open = openWindows();
    const away = this.minimized.filter((w) => open.has(w) && w.minimized);
    if (keepWindows) this.minimized = [];
    for (const feature of this.features) if (feature.on) feature.restore();
    this.unminimize();
    this.display.disconnect(this.focusId);
    for (const id of this.overviewIds) Main.overview.disconnect(id);
    return away;
  }

  // ── Notifications ───────────────────────────────────────────────────────

  private silence(): void {
    if (!this.notifications.get_boolean("show-banners")) return; // already off, and not ours to turn on later
    GLib.mkdir_with_parents(GLib.path_get_dirname(this.marker), 0o700);
    GLib.file_set_contents(this.marker, "");
    this.notifications.set_boolean("show-banners", false);
  }

  private unsilence(): void {
    if (!GLib.file_test(this.marker, GLib.FileTest.EXISTS)) return;
    this.notifications.set_boolean("show-banners", true);
    GLib.unlink(this.marker);
  }

  // ── Dock and top bar ────────────────────────────────────────────────────

  private docks(): Clutter.Actor[] {
    return Main.layoutManager.uiGroup.get_children().filter((c) => c.name === DOCK);
  }

  private clearBar(): void {
    const panel = Main.panel as unknown as {
      _leftBox: Clutter.Actor;
      _rightBox: Clutter.Actor;
      statusArea: Record<string, { container: Clutter.Actor } | undefined>;
    };
    const keep = KEEP_IN_BAR.map((name) => panel.statusArea[name]?.container);
    this.bar = [...panel._leftBox.get_children(), ...panel._rightBox.get_children()].filter((c) => c.visible && !keep.includes(c));
    this.bar.forEach(fadeOut);
  }

  private restoreBar(): void {
    // Only those still in the bar: an extension may have removed its button meanwhile.
    const panel = Main.panel as unknown as { _leftBox: Clutter.Actor; _rightBox: Clutter.Actor };
    for (const actor of [...panel._leftBox.get_children(), ...panel._rightBox.get_children()]) if (this.bar.includes(actor)) fadeIn(actor);
    this.bar = [];
  }

  // ── Windows ─────────────────────────────────────────────────────────────

  private minimizeOthers(): void {
    const workspace = Shell.Global.get().workspace_manager.get_active_workspace();
    const recent = this.display.get_tab_list(Meta.TabList.NORMAL, workspace);
    const work = this.display.focus_window ?? recent.find((w) => !w.minimized);
    if (!work) return;
    for (const w of recent) {
      const related = w === work || w.get_transient_for() === work || work.get_transient_for() === w;
      if (!related) this.minimize(w);
    }
  }

  private block(): void {
    if (!this.active || this.blocked.length === 0) return;
    const window = this.display.focus_window;
    const app = window && Shell.WindowTracker.get_default().get_window_app(window);
    if (!window || !app || !this.blocked.includes(app.get_id())) return;
    this.minimize(window);
    this.onBlocked(app);
  }

  private minimize(window: Meta.Window): void {
    if (window.minimized || !window.can_minimize()) return;
    window.minimize();
    if (!this.minimized.includes(window)) this.minimized.push(window);
  }

  private unminimize(): void {
    if (this.minimized.length === 0) return;
    const open = openWindows();
    for (const w of this.minimized) if (open.has(w) && w.minimized) w.unminimize();
    this.minimized = [];
  }
}

/** A window that was closed must not be touched any more. */
function openWindows(): Set<Meta.Window | null> {
  return new Set(Shell.Global.get().get_window_actors().map((a) => a.meta_window));
}

function fadeOut(actor: Clutter.Actor): void {
  actor.ease({
    opacity: 0,
    duration: FADE_MS,
    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
    onComplete: () => actor.hide(),
  });
}

function fadeIn(actor: Clutter.Actor): void {
  actor.remove_transition("opacity");
  actor.show();
  actor.ease({ opacity: 255, duration: FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
}
