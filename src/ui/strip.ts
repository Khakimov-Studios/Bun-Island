import Clutter from "gi://Clutter";
import type Gio from "gi://Gio";
import St from "gi://St";

import type { Battery } from "../services/battery";
import type { Activity } from "./compact";
import { SNAPPY, Spring } from "./motion";
import { WIDTH, iconButton, label, row, setChecked, setText } from "./widgets";

const TAB_PITCH = 32;

export type PageName = "focus" | "music" | "plan" | "weather" | "quick" | "clips" | "system" | "ai" | "limits" | "settings";
const TABS: [PageName, string, string][] = [
  ["focus", "alarm-symbolic", "Focus"],
  ["music", "audio-x-generic-symbolic", "Music"],
  ["plan", "x-office-calendar-symbolic", "Today"],
  ["weather", "weather-few-clouds-symbolic", "Weather"],
  ["quick", "preferences-system-symbolic", "Controls"],
  ["clips", "edit-paste-symbolic", "Clipboard"],
  ["system", "power-profile-performance-symbolic", "System"],
  ["ai", "", "AI"],
  ["limits", "", "Limits"],
  ["settings", "emblem-system-symbolic", "Settings"],
];

const indexOf = (page: PageName) => TABS.findIndex(([name]) => name === page);

/** 1 when `to` lies to the right of `from`, -1 when to the left. */
export const direction = (from: PageName, to: PageName) => Math.sign(indexOf(to) - indexOf(from));

/** The top of the open notch, level with the panel: tabs on the left, battery or news on the right. */
export class Strip {
  readonly actor: St.BoxLayout;
  private readonly tabs: St.Button[];
  /** The highlight that slides behind the tabs. */
  private readonly thumb = new St.Widget({ style_class: "bi-thumb" });
  private readonly thumbSpring: Spring;
  private readonly icon = new St.Icon({ icon_size: 14, y_align: Clutter.ActorAlign.CENTER });
  private readonly text = label("bi-meta");

  /** `icons` stand in for the tabs that have no icon of their own. */
  constructor(private readonly s: number, icons: Partial<Record<PageName, Gio.Icon>>, goTo: (page: PageName) => void) {
    const holder = new St.Widget({ layout_manager: new Clutter.FixedLayout(), y_align: Clutter.ActorAlign.CENTER });
    holder.add_child(this.thumb);
    this.tabs = TABS.map(([name, icon, title], i) => {
      const tab = iconButton("bi-tab", icon, title, () => goTo(name));
      const own = icons[name];
      if (own) (tab.child as St.Icon).gicon = own;
      tab.x = i * TAB_PITCH * s;
      holder.add_child(tab);
      return tab;
    });
    this.thumbSpring = new Spring(this.thumb, 0, (x) => (this.thumb.x = Math.round(x)));
    this.actor = row("bi-strip", [holder, new St.Widget({ x_expand: true }), this.icon, this.text], { width: WIDTH * s });
  }

  select(page: PageName, animate: boolean): void {
    const index = indexOf(page);
    this.tabs.forEach((tab, i) => setChecked(tab, i === index));
    const x = index * TAB_PITCH * this.s;
    if (animate) this.thumbSpring.to(x, SNAPPY);
    else this.thumbSpring.snap(x);
  }

  /** The battery, unless something is being announced. */
  refresh(activity: Activity | null, battery: Battery): void {
    const { percent, charging } = battery;
    if (activity) {
      if (typeof activity.icon === "string") this.icon.icon_name = activity.icon;
      else this.icon.gicon = activity.icon;
      setText(this.text, activity.value);
    } else if (percent !== null) {
      const step = Math.round(percent / 10) * 10;
      const suffix = charging ? (step === 100 ? "-charged" : "-charging") : "";
      this.icon.icon_name = `battery-level-${step}${suffix}-symbolic`;
      setText(this.text, `${percent}%`);
    }
    this.icon.visible = this.text.visible = !!activity || percent !== null;
  }
}
