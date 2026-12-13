import Clutter from "gi://Clutter";
import type Gio from "gi://Gio";
import St from "gi://St";

import type { AgentName, AgentView } from "../core/agents";
import type { Controller } from "../core/controller";
import { describeAir, type Air } from "../core/air";
import { formatRemaining, progress, remainingMs } from "../core/session";
import { ACCENTS } from "../core/settings";
import { describeSky, formatTemp } from "../core/weather";
import type { Artwork } from "../services/artwork";
import { privacy } from "../services/live";
import type { Media } from "../services/media";
import type { Weather } from "../services/weather";
import { AgentMark } from "./agent-mark";
import { Cover } from "./cover";
import { Focus, SNAPPY, cascade, pop } from "./motion";
import { Ring } from "./ring";
import { Bar, CLOSED_GAP, CLOSED_RADIUS, label, row, setText } from "./widgets";

/** The closed notch hugs its content between these. */
const MIN_WIDTH = 190;
const MAX_WIDTH = 340;
const HUD_WIDTH = 300;
const BEATS = [0.45, 1, 0.65, 0.85];

/** A short message that takes over the notch for a moment. */
export interface Activity {
  icon: Gio.Icon | string;
  text: string;
  value: string;
  /** Fraction for the bar; null hides it. */
  level: number | null;
  tone: "" | "green" | "red";
}

/** The closed notch: one of five layers, whichever matters most right now. */
export class Compact {
  readonly actor: St.Widget;
  private readonly focus: St.BoxLayout;
  private readonly music: St.BoxLayout;
  private readonly agent: St.BoxLayout;
  private readonly hud: St.BoxLayout;

  private readonly ring: Ring;
  private readonly title = label("bi-title", { x_expand: true });
  private readonly time = label("bi-time");

  private readonly cover: Cover;
  private readonly song = label("bi-title", { x_expand: true });
  private readonly beats: St.BoxLayout;
  /** The same little equalizer beside the time, for music during a session. */
  private readonly sideBeats: St.BoxLayout;

  private readonly marks: Record<AgentName, AgentMark>;
  private shownAgent: AgentName = "claude";
  private resting = false;
  private readonly doing = label("bi-title", { x_expand: true });
  private readonly agentTime = label("bi-time");

  private readonly weather: St.BoxLayout;
  private readonly skyIcon = new St.Icon({ icon_size: 16, y_align: Clutter.ActorAlign.CENTER });
  private readonly sky = label("bi-title", { x_expand: true });
  private readonly temp = label("bi-time");
  private readonly airDot = new St.Widget({ style_class: "bi-air-dot", y_align: Clutter.ActorAlign.CENTER });
  private readonly airText = label("bi-air-text");
  private readonly air = row("bi-air-badge", [this.airDot, this.airText], { y_align: Clutter.ActorAlign.CENTER });

  private readonly hudIcon = new St.Icon({ style_class: "bi-hud-icon", icon_size: 16, y_align: Clutter.ActorAlign.CENTER });
  private readonly hudText = label("bi-title", { x_expand: true });
  private readonly hudBar: Bar;
  private readonly hudValue = label("bi-time bi-hud-value");

  /** Lit while something records, films or listens; one for each of the lasting layers. */
  private readonly dots = [createDot(), createDot(), createDot(), createDot()] as const;

  private active: St.BoxLayout;
  private readonly focusOf = new Map<St.BoxLayout, Focus>();
  private beat = 0;
  private shownTitle = "";
  private shownSong = "";
  private shownDoing = "";
  private shownIcon = "";
  private shownLevel: number | null = null;
  /** What the width of the layer in view was worked out for. */
  private fitted = "";

  constructor(private readonly controller: Controller, private readonly media: Media, private readonly artwork: Artwork, private readonly forecast: Weather, private readonly s: number) {
    this.ring = new Ring(20 * s, 2.5 * s);
    this.ring.actor.y_align = Clutter.ActorAlign.CENTER;
    this.cover = new Cover(20 * s, CLOSED_RADIUS - CLOSED_GAP, 12);
    this.hudBar = new Bar(84 * s, "bi-bar bi-hud-bar", SNAPPY);
    this.marks = { claude: new AgentMark("claude", 20 * s), opencode: new AgentMark("opencode", 20 * s) };
    this.marks.opencode.actor.hide();
    this.beats = createBeats();
    this.sideBeats = createBeats();

    this.focus = row("bi-compact", [this.ring.actor, this.title, this.sideBeats, this.time, this.dots[0]]);
    this.music = row("bi-compact", [this.cover.actor, this.song, this.beats, this.dots[1]]);
    this.agent = row("bi-compact", [this.marks.claude.actor, this.marks.opencode.actor, this.doing, this.agentTime, this.dots[2]]);
    this.weather = row("bi-compact", [this.skyIcon, this.sky, this.air, this.temp, this.dots[3]]);
    this.hud = row("bi-compact", [this.hudIcon, this.hudText, this.hudBar.actor, this.hudValue]);
    this.active = this.focus;

    this.actor = new St.Widget({ layout_manager: new Clutter.FixedLayout(), width: MAX_WIDTH * s });
    for (const layer of this.layers) {
      this.focusOf.set(layer, new Focus(layer));
      layer.add_constraint(new Clutter.AlignConstraint({ source: this.actor, align_axis: Clutter.AlignAxis.X_AXIS, factor: 0.5 }));
      layer.connect("style-changed", () => (this.fitted = "")); // another font, for example
      layer.visible = layer === this.active;
      layer.opacity = layer === this.active ? 255 : 0;
      this.actor.add_child(layer);
    }
  }

  private get layers(): St.BoxLayout[] {
    return [this.focus, this.music, this.agent, this.weather, this.hud];
  }

  setHeight(height: number): void {
    this.actor.height = height;
    for (const layer of this.layers) layer.height = height;
  }

  /** How wide the notch should be for what it shows. */
  get width(): number {
    return this.active.width;
  }

  refresh(activity: Activity | null, agent: AgentView | null): void {
    this.refreshDots();
    const { session } = this.controller.state;
    const track = this.media.track;
    const music = !!track?.playing && this.controller.settings.music;
    if (activity) {
      // Holding a volume key announces many times a second, each with a new icon object: compare what they
      // show, and pop only when the message first appears.
      const fresh = this.active !== this.hud;
      const icon = typeof activity.icon === "string" ? activity.icon : (activity.icon.to_string() ?? "");
      const swapped = icon !== this.shownIcon;
      if (swapped || !icon) {
        this.shownIcon = icon;
        if (typeof activity.icon === "string") this.hudIcon.icon_name = activity.icon;
        else this.hudIcon.gicon = activity.icon;
      }
      // Room for "100%", so the bar stays put while the number grows.
      this.hudValue.width = activity.level === null ? -1 : 40 * this.s;
      setText(this.hudText, activity.text);
      setText(this.hudValue, activity.value);
      this.hudBar.actor.visible = activity.level !== null;
      this.hudBar.set(activity.level ?? 0, activity.tone);
      this.hud.style_class = `bi-compact ${activity.tone}`.trim();
      this.show(this.hud);
      // A message that changes its icon pops again, and so does a level when the end of the scale is reached.
      const edge = activity.level === 0 || activity.level === 1;
      if (fresh || (swapped && activity.level === null) || (edge && activity.level !== this.shownLevel)) pop(this.hudIcon);
      this.shownLevel = activity.level;
    } else if (agent) {
      if (agent.agent !== this.shownAgent) {
        this.marks[this.shownAgent].actor.hide();
        this.shownAgent = agent.agent;
        this.marks[agent.agent].actor.show();
      }
      this.resting = agent.paused;
      setText(this.doing, agent.label);
      if (agent.label !== this.shownDoing && this.active === this.agent) cascade([this.doing], { y: 10 });
      this.shownDoing = agent.label;
      // A focus session keeps its clock in sight.
      const now = Date.now();
      this.agentTime.visible = !agent.paused || !!session;
      setText(this.agentTime, formatRemaining(session ? remainingMs(session, now) : now - agent.since));
      const style = agent.asks ? "bi-compact asks" : "bi-compact";
      if (this.agent.style_class !== style) this.agent.style_class = style;
      this.show(this.agent);
    } else if (!session && track && music) {
      const { art } = this.artwork;
      this.cover.set(art);
      this.tint(this.beats);
      setText(this.song, track.title);
      if (track.title !== this.shownSong && this.active === this.music) cascade([this.song], { y: 10 });
      this.shownSong = track.title;
      this.show(this.music);
    } else if (this.idleWeather) {
      const { icon, temp, air } = this.idleWeather;
      const { sky, text } = describeSky(icon);
      if (this.skyIcon.icon_name !== icon) this.skyIcon.icon_name = icon;
      this.skyIcon.style_class = `bi-hud-icon bi-sky-icon ${sky}`;
      setText(this.sky, text);
      setText(this.temp, formatTemp(temp));
      this.air.visible = !!air;
      if (air) {
        setText(this.airText, `AQI ${air.aqi}`);
        this.airDot.style = `background-color: rgb(${describeAir(air.aqi).color.join(",")});`;
      }
      this.show(this.weather);
    } else {
      this.sideBeats.visible = music;
      if (music) this.tint(this.sideBeats);
      this.refreshFocus();
      this.show(this.focus);
    }
  }

  /** The weather, when nothing is running, playing or planned. */
  get idleWeather(): { icon: string; temp: number; air: Air | null } | null {
    const { state, next, settings } = this.controller;
    return state.session || next || !settings.idleWeather ? null : this.forecast.report;
  }

  /** Moves the little equalizer one step. Called twice a second, only while it can be seen. */
  dance(): void {
    if (this.active === this.agent) return this.resting ? this.marks[this.shownAgent].settle() : this.marks[this.shownAgent].flicker();
    const beats = this.active === this.music ? this.beats : this.sideBeats;
    if (this.active === this.hud || !beats.visible) return;
    this.beat++;
    beats.get_children().forEach((bar, i) => {
      const scale_y = 0.25 + 0.75 * BEATS[(i + this.beat * 3) % BEATS.length]! * (0.6 + 0.4 * Math.random());
      // The typings only know "scaleY", but GNOME looks running transitions up by the underscore name.
      bar.ease({ scale_y, duration: 300, mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD } as object);
    });
  }

  /** In the colour of the album. */
  private tint(beats: St.BoxLayout): void {
    const color = this.artwork.art?.color;
    const style = color ? `background-color: rgb(${color.join(",")});` : null;
    for (const bar of beats.get_children() as St.Widget[]) if (bar.style !== style) bar.style = style;
  }

  private refreshDots(): void {
    const kind = this.controller.settings.live ? privacy() : null;
    for (const dot of this.dots) {
      if (dot.visible === !!kind && (!kind || dot.has_style_class_name(kind))) continue;
      dot.visible = !!kind;
      if (!kind) continue;
      dot.style_class = `bi-privacy ${kind}`;
      if (dot.mapped) pop(dot, 0.2);
    }
  }

  private refreshFocus(): void {
    const now = Date.now();
    const { session } = this.controller.state;
    const next = this.controller.next;
    const paused = !!session && session.pausedAt !== null;
    this.ring.set(session ? 1 - progress(session, now) : 0, paused, session?.kind === "break" ? ACCENTS.green : ACCENTS[this.controller.settings.accent]);
    const title = session?.title ?? next?.title ?? "Ready to focus";
    setText(this.title, title);
    if (title !== this.shownTitle && this.shownTitle && this.active === this.focus) cascade([this.title], { y: 10 });
    this.shownTitle = title;
    setText(this.time, session ? formatRemaining(remainingMs(session, now)) : (next?.at ?? `${next?.minutes ?? this.controller.settings.focusMinutes} min`));
    this.time.opacity = paused ? 130 : 255;
  }

  private show(layer: St.BoxLayout): void {
    this.fit(layer);
    if (layer === this.active) return;
    this.focusOf.get(this.active)!.hide();
    this.active = layer;
    this.focusOf.get(layer)!.show(60);
  }

  private fit(layer: St.BoxLayout): void {
    // Measuring lays everything out again, and this is called twice a second: only when there is something new.
    const wanted = [
      layer === this.focus ? "focus" : layer === this.music ? "music" : layer === this.agent ? "agent" : layer === this.weather ? "weather" : "hud",
      this.title.text, this.time.text, this.song.text, this.doing.text, this.sky.text, this.temp.text, this.airText.text, this.air.visible, this.agentTime.text, this.agentTime.visible, this.sideBeats.visible, this.dots[0].visible,
    ].join("\n");
    if (wanted === this.fitted) return;
    this.fitted = wanted;
    const s = this.s;
    let width = HUD_WIDTH * s;
    if (layer !== this.hud) {
      layer.width = -1; // forget the fixed width to learn the natural one
      const [, natural] = layer.get_preferred_width(-1);
      // Even numbers keep the centred text on whole pixels.
      width = 2 * Math.ceil(Math.min(MAX_WIDTH * s, Math.max(MIN_WIDTH * s, natural)) / 2);
    }
    layer.width = width;
  }
}

function createDot(): St.Widget {
  return new St.Widget({ style_class: "bi-privacy", visible: false, y_align: Clutter.ActorAlign.CENTER });
}

function createBeats(): St.BoxLayout {
  const bars = BEATS.map(() => {
    const bar = new St.Widget({ style_class: "bi-beat", y_align: Clutter.ActorAlign.CENTER });
    bar.set_pivot_point(0.5, 0.5);
    bar.scale_y = 0.3;
    return bar;
  });
  return row("bi-beats", bars, { y_align: Clutter.ActorAlign.CENTER });
}
