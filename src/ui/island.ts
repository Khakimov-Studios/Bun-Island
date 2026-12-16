import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import type GObject from "gi://GObject";
import Mtk from "gi://Mtk";
import Shell from "gi://Shell";
import St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

import type { AgentNews, Agents } from "../core/agents";
import type { Rgb } from "../core/color";
import type { Controller } from "../core/controller";
import { ACCENTS } from "../core/settings";
import type { Artwork } from "../services/artwork";
import type { Battery } from "../services/battery";
import type { Headphones } from "../services/bluetooth";
import type { Clipboard } from "../services/clipboard";
import type { Media } from "../services/media";
import type { Switch } from "../services/quick";
import { changeBrightness, changeVolume, getBrightness, getVolume, setBrightness, setVolume } from "../services/system";
import type { Weather } from "../services/weather";
import { Timer } from "../timer";
import { AGENT_COLORS } from "./agent-mark";
import { Compact, type Activity } from "./compact";
import { burst } from "./confetti";
import { RoundClip } from "./corners";
import { Glow } from "./glow";
import type { Level } from "./level";
import { CLOSE, Focus, OPEN, SNAPPY, Spring, cascade, tuneMotion } from "./motion";
import { AiPage } from "./pages/ai";
import { ClipsPage } from "./pages/clips";
import { FocusPage } from "./pages/focus";
import { LimitsPage } from "./pages/limits";
import { MusicPage } from "./pages/music";
import { PlanPage } from "./pages/plan";
import { QuickPage } from "./pages/quick";
import { SettingsPage } from "./pages/settings";
import { SystemPage } from "./pages/system";
import { WeatherPage } from "./pages/weather";
import { createEar } from "./ring";
import { Splash, agentStatus } from "./splash";
import { Strip, direction, type PageName } from "./strip";
import { CLOSED_RADIUS, GAP, OPEN_RADIUS, TOP, WIDTH, scaleFactor, texts, type Page } from "./widgets";

const EAR = 9;
/** The tallest page, so the root never has to grow. */
const MAX_PAGE = 352;
/** How far the shadow can reach beyond the notch. */
const SHADOW_REACH = 64;
/** Corners and shadow are fully grown this far below the panel. */
const SHAPED_AT = 60;
/** Wait a moment before closing, so brushing past the edge does not make it flicker. */
const CLOSE_DELAY_MS = 160;
/** Coming back this soon finds the page that was left, unless music or a session started or ended since. */
const RETURN_MS = 8000;
const SPLASH_MS = 3800;
const PARTY_MS = 4600;
const AGENT_MS = 4600;
const ALARM: Rgb = [255, 69, 58];
/** Confetti, in the accent colours. */
const PAPER = Object.values(ACCENTS);
const FAREWELL_MS = 2700;
const SCROLL_STEP = 0.04;
/** A touch within this time of opening is the one that opened it. */
const SAME_TOUCH_MS = 100;
/** Longer than any animation here. */
const CLEAN_MS = 1000;
/** How much the closed notch swells under the pointer when it opens on a click. */
const SWELL = { width: 12, height: 3 };

const volumeIcon = (level: number) => `audio-volume-${level === 0 ? "muted" : level < 0.34 ? "low" : level < 0.67 ? "medium" : "high"}-symbolic`;

const LEVELS: Level[] = [
  { name: "Volume", icon: volumeIcon, get: getVolume, set: setVolume, change: changeVolume },
  { name: "Brightness", icon: () => "display-brightness-symbolic", get: getBrightness, set: setBrightness, change: changeBrightness },
];

export class Island {
  /** Transparent, never takes input; only positions the notch. */
  private readonly root: St.Widget;
  private readonly body: St.Widget;
  private readonly widthSpring: Spring;
  private readonly heightSpring: Spring;
  /** Behind the content: a shadow, a coloured light over it, and the black shape. */
  private readonly shadow = new St.Widget({ style_class: "bi-shadow", opacity: 0 });
  private readonly shape = new St.Widget({ style_class: "bi-shape" });
  private readonly glow = new Glow();
  private splashGlow: Rgb | null = null;
  /** Keeps the content inside the round corners while the notch moves; at rest it fits by itself. */
  private readonly roundClip = new RoundClip();
  /** The grey surface the open notch carries its content on. Grows with the notch, always parallel to its edge. */
  private readonly tray = new St.Widget({ style_class: "bi-tray", visible: false });
  private readonly compact: Compact;
  private readonly expanded: St.Widget;
  private readonly expandedFocus: Focus;
  private readonly splash: Splash;
  private readonly splashFocus: Focus;
  /** Pending while the notch is grown for a splash. */
  private readonly splashTimer = new Timer();
  /** When the notch last closed, and what was going on then. */
  private left: { at: number; leading: PageName } = { at: 0, leading: "focus" };
  private readonly compactFocus: Focus;
  private readonly strip: Strip;
  private readonly pages: Record<PageName, Page>;

  /** GNOME destroys the widgets itself when the session ends; late callbacks must then do nothing. */
  private gone = false;
  private page: PageName = "focus";
  private isOpen = false;
  private activity: Activity | null = null;
  private readonly activityTimer = new Timer();
  private readonly closeTimer = new Timer();
  /** Held while typing: it brings the keyboard to the notch. */
  private grab: Clutter.Grab | null = null;
  /** Opened by a finger. A finger does not hover, so the notch stays until something else is touched. */
  private touched = false;
  private openedAt = 0;
  private held = false;
  private readonly scale = scaleFactor();
  /** Runs while anything in the notch may be changing. */
  private readonly cleaner: Clutter.Timeline;
  private readonly monitorsId: number;
  private readonly panelId: number;

  constructor(
    private readonly controller: Controller,
    private readonly media: Media,
    private readonly battery: Battery,
    private readonly artwork: Artwork,
    private readonly agents: Agents,
    weather: Weather,
    clipboard: Clipboard,
    resume: () => void,
    assets: Gio.File,
    switches: Switch[],
  ) {
    const s = this.scale;
    this.compact = new Compact(controller, media, artwork, weather, s);
    const resize = () => this.resize();
    const hold = (held: boolean) => this.hold(held);
    this.pages = {
      focus: new FocusPage(controller, s, resize),
      music: new MusicPage(media, artwork, s, hold),
      plan: new PlanPage(controller, s, { resize, start: () => this.goTo("focus") }),
      weather: new WeatherPage(weather, s, { resize, isOn: () => controller.settings.weather, choose: (city) => controller.configure({ city }) }),
      quick: new QuickPage(switches, LEVELS, s, hold),
      clips: new ClipsPage(clipboard, s, {
        resize,
        isOn: () => controller.settings.clipboard,
        copied: () => this.notify({ icon: "object-select-symbolic", text: "Copied", value: "Copied", level: null, tone: "green" }),
      }),
      system: new SystemPage(s),
      ai: new AiPage(agents, s, resize, resume),
      limits: new LimitsPage(s),
      settings: new SettingsPage(controller, s, resize),
    };

    const icon = (name: string) => new Gio.FileIcon({ file: assets.get_child(name) });
    this.strip = new Strip(s, { ai: icon("ai-symbolic.svg"), limits: icon("limits-symbolic.svg") }, (page) => this.goTo(page));
    this.strip.select(this.page, false);
    this.expanded = new St.Widget({ layout_manager: new Clutter.FixedLayout(), width: WIDTH * s, opacity: 0, visible: false });
    this.expanded.add_child(this.strip.actor);
    for (const [name, page] of Object.entries(this.pages)) {
      page.actor.visible = name === this.page;
      this.expanded.add_child(page.actor);
    }

    // The content is clipped separately from the body, so the body can still cast its shadow.
    const clip = new St.Widget({ clip_to_allocation: true, layout_manager: new Clutter.FixedLayout() });
    this.splash = new Splash(assets.get_child("headphones.png"), s);
    for (const layer of [this.compact.actor, this.expanded, this.splash.actor]) {
      clip.add_child(layer);
      layer.add_constraint(new Clutter.AlignConstraint({ source: clip, align_axis: Clutter.AlignAxis.X_AXIS, factor: 0.5 }));
    }

    this.body = new St.Widget({
      style_class: "bi-body",
      reactive: true,
      track_hover: true,
      layout_manager: new Clutter.FixedLayout(),
    });
    for (const layer of [this.shadow, this.glow.actor, this.shape]) {
      this.body.add_child(layer);
      layer.add_constraint(new Clutter.BindConstraint({ source: this.body, coordinate: Clutter.BindCoordinate.SIZE }));
    }
    this.body.add_child(this.tray);
    this.body.add_child(clip);
    clip.add_constraint(new Clutter.BindConstraint({ source: this.body, coordinate: Clutter.BindCoordinate.SIZE }));
    clip.add_effect(this.roundClip.effect);
    this.body.connect("notify::hover", () => this.onHover());
    this.body.connect("scroll-event", (_a, event) => this.onScroll(event));
    this.body.connect("captured-event", (_a, event) => this.onCaptured(event));
    for (const { input } of Object.values(this.pages)) input?.connect("key-focus-in", () => this.startTyping(input));

    this.expandedFocus = new Focus(this.expanded);
    this.compactFocus = new Focus(this.compact.actor);
    this.splashFocus = new Focus(this.splash.actor);
    // Whole, even pixels: anything else makes the centred text shimmer while it moves.
    this.widthSpring = new Spring(this.body, 0, (w) => {
      this.body.width = 2 * Math.round(w / 2);
      this.reshape();
      this.repaintAround();
    });
    // Springing back past the panel's edge would show a gap, so the height stops there.
    this.heightSpring = new Spring(this.body, 0, (h) => {
      const height = Math.max(Main.panel.height, Math.round(h));
      this.body.height = height;
      this.reshape();
      this.repaintAround();
    });

    this.root = new St.Widget({ name: "bunIsland", reactive: false, layout_manager: new Clutter.FixedLayout() });
    this.root.add_child(this.body);
    this.body.add_constraint(new Clutter.AlignConstraint({ source: this.root, align_axis: Clutter.AlignAxis.X_AXIS, factor: 0.5 }));
    this.addEars();
    this.cleaner = new Clutter.Timeline({ actor: this.root, duration: CLEAN_MS });
    this.cleaner.connect("new-frame", () => this.repaintAround());
    this.root.connect("destroy", () => {
      this.gone = true;
      this.cleaner.stop();
    });

    Main.layoutManager.addChrome(this.root, { affectsStruts: false, trackFullscreen: true });
    this.monitorsId = (Main.layoutManager as unknown as GObject.Object).connect("monitors-changed" as never, () => this.place());
    this.panelId = Main.panel.connect("notify::height", () => this.place());
    this.place();
    this.refresh();
  }

  destroy(): void {
    this.stopTyping();
    for (const timer of [this.closeTimer, this.activityTimer, this.splashTimer]) timer.clear();
    Main.layoutManager.disconnect(this.monitorsId);
    Main.panel.disconnect(this.panelId);
    // Not removeChrome() first: that takes it off the stage while its animations still run, which Clutter warns of.
    // Destroying it is enough, as GNOME stops tracking chrome that is destroyed.
    this.root.destroy();
  }

  /** Copies the current state into the widgets that can be seen. */
  refresh(): void {
    if (this.gone) return;
    this.update();
    this.repaintAround();
  }

  private update(): void {
    const { speed, bounce, agents } = this.controller.settings;
    tuneMotion(speed, bounce);
    this.compact.refresh(this.activity, agents ? this.agents.view(Date.now()) : null);
    if (!this.isOpen) {
      if (!this.splashTimer.pending) this.widthSpring?.to(this.size()[0], SNAPPY);
      return;
    }
    this.pages[this.page].refresh();
    this.strip.refresh(this.activity, this.battery);
  }

  /** Called twice a second. */
  tick(): void {
    if (this.gone) return;
    const { changes } = texts;
    this.update();
    if (texts.changes !== changes) this.repaintAround();
    this.refreshGlow();
    if (this.isOpen) this.pages[this.page].tick?.();
    else this.compact.dance();
  }

  /** Shows a short message in the notch. False when the notch is hidden behind a full-screen window. */
  notify(activity: Activity, ms = 1600): boolean {
    if (this.gone || Main.layoutManager.primaryMonitor?.inFullscreen) return false;
    this.activity = activity;
    this.activityTimer.set(ms, () => {
      this.activity = null;
      this.refresh();
    });
    this.refresh();
    this.keepClean();
    return true;
  }

  /** Grows to show headphones that just connected. Like the others here, false when a fullscreen window covers the notch. */
  welcome(headphones: Headphones): boolean {
    const news = { icon: "audio-headphones-symbolic", text: headphones.name, value: "Connected", tone: "" } as const;
    return this.present(news, SPLASH_MS, ACCENTS.green, (fresh) => this.splash.arrive(headphones, this.controller.settings.accent, fresh));
  }

  /** Grows to see headphones off. */
  farewell(name: string): boolean {
    const news = { icon: "audio-headphones-symbolic", text: name, value: "Disconnected", tone: "" } as const;
    return this.present(news, FAREWELL_MS, null, (fresh) => this.splash.leave(name, fresh));
  }

  /** The battery level became known a moment after the headphones connected. */
  showBattery(headphones: Headphones): void {
    if (this.splashTimer.pending) this.splash.showBattery(headphones, this.controller.settings.accent);
  }

  /** The charger was plugged in, or the battery is nearly empty. */
  power(status: string, percent: number, low: boolean): boolean {
    const news = { icon: low ? "battery-caution-symbolic" : "battery-good-charging-symbolic", text: low ? status : "Charging", value: `${percent}%`, tone: low ? "red" : "green" } as const;
    return this.present(news, SPLASH_MS, low ? ALARM : ACCENTS.green, (fresh) => this.splash.charge(status, percent, low, fresh));
  }

  /** A focus session ran its full length. */
  celebrate(title: string, minutes: number): boolean {
    const { accent, confetti } = this.controller.settings;
    const news = { icon: "object-select-symbolic", text: "Focus complete", value: "Focus complete", tone: "green" } as const;
    const shown = this.present(news, PARTY_MS, ACCENTS[accent], (fresh) => this.splash.complete(title, minutes, accent, fresh));
    if (shown && confetti) burst(this.root, this.body, this.widthSpring.target, PAPER, this.scale);
    return shown;
  }

  /** A coding agent has finished or failed, or waits for an answer. */
  agent(agent: AgentNews): boolean {
    const [icon, tone] = ({ done: ["object-select-symbolic", "green"], failed: ["dialog-error-symbolic", "red"], asks: ["dialog-question-symbolic", ""] } as const)[agent.kind];
    const news = { icon, text: agent.project, value: agentStatus(agent), tone };
    return this.present(news, AGENT_MS, agent.kind === "failed" ? ALARM : AGENT_COLORS[agent.agent], (fresh) => this.splash.agent(agent, fresh));
  }

  private present(news: Omit<Activity, "level">, ms: number, glow: Rgb | null, play: (fresh: boolean) => void): boolean {
    if (this.gone || Main.layoutManager.primaryMonitor?.inFullscreen) return false;
    if (this.isOpen) {
      this.notify({ ...news, level: null }, ms);
      return true;
    }
    const fresh = !this.splashTimer.pending;
    this.splashGlow = glow;
    this.splashTimer.set(ms, () => {
      this.endSplash();
      this.compactFocus.show(90);
      this.resize();
    });
    if (fresh) {
      this.compactFocus.hide();
      this.splashFocus.show(40);
    }
    play(fresh);
    this.resize();
    this.refreshGlow();
    return true;
  }

  private endSplash(): void {
    this.splashTimer.clear();
    this.refreshGlow();
    this.splashFocus.hide();
  }

  /** Light around the notch, in the colour of what it shows. */
  private refreshGlow(): void {
    const { settings } = this.controller;
    const playing = this.isOpen && this.page === "music" && this.media.playing;
    const agent = this.isOpen && this.page === "ai" ? this.agents.view(Date.now()) : null;
    const around = playing ? (this.artwork.art?.color ?? null) : agent ? AGENT_COLORS[agent.agent] : null;
    const color = !settings.glow ? null : this.splashTimer.pending ? this.splashGlow : around;
    this.glow.set(color, (playing || (!!agent && !agent.paused)) && !this.splashTimer.pending, () => this.repaintAround());
  }

  // ── Geometry ────────────────────────────────────────────────────────────

  private addEars(): void {
    const source = this.body;
    const size = EAR * this.scale;
    const { LEFT, RIGHT } = Clutter.SnapEdge;
    // A SnapConstraint moves a single edge, so pin both or the ear stretches with the notch.
    const left = createEar("left", size);
    left.add_constraint(new Clutter.SnapConstraint({ source, from_edge: LEFT, to_edge: LEFT, offset: -size }));
    left.add_constraint(new Clutter.SnapConstraint({ source, from_edge: RIGHT, to_edge: LEFT }));
    const right = createEar("right", size);
    right.add_constraint(new Clutter.SnapConstraint({ source, from_edge: LEFT, to_edge: RIGHT }));
    right.add_constraint(new Clutter.SnapConstraint({ source, from_edge: RIGHT, to_edge: RIGHT, offset: size }));
    this.root.add_child(left);
    this.root.add_child(right);
  }

  private place(): void {
    const monitor = Main.layoutManager.primaryMonitor;
    if (!monitor) return;
    const s = this.scale;
    const bar = Main.panel.height;
    const width = (WIDTH + 2 * EAR) * s;
    this.root.set_position(monitor.x + Math.floor((monitor.width - width) / 2), monitor.y);
    this.root.set_size(width, bar + MAX_PAGE * s);
    this.compact.setHeight(bar);
    this.strip.actor.height = bar;
    this.splash.actor.height = bar + Splash.HEIGHT * s;
    for (const page of Object.values(this.pages)) page.actor.y = bar;
    const [w, h] = this.size();
    this.widthSpring.snap(w);
    this.heightSpring.snap(h);
  }

  /**
   * GNOME repaints only the spots it thinks changed, and it misjudges shadows that shrink and text that changes
   * under a blur: strips of shadow stayed on the wallpaper, and bits of the last number beside the new one.
   * So after any change, repaint everything the notch and its shadow can touch.
   */
  private repaintAround(): void {
    if (this.gone) return;
    const reach = SHADOW_REACH * this.scale;
    const { width, height } = this.root;
    this.root.queue_redraw_with_clip(new Mtk.Rectangle({ x: -reach, y: 0, width: width + 2 * reach, height: height + reach }));
  }

  /** Repaints on every frame until all that was just set in motion has come to rest. */
  private keepClean(): void {
    this.cleaner.rewind();
    if (!this.cleaner.is_playing()) this.cleaner.start();
  }

  /** Rounder corners and a deeper shadow as the notch grows, with everything inside following its outline. */
  private reshape(): void {
    if (!this.heightSpring) return; // still being built
    const s = this.scale;
    const { width, height } = this.body;
    const below = height - Main.panel.height;
    const grown = Math.min(1, below / (SHAPED_AT * s));
    const radius = Math.round(CLOSED_RADIUS + (OPEN_RADIUS - CLOSED_RADIUS) * grown);
    this.shadow.opacity = Math.round(255 * grown);
    round(this.shape, radius, true);

    const trayHeight = below - (TOP + GAP) * s;
    this.tray.visible = trayHeight > 8 * s;
    if (this.tray.visible) {
      this.tray.set_position(GAP * s, Main.panel.height + TOP * s);
      this.tray.set_size(width - 2 * GAP * s, trayHeight);
      this.tray.opacity = Math.round(255 * Math.min(1, grown * 1.2));
      round(this.tray, Math.min(radius - GAP, Math.floor(trayHeight / 2 / s)), false);
    }

    const moving = this.widthSpring.moving || this.heightSpring.moving;
    this.roundClip.shape(moving ? { width, height, radius: radius * s } : null);
  }

  private size(): [number, number] {
    const bar = Main.panel.height;
    if (!this.isOpen && this.splashTimer.pending) return [Splash.WIDTH * this.scale, bar + Splash.HEIGHT * this.scale];
    return this.isOpen
      ? [WIDTH * this.scale, bar + this.pages[this.page].height * this.scale]
      : this.body.hover
        ? [this.compact.width + SWELL.width * this.scale, bar + SWELL.height * this.scale]
        : [this.compact.width, bar];
  }

  private resize(): void {
    if (!this.heightSpring) return; // a page reported its size while still being built
    this.keepClean();
    const [width, height] = this.size();
    const feel = this.isOpen || this.splashTimer.pending ? OPEN : CLOSE;
    this.widthSpring.to(width, feel);
    this.heightSpring.to(height, feel);
  }

  // ── Opening, closing, pages ─────────────────────────────────────────────

  private goTo(name: PageName): void {
    if (name === this.page) return;
    if (this.touched) this.body.grab_key_focus(); // leaves the text field, but stays open
    else this.stopTyping();
    const side = direction(this.page, name);
    const old = this.pages[this.page].actor;
    const page = this.pages[name];
    this.page = name;
    this.strip.select(name, this.isOpen);

    page.actor.remove_all_transitions();
    page.actor.set({ visible: true, opacity: 255, translation_x: 0 });
    page.refresh();
    if (!this.isOpen) {
      // Nothing to see yet; setOpen brings the page in.
      old.visible = false;
      return;
    }
    old.ease({
      opacity: 0,
      translation_x: -side * 40 * this.scale,
      duration: 160,
      mode: Clutter.AnimationMode.EASE_OUT_QUAD,
      onComplete: () => void (old.visible = old === this.pages[this.page].actor),
    } as object);
    cascade(page.parts, { x: side * 36 * this.scale }, 40);
    page.appear?.();
    this.resize();
  }

  private onHover(): void {
    this.closeTimer.clear();
    if (this.body.hover) {
      if (this.controller.settings.openOn === "hover") this.setOpen(true);
      else if (!this.isOpen) this.resize();
    } else if (!this.grab && !this.held) {
      this.closeTimer.set(CLOSE_DELAY_MS, () => {
        if (this.isOpen) this.setOpen(false);
        else this.resize();
      });
    }
  }

  private setOpen(open: boolean): void {
    if (open === this.isOpen) return;
    if (this.splashTimer.pending) this.endSplash();
    const leading = this.leading();
    if (!open) this.left = { at: Date.now(), leading };
    else if (Date.now() - this.left.at > RETURN_MS || leading !== this.left.leading) this.goTo(leading);
    this.isOpen = open;
    if (open) this.openedAt = Date.now();
    this.refresh();
    this.refreshGlow();
    this.resize();
    if (open) {
      const page = this.pages[this.page];
      this.compactFocus.hide();
      this.expandedFocus.show(50);
      cascade([this.strip.actor], { y: -8 * this.scale }, 60);
      cascade(page.parts, { y: 14 * this.scale }, 70);
      page.appear?.();
    } else {
      this.expandedFocus.hide();
      this.compactFocus.show(90);
    }
  }

  /** The notch opens on whatever is going on, in the order in which the closed one shows it. */
  private leading(): PageName {
    const { settings, session } = this.controller.state;
    if (settings.agents && this.agents.leads(Date.now())) return "ai";
    if (!session && this.media.playing) return "music";
    return this.compact.idleWeather ? "weather" : "focus";
  }

  // ── Input ───────────────────────────────────────────────────────────────

  private onScroll(event: Clutter.Event): boolean {
    if (!this.controller.settings.scrollVolume) return Clutter.EVENT_PROPAGATE;
    if (event.is_pointer_emulated()) return Clutter.EVENT_STOP; // the same turn of the wheel, told twice
    let delta = 0;
    switch (event.get_scroll_direction()) {
      case Clutter.ScrollDirection.UP:
        delta = SCROLL_STEP;
        break;
      case Clutter.ScrollDirection.DOWN:
        delta = -SCROLL_STEP;
        break;
      case Clutter.ScrollDirection.SMOOTH:
        delta = -event.get_scroll_delta()[1] * SCROLL_STEP;
        break;
    }
    const level = delta === 0 ? null : changeVolume(delta);
    if (level !== null) this.notify(volumeActivity(level));
    return Clutter.EVENT_STOP;
  }

  /** While typing the notch holds the whole keyboard and pointer: Escape or a click elsewhere gives them back. */
  private onCaptured(event: Clutter.Event): boolean {
    this.keepClean(); // whatever this event sets off
    if (!this.grab && event.type() === Clutter.EventType.TOUCH_BEGIN) {
      const opening = !this.isOpen || Date.now() - this.openedAt < SAME_TOUCH_MS;
      this.setOpen(true);
      this.touched = true;
      this.takeInput();
      return opening ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    }
    if (!this.isOpen && event.type() === Clutter.EventType.BUTTON_PRESS) {
      this.setOpen(true);
      return Clutter.EVENT_STOP;
    }
    if (!this.grab) return Clutter.EVENT_PROPAGATE;
    if (event.type() === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
      this.stopTyping();
      return Clutter.EVENT_STOP;
    }
    if (event.type() === Clutter.EventType.BUTTON_PRESS || event.type() === Clutter.EventType.TOUCH_BEGIN) {
      if (!this.contains(...event.get_coords())) {
        this.stopTyping();
        return Clutter.EVENT_STOP;
      }
    }
    return Clutter.EVENT_PROPAGATE;
  }

  private startTyping(input: Clutter.Text): void {
    if (this.grab) return;
    // Clicking the field focused it already. Let go first, or popModal would later "restore" that focus.
    const stage = this.root.get_stage() as Clutter.Stage;
    stage.set_key_focus(null);
    this.takeInput();
    input.grab_key_focus();
  }

  private takeInput(): void {
    this.closeTimer.clear();
    this.grab = Main.pushModal(this.body, { actionMode: Shell.ActionMode.POPUP });
  }

  /** Stays open while something is being dragged, even when the pointer slips off the notch. */
  private hold(held: boolean): void {
    this.held = held;
    if (!held) this.resumeHover();
  }

  private stopTyping(): void {
    const { grab } = this;
    if (!grab) return;
    const { touched } = this;
    this.grab = null;
    this.touched = false;
    Main.popModal(grab);
    if (touched) this.setOpen(false);
    else this.resumeHover();
  }

  private resumeHover(): void {
    // The grab froze hover tracking, so work out afresh whether the pointer is still here.
    const [x, y] = Shell.Global.get().get_pointer();
    this.body.hover = this.contains(x, y);
    this.onHover();
  }

  private contains(x: number, y: number): boolean {
    const [bx, by] = this.body.get_transformed_position();
    return x >= bx && y >= by && x < bx + this.body.width && y < by + this.body.height;
  }
}

function volumeActivity(level: number): Activity {
  return { icon: volumeIcon(level), text: "", value: `${Math.round(level * 100)}%`, level, tone: "" };
}

function round(widget: St.Widget, radius: number, onlyBottom: boolean): void {
  const style = `border-radius: ${onlyBottom ? "0 0 " : ""}${radius}px${onlyBottom ? ` ${radius}px` : ""};`;
  if (widget.style !== style) widget.style = style;
}
