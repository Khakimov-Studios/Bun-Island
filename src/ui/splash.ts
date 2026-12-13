import Clutter from "gi://Clutter";
import type Gio from "gi://Gio";
import St from "gi://St";

import { AGENTS, type AgentNews, type AgentName } from "../core/agents";
import type { Rgb } from "../core/color";
import { ACCENTS, type Settings } from "../core/settings";
import type { Headphones } from "../services/bluetooth";
import { AgentMark } from "./agent-mark";
import { Cell } from "./cell";
import { Mark } from "./mark";
import { cascade, entrance } from "./motion";
import { Ring } from "./ring";
import { Turntable } from "./turntable";
import { CENTRED, label, lines, row, setText, stack } from "./widgets";

const PICTURE = 74;
/** The tick, the battery and the medal fit the round ends of the tray: 36 - gap 8 = 28. */
const BADGE = 56;
const LOW = 20;

/** Moments worth a look, such as headphones connecting: the notch grows to show them, then tucks itself away. */
export class Splash {
  static readonly WIDTH = 372;
  /** Below the panel, unscaled. */
  static readonly HEIGHT = 82;

  readonly actor: St.BoxLayout;
  private readonly picture: Turntable;
  private readonly cell: Cell;
  /** The finished session: its ring closes around the minutes. */
  private readonly medal: St.Widget;
  private readonly medalRing: Ring;
  private readonly medalText = label("bi-splash-medal", CENTRED);
  private readonly agents: Record<AgentName, AgentMark>;
  /** Whichever picture is on the left now. */
  private shown: Clutter.Actor;
  private readonly name = label("bi-splash-name");
  private readonly status = label("bi-splash-status");
  private readonly battery: St.Widget;
  private readonly ring: Ring;
  private readonly percent = label("bi-splash-percent", CENTRED);
  private readonly mark: Mark;

  constructor(picture: Gio.File, s: number) {
    this.picture = new Turntable(picture, PICTURE * s);
    this.shown = this.picture.actor;
    this.cell = new Cell(PICTURE * s);
    this.medalRing = new Ring(BADGE * s, 5.5 * s);
    this.medalRing.actor.set({ ...CENTRED, y_align: Clutter.ActorAlign.CENTER });
    this.medal = stack([this.medalRing.actor, this.medalText], { width: PICTURE * s, height: PICTURE * s });
    const agent = (name: AgentName) => new AgentMark(name, PICTURE * s, BADGE / PICTURE);
    this.agents = { claude: agent("claude"), opencode: agent("opencode") };
    const marks = Object.values(this.agents).map((mark) => mark.actor);
    const text = lines("bi-splash-text", [this.status, this.name]);

    this.ring = new Ring(BADGE * s, 5 * s);
    this.battery = stack([this.ring.actor, this.percent]);
    this.mark = new Mark(BADGE * s);

    // Everything is centred on the same line as the badge, in the middle of the tray.
    const children = [this.picture.actor, this.cell.actor, this.medal, ...marks, text, this.battery, this.mark.actor];
    for (const child of children) child.y_align = Clutter.ActorAlign.END;
    this.actor = row("bi-splash", children, { width: Splash.WIDTH * s, opacity: 0, visible: false });
    const centred = ((PICTURE - BADGE) / 2) * s;
    this.picture.actor.translation_y = centred - 1 * s;
    this.cell.actor.translation_y = this.medal.translation_y = centred;
    // Clear of the round end on the left; the medal instead fits right into it.
    this.picture.actor.translation_x = this.cell.actor.translation_x = 9 * s;
    this.medal.translation_x = -3 * s;
    for (const mark of marks) mark.set({ translation_x: -3 * s, translation_y: centred, visible: false });
    this.cell.actor.hide();
    this.medal.hide();
    text.height = BADGE * s;
    for (const line of [this.status, this.name]) line.y_expand = true;
    this.status.y_align = Clutter.ActorAlign.END;
    this.name.y_align = Clutter.ActorAlign.START;
  }

  /** `fresh` is false when the notch is already grown, for headphones that went and came back. */
  arrive(headphones: Headphones, accent: Settings["accent"], fresh: boolean): void {
    this.say("Connected", headphones.name, fresh);
    fresh = this.bring(this.picture.actor, fresh);
    this.picture.light(fresh);
    this.picture.turnIn(fresh ? 60 : 0);
    if (headphones.battery !== null) {
      this.showBattery(headphones, accent, fresh ? 340 : 0);
      return;
    }
    this.stamp("tick", fresh);
  }

  /** They turn away and fade while a cross is drawn. */
  leave(name: string, fresh: boolean): void {
    this.say("Disconnected", name, fresh);
    fresh = this.bring(this.picture.actor, fresh);
    if (fresh) this.picture.light(true);
    this.picture.turnAway(fresh ? 620 : 0);
    this.picture.dim(fresh ? 900 : 200);
    this.stamp("cross", fresh);
  }

  showBattery({ battery }: Headphones, accent: Settings["accent"], delay = 0): void {
    if (battery !== null) this.gauge(battery, battery <= LOW ? [255, 69, 58] : accent === "white" ? ACCENTS.green : ACCENTS[accent], delay);
  }

  private gauge(percent: number, color: Rgb, delay: number): void {
    this.mark.actor.hide();
    this.battery.show();
    this.percent.text = String(percent);
    this.ring.set(percent / 100, false, color);
    entrance(this.battery, delay);
    this.ring.sweep();
  }

  charge(status: string, percent: number, low: boolean, fresh: boolean): void {
    this.say(status, low ? `${percent}% left` : "Charging", fresh);
    fresh = this.bring(this.cell.actor, fresh);
    this.cell.fill(percent, low);
    if (low) this.stamp("alert", fresh);
    else this.gauge(percent, ACCENTS.green, fresh ? 340 : 0);
  }

  complete(title: string, minutes: number, accent: Settings["accent"], fresh: boolean): void {
    this.say("Focus complete", title, fresh);
    fresh = this.bring(this.medal, fresh);
    this.medalText.text = String(minutes);
    this.medalRing.set(1, false, ACCENTS[accent]);
    this.medalRing.sweep();
    this.stamp("tick", fresh);
  }

  /** A coding agent has finished or failed, or cannot go on without an answer. */
  agent(news: AgentNews, fresh: boolean): void {
    this.say(agentStatus(news), news.project, fresh);
    const mark = this.agents[news.agent];
    fresh = this.bring(mark.actor, fresh);
    mark.bloom();
    this.stamp(({ done: "tick", failed: "alert", asks: "question" } as const)[news.kind], fresh);
  }

  /** Puts a picture on the left. Says whether it is new there, and so whether to start from nothing. */
  private bring(picture: Clutter.Actor, fresh: boolean): boolean {
    const changed = picture !== this.shown;
    this.shown.hide();
    this.shown = picture;
    picture.show();
    if (!fresh && !changed) return false;
    entrance(picture, 60);
    return true;
  }

  private stamp(kind: Parameters<Mark["write"]>[0], fresh: boolean): void {
    this.battery.hide();
    this.mark.actor.show();
    this.mark.write(kind, fresh ? 540 : 220);
    entrance(this.mark.actor, fresh ? 340 : 0);
  }

  private say(status: string, name: string, fresh: boolean): void {
    setText(this.status, status);
    setText(this.name, name);
    cascade(fresh ? [this.status, this.name] : [this.status], { x: 18 }, fresh ? 180 : 0);
    if (!fresh) this.name.set({ opacity: 255, translation_x: 0 });
  }
}

export const agentStatus = ({ agent, kind }: AgentNews) => `${AGENTS[agent]} ${{ done: "finished", failed: "hit an error", asks: "needs you" }[kind]}`;
