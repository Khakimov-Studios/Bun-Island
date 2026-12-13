import Clutter from "gi://Clutter";
import St from "gi://St";

import { describeAir, type Air } from "../../core/air";
import { describeSky, formatTemp, tempColor, type Day } from "../../core/weather";
import { Weather, type Report } from "../../services/weather";
import { CENTRED, TRAY_WIDTH, WIDTH, column, label, lines, row, setText, stack, type Page } from "../widgets";

const HOURS = 64;
const ROW = 26;
/** The capsule of 30 for the air, and 6 under it. */
const AIR = 36;
const RANGE = 150;
/** Above the tray 2, the top row 72, the text field 48, 16 under it, and 8 below the tray. */
const FRAME = 146;

export class WeatherPage implements Page {
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly icon = new St.Icon({ icon_size: 28, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER });
  private readonly disc = new St.Bin({ style_class: "bi-sky", child: this.icon, y_align: Clutter.ActorAlign.CENTER });
  private readonly place = label("bi-meta");
  private readonly heading = label("bi-heading");
  private readonly temp = label("bi-weather-temp");
  private readonly hours: St.BoxLayout;
  private readonly airDot = new St.Widget({ style_class: "bi-air-dot", y_align: Clutter.ActorAlign.CENTER });
  private readonly airText = label("bi-title");
  private readonly dust = label("bi-meta");
  private readonly air = row("bi-air", [label("bi-row-title", { text: "Air quality", x_expand: true }), this.dust, this.airDot, this.airText]);
  private readonly days = column("bi-days", []);
  private readonly entry: St.Entry;
  private shown = "";
  /** The last search found nothing. */
  private unknown = false;
  private body = 0;

  constructor(
    private readonly weather: Weather,
    private readonly s: number,
    private readonly on: { resize(): void; isOn(): boolean; choose(city: string): void },
  ) {
    const top = row("bi-focus-top", [this.disc, lines("bi-focus-text", [this.place, this.heading]), this.temp]);
    this.hours = row("bi-hours", [], { height: HOURS * s });
    this.entry = new St.Entry({ style_class: "bi-entry bi-city", hint_text: "Another city…   data from MET Norway and Open-Meteo", can_focus: true });
    this.entry.clutter_text.connect("activate", () => {
      const search = this.entry.text.trim();
      this.unknown = !!search && !Weather.knows(search);
      if (!this.unknown) {
        this.entry.text = "";
        on.choose(search);
      }
      this.refresh();
    });
    this.entry.connect("button-press-event", () => {
      this.input.grab_key_focus();
      return Clutter.EVENT_PROPAGATE;
    });
    this.parts = [top, this.hours, this.air, this.days, this.entry];
    this.actor = column("bi-weather", this.parts, { width: WIDTH * s });
  }

  get height(): number {
    return FRAME + this.body;
  }

  get input(): Clutter.Text {
    return this.entry.clutter_text as unknown as Clutter.Text;
  }

  appear(): void {
    this.unknown = false;
    this.refresh();
  }

  refresh(): void {
    const { report } = this.weather;
    const on = this.on.isOn();
    const { sky, text } = report ? describeSky(report.icon) : { sky: "overcast", text: on ? "Waiting for the forecast…" : "Weather is off" };
    setText(this.place, this.unknown ? "No such city. Try it in English" : (report?.city ?? (on ? (this.weather.city ?? "Type your city below") : "Turn it on in Settings, Extras")));
    setText(this.heading, text);
    setText(this.temp, report ? formatTemp(report.temp) : "");
    const icon = report?.icon ?? "weather-few-clouds-symbolic";
    if (this.icon.icon_name !== icon) this.icon.icon_name = icon;
    const style = `bi-sky ${sky}`;
    if (this.disc.style_class !== style) this.disc.style_class = style;

    this.showAir(report?.air ?? null);
    const key = JSON.stringify([report?.hours, report?.days, !!report?.air]);
    if (key === this.shown) return;
    this.shown = key;
    this.build(report);
  }

  private showAir(air: Air | null): void {
    this.air.visible = !!air;
    if (!air) return;
    const { text, color } = describeAir(air.aqi);
    setText(this.airText, `${air.aqi} · ${text}`);
    setText(this.dust, air.dust === null ? "" : `PM2.5 ${Math.round(air.dust)} µg/m³`);
    this.airDot.style = `background-color: rgb(${color.join(",")});`;
  }

  private build(report: Report | null): void {
    this.hours.destroy_all_children();
    this.days.destroy_all_children();
    const { hours = [], days = [] } = report ?? {};
    this.hours.visible = hours.length > 0;
    for (const { time, temp, icon } of hours) {
      const cell = [label("bi-meta", { text: time, ...CENTRED }), new St.Icon({ icon_name: icon, icon_size: 18, x_align: Clutter.ActorAlign.CENTER }), label("bi-hour-temp", { text: formatTemp(temp), ...CENTRED })];
      this.hours.add_child(column("bi-hour", cell, { width: Math.floor((TRAY_WIDTH - 32) / hours.length) * this.s }));
    }
    const low = Math.min(...days.map(({ min }) => min));
    const high = Math.max(...days.map(({ max }) => max));
    for (const day of days) this.days.add_child(this.day(day, low, high));

    const body = (hours.length > 0 ? HOURS : 0) + days.length * ROW + (report?.air ? AIR : 0);
    if (body === this.body) return;
    this.body = body;
    this.on.resize();
  }

  /** Its lowest and highest, as a part of the range of all the days. */
  private day({ name, icon, min, max }: Day, low: number, high: number): St.Widget {
    const { s } = this;
    const span = Math.max(1, high - low);
    const width = Math.max(6, (RANGE * (max - min)) / span);
    const x = Math.min(RANGE - width, (RANGE * (min - low)) / span);
    const fill = new St.Widget({ width: Math.round(width * s), height: 4 * s, x: Math.round(x * s) });
    const css = (temp: number) => `rgb(${tempColor(this.weather.toCelsius(temp)).join(",")})`;
    fill.style = `border-radius: 2px; background-gradient-direction: horizontal; background-gradient-start: ${css(min)}; background-gradient-end: ${css(max)};`;
    const range = new St.Widget({ style_class: "bi-range", width: RANGE * s, height: 4 * s, y_align: Clutter.ActorAlign.CENTER, layout_manager: new Clutter.FixedLayout() });
    range.add_child(fill);
    const number = (text: string, style: string) => stack([label(style, { text, x_align: Clutter.ActorAlign.END, x_expand: true, y_expand: true })], { width: 34 * s });
    return row(
      "bi-day",
      [
        label("bi-row-title", { text: name, x_expand: true }),
        new St.Icon({ style_class: "bi-day-icon", icon_name: icon, icon_size: 16, y_align: Clutter.ActorAlign.CENTER }),
        number(formatTemp(min), "bi-meta"),
        range,
        number(formatTemp(max), "bi-row-title"),
      ],
      { height: ROW * s },
    );
  }
}
