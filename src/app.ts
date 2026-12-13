import Gio from "gi://Gio";
import GLib from "gi://GLib";
import type Clutter from "gi://Clutter";
import type Meta from "gi://Meta";
import Shell from "gi://Shell";
import St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

import { Agents, type AgentEvent, type AgentNews } from "./core/agents";
import { Controller } from "./core/controller";
import { emptyState, parseState, type State } from "./core/day";
import { formatAmount } from "./core/session";
import { INTERFACE_XML, OBJECT_PATH } from "./dbus";
import { checkAgents } from "./services/agents";
import type { Clip } from "./core/clips";
import { Artwork } from "./services/artwork";
import { Battery, type BatteryEvent } from "./services/battery";
import { BluetoothHeadphones, type HeadphoneEvents } from "./services/bluetooth";
import { Clipboard } from "./services/clipboard";
import { Distractions } from "./services/distractions";
import { Live, type LiveEvent } from "./services/live";
import { Media } from "./services/media";
import { KeepAwake, switches } from "./services/quick";
import { redirectOsd } from "./services/system";
import { Weather } from "./services/weather";
import { WiredHeadphones } from "./services/wired";
import { Timer } from "./timer";
import { Island } from "./ui/island";
import { agentStatus } from "./ui/splash";

/** Filled in by scripts/bundle.ts. */
declare const BUILD_ID: string;

/**
 * What was going on when the island was switched off. GNOME does that at every screen lock, and for an instant when
 * another extension is switched off, but it keeps this file loaded.
 */
let before: { at: number; locked: boolean; awake: boolean; windows: Meta.Window[]; clock: number; clips: Clip[] } | null = null;
/** Coming back within this time was not a real switching off. */
const RESTART_MS = 2000;
const UNLOCK_MS = 450;
/** Smaller differences between the two clocks are only rounding and fine corrections. */
const SLEPT_MS = 2000;

/** Grows by the time spent asleep, as the monotonic clock stands still meanwhile. */
const clockOffset = () => Date.now() - GLib.get_monotonic_time() / 1000;

export class App {
  private island: Island | null = null;
  private dbus: ReturnType<typeof Gio.DBusExportedObject.wrapJSObject> | null = null;
  private timer = 0;
  private media: Media | null = null;
  private artwork: Artwork | null = null;
  private battery: Battery | null = null;
  private headphones: { destroy(): void }[] = [];
  private distractions: Distractions | null = null;
  private live: Live | null = null;
  private awake: KeepAwake | null = null;
  private weather: Weather | null = null;
  private clipboard: Clipboard | null = null;
  private readonly unlocking = new Timer();
  private clock = clockOffset();
  private scaleId = 0;
  private readonly rebuilding = new Timer();
  private restoreClock: (() => void) | null = null;
  private restoreOsd: (() => void) | null = null;

  constructor(private readonly dir: Gio.File) {}

  enable(): void {
    const back = before && (before.locked || Date.now() - before.at < RESTART_MS) ? before : null;
    before = null;
    const controller = new Controller(this.load(), {
      changed: (state) => {
        this.save(state);
        this.applyExtras(state);
        this.distractions?.update(isFocusing(state), state.settings);
        this.island?.refresh();
      },
      timeUp: (session) => {
        if (session.kind === "break") {
          this.island?.notify({ icon: "object-select-symbolic", text: "Break is over", value: formatAmount(session.durationMs), level: null, tone: "green" }, 4000);
          Main.notify("Break is over", "Ready for the next one?");
        } else if (!this.island?.celebrate(session.title, Math.round(session.durationMs / 60_000))) {
          Main.notify("Focus complete", session.title); // the notch is out of sight
        }
        if (controller.settings.sounds) play("complete");
      },
    });

    if (back) this.clock = back.clock;
    this.noticeSleep(controller);
    controller.settle();

    this.restoreClock = moveClockAside();
    this.artwork = new Artwork(() => this.island?.refresh());
    this.media = new Media(() => {
      this.artwork?.set(this.media?.track?.artUrl ?? "");
      this.island?.refresh();
    });
    this.battery = new Battery(
      () => this.island?.refresh(),
      (event) => {
        if (controller.settings.batteryAlerts) this.announce(event);
      },
    );
    this.awake = new KeepAwake(() => this.island?.refresh(), back?.awake);
    this.weather = new Weather(() => this.island?.refresh());
    this.clipboard = new Clipboard(() => this.island?.refresh(), back?.clips);
    this.applyExtras(controller.state);
    const { weather, clipboard } = this;
    const { media, battery, artwork, awake } = this;
    const agents = new Agents();
    // Heard by the waiting end of the agent: see waitForAnswer() in src/cli/gjs.ts.
    const answer = (session: string, goOn: boolean) => this.dbus?.emit_signal("Answer", new GLib.Variant("(sb)", [session, goOn]));
    const resume = () => {
      const session = agents.resume(Date.now());
      if (session) answer(session, true);
      this.island?.refresh();
    };
    const build = () => new Island(controller, media, battery, artwork, agents, weather, clipboard, resume, this.dir, switches(awake));
    this.island = build();
    // Every size in the notch is worked out for one scale, so another scale needs another notch.
    this.scaleId = themeContext().connect("notify::scale-factor", () =>
      this.rebuilding.set(100, () => {
        this.island?.destroy();
        this.island = null;
        this.island = build();
      }),
    );
    const events: HeadphoneEvents = {
      connected: (headphones) => {
        if (controller.settings.headphones) this.island?.welcome(headphones);
      },
      disconnected: (name) => {
        if (controller.settings.headphones) this.island?.farewell(name);
      },
      battery: (headphones) => this.island?.showBattery(headphones),
    };
    const bluetooth = new BluetoothHeadphones(events);
    this.headphones = [bluetooth, new WiredHeadphones(events, (name) => bluetooth.names.has(name))];
    this.restoreOsd = redirectOsd(
      (icon, level, max) =>
        controller.settings.levels &&
        (this.island?.notify({ icon, text: "", value: `${Math.round(level * 100)}%`, level: level / Math.max(1, max), tone: "" }) ?? false),
    );

    this.live = new Live((event) => {
      if (event.kind === "network" && event.name) weather.wake();
      if (controller.settings.live) this.report(event);
    });

    this.distractions = new Distractions((app) =>
      this.island?.notify({ icon: app.get_icon(), text: `${app.get_name()} is blocked`, value: "", level: null, tone: "" }, 2200),
    );
    if (back) this.distractions.adopt(back.windows);
    this.distractions.update(isFocusing(controller.state), controller.settings, true);

    this.dbus = Gio.DBusExportedObject.wrapJSObject(INTERFACE_XML, {
      Start: (title: string, minutes: number) => controller.start(title, minutes),
      StartNext: () => controller.startNext(),
      TogglePause: () => controller.togglePause(),
      Finish: () => controller.finish(),
      Add: (title: string, at: string, minutes: number) => controller.add(title, at, minutes),
      Clear: () => controller.clear(),
      Extend: (minutes: number) => controller.extend(minutes),
      SetAutoBreak: (on: boolean) => controller.configure({ autoBreak: on }),
      Preview: (name: string) => this.preview(name, controller.settings.sounds),
      Agent: (json: string) => {
        const event = JSON.parse(json) as AgentEvent;
        const news = agents.handle(event, Date.now());
        if (event.kind === "done" || event.kind === "end") answer(event.session, false); // nothing left to go on with
        if (news && controller.settings.agents) this.tellAgent(news, controller.settings.sounds);
        this.island?.refresh();
      },
      Build: () => BUILD_ID,
      Status: () => JSON.stringify(controller.state),
    });
    this.dbus.export(Gio.DBus.session, OBJECT_PATH);

    let ticks = 0;
    this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
      this.noticeSleep(controller);
      controller.tick();
      this.live?.tick();
      if (++ticks % 4 === 0) checkAgents(agents);
      this.island?.tick();
      return GLib.SOURCE_CONTINUE;
    });

    if (back?.locked) this.unlocked();
  }

  /** Also cleans up after an enable() that failed halfway, so one step that fails must not stop the others. */
  disable(): void {
    const { isLocked } = Main.sessionMode as unknown as { isLocked: boolean };
    const awake = this.awake?.on ?? false;
    let windows: Meta.Window[] = [];
    let clips: Clip[] = [];
    const steps: (() => void)[] = [
      () => this.unlocking.clear(),
      () => this.rebuilding.clear(),
      () => void (this.scaleId && themeContext().disconnect(this.scaleId)),
      () => void (this.timer && GLib.source_remove(this.timer)),
      () => this.live?.destroy(),
      () => this.awake?.destroy(),
      () => this.weather?.destroy(),
      () => void (clips = this.clipboard?.destroy() ?? []),
      () => this.dbus?.unexport(),
      () => this.island?.destroy(),
      ...this.headphones.map((service) => () => service.destroy()),
      () => void (windows = this.distractions?.destroy(isLocked) ?? []),
      () => this.restoreOsd?.(),
      () => this.media?.destroy(),
      () => this.artwork?.destroy(),
      () => this.battery?.destroy(),
      () => this.restoreClock?.(),
    ];
    for (const step of steps) {
      try {
        step();
      } catch (e) {
        console.error("bun-island: while switching off:", e);
      }
    }
    this.scaleId = this.timer = 0;
    this.live = this.awake = this.weather = this.clipboard = this.dbus = this.island = this.distractions = null;
    this.media = this.artwork = this.battery = this.restoreOsd = this.restoreClock = null;
    this.headphones = [];
    before = { at: Date.now(), locked: isLocked, awake, windows, clock: this.clock, clips };
  }

  /** Time asleep is not time focused. */
  private noticeSleep(controller: Controller): void {
    const clock = clockOffset();
    const slept = clock - this.clock;
    if (Math.abs(slept) < SLEPT_MS) return;
    this.clock = clock;
    controller.skip(Math.round(slept));
    this.weather?.wake();
  }

  private applyExtras({ settings }: State): void {
    this.weather?.configure(settings.weather, settings.city);
    this.clipboard?.configure(settings.clipboard);
  }

  private announce({ kind, percent, msToFull }: BatteryEvent): void {
    if (kind === "charging") this.island?.power(msToFull ? `${formatAmount(msToFull)} to full` : "Plugged in", percent, false);
    else if (kind === "low") this.island?.power("Battery low", percent, true);
    else {
      const icon = `battery-level-${Math.round(percent / 10) * 10}-symbolic`;
      this.island?.notify({ icon, text: "On battery", value: `${percent}%`, level: null, tone: "" }, 3500);
    }
  }

  private report(event: LiveEvent): void {
    const show = (icon: string, text: string, value: string, tone: "" | "green" | "red" = "") => this.island?.notify({ icon, text, value, level: null, tone }, 2000);
    switch (event.kind) {
      case "caps":
        return void show("input-keyboard-symbolic", "Caps Lock", event.on ? "On" : "Off", event.on ? "green" : "");
      case "layout":
        return void show("input-keyboard-symbolic", event.name, event.short.toUpperCase());
      case "network": {
        const icon = event.wireless ? "network-wireless" : "network-wired";
        if (event.name) return void show(event.wireless ? `${icon}-signal-excellent-symbolic` : `${icon}-symbolic`, event.name, "Connected", "green");
        return void show(event.wireless ? `${icon}-offline-symbolic` : `${icon}-disconnected-symbolic`, "Network", "Disconnected", "red");
      }
    }
  }

  private tellAgent(news: AgentNews, sounds: boolean): boolean {
    const shown = this.island?.agent(news) ?? false;
    if (!shown) Main.notify(agentStatus(news), news.project); // the notch is out of sight
    if (sounds) play(({ done: "complete", failed: "dialog-error", asks: "message-new-instant" } as const)[news.kind]);
    return shown;
  }

  /** The padlock opens, as on an iPhone. */
  private unlocked(): void {
    const show = (icon: string) => this.island?.notify({ icon, text: "Unlocked", value: "", level: null, tone: "" }, 1800);
    show("changes-prevent-symbolic");
    this.unlocking.set(UNLOCK_MS, () => show("changes-allow-symbolic"));
  }

  /** Plays an animation without waiting for the real thing. */
  private preview(name: string, sounds: boolean): boolean {
    const { island } = this;
    if (!island) return false;
    switch (name) {
      case "connect":
        return island.welcome({ name: "Your headphones", battery: 85 });
      case "disconnect":
        return island.farewell("Your headphones");
      case "charging":
        return island.power("45m to full", 64, false);
      case "low":
        return island.power("Battery low", 10, true);
      case "party":
        return island.celebrate("Deep work", 25);
      case "claude":
      case "opencode":
        return this.tellAgent({ agent: name, kind: "done", project: "Your project" }, sounds);
      case "asks":
        return this.tellAgent({ agent: "claude", kind: "asks", project: "Your project" }, sounds);
      case "unlock":
        this.unlocked();
        return true;
      case "wifi":
        this.report({ kind: "network", name: "Home Wi-Fi", wireless: true });
        return true;
      case "caps":
        this.report({ kind: "caps", on: true });
        return true;
      default:
        return false;
    }
  }

  private get file(): Gio.File {
    return Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_state_dir(), "bun-island", "state.json"]));
  }

  private load(): State {
    let json: string;
    try {
      const [, bytes] = this.file.load_contents(null);
      json = new TextDecoder().decode(bytes);
    } catch {
      return emptyState(Date.now()); // first run: no file yet
    }
    try {
      JSON.parse(json);
    } catch (e) {
      // It is about to be replaced by an empty one; keep what can be read by hand.
      console.warn("bun-island: damaged state, kept as state.json.broken:", e);
      GLib.file_set_contents(`${this.file.get_path()}.broken`, json);
    }
    return parseState(json, Date.now());
  }

  private save(state: State): void {
    try {
      GLib.mkdir_with_parents(this.file.get_parent()!.get_path()!, 0o700);
      GLib.file_set_contents(this.file.get_path()!, JSON.stringify(state, null, 2));
    } catch (e) {
      console.error("bun-island: could not save state", e);
    }
  }
}

const play = (sound: string) => Shell.Global.get().display.get_sound_player().play_from_theme(sound, "Bun Island", null);

const themeContext = () => St.ThemeContext.get_for_stage(Shell.Global.get().stage as Clutter.Stage);

/** Paused sessions and breaks are free time: everything comes back. */
function isFocusing({ session }: State): boolean {
  return session?.kind === "focus" && session.pausedAt === null;
}

/** The notch sits where GNOME keeps its clock, so the clock moves to the right side, as on macOS. */
function moveClockAside(): (() => void) | null {
  const panel = Main.panel as unknown as { _rightBox: Clutter.Actor; statusArea: { dateMenu?: { container: Clutter.Actor } } };
  const clock = panel.statusArea.dateMenu?.container;
  const home = clock?.get_parent();
  if (!clock || !home) return null;
  const index = home.get_children().indexOf(clock);
  home.remove_child(clock);
  panel._rightBox.insert_child_at_index(clock, 0);
  return () => {
    clock.get_parent()?.remove_child(clock);
    home.insert_child_at_index(clock, index);
  };
}
