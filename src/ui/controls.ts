import Clutter from "gi://Clutter";
import St from "gi://St";

import { ACCENTS } from "../core/settings";
import { SNAPPY, Spring, pop, pressable } from "./motion";
import { iconButton, label, row, setChecked, setText } from "./widgets";

/** A setting's widget. sync() shows the current value; get and set connect it to the settings. */
export interface Control {
  readonly actor: St.Widget;
  sync(): void;
}

const CENTER = Clutter.ActorAlign.CENTER;

export function toggle(s: number, name: string, get: () => boolean, set: (on: boolean) => void): Control {
  const KNOB = 18 * s;
  const STRETCH = 5 * s;
  const PAD = 2 * s;
  const TRAVEL = 38 * s - 2 * PAD - KNOB;
  const knob = new St.Widget({ style_class: "bi-knob", height: KNOB, width: KNOB, y: PAD });
  const track = new St.Widget({ layout_manager: new Clutter.FixedLayout(), width: 38 * s, height: 22 * s });
  track.add_child(knob);
  const actor = new St.Button({ style_class: "bi-toggle", y_align: CENTER, can_focus: true, accessible_name: name, child: track });

  let on = get();
  let x = 0;
  let stretch = 0;
  const layout = () => {
    // The knob is liquid: it stretches towards the middle while held.
    knob.width = KNOB + stretch;
    knob.x = PAD + x * TRAVEL - x * stretch;
  };
  const slide = new Spring(track, on ? 1 : 0, (v) => { x = v; layout(); }, 0.005);
  const squeeze = new Spring(track, 0, (v) => { stretch = v; layout(); }, 0.2);
  const paint = () => setChecked(actor, on);
  slide.snap(on ? 1 : 0);
  paint();
  actor.connect("notify::pressed", () => squeeze.to(actor.pressed ? STRETCH : 0, SNAPPY));
  actor.connect("clicked", () => set(!get()));
  return {
    actor,
    sync() {
      if (get() === on) return;
      on = get();
      paint();
      slide.to(on ? 1 : 0, SNAPPY);
    },
  };
}

export function stepper(
  s: number,
  name: string,
  range: { min: number; max: number; step: number },
  format: (value: number) => string,
  get: () => number,
  set: (value: number) => void,
): Control {
  const value = label("bi-step-value", { width: 62 * s, text: format(get()) });
  value.clutter_text.x_align = CENTER;
  value.clutter_text.x_expand = true;
  const change = (by: number) => {
    // From an odd value, land on the next round one.
    const next = by > 0 ? Math.floor(get() / range.step) * range.step + by : Math.ceil(get() / range.step) * range.step + by;
    set(Math.min(range.max, Math.max(range.min, next)));
  };
  const less = iconButton("bi-step", "list-remove-symbolic", `Less: ${name}`, () => change(-range.step), 11);
  const more = iconButton("bi-step", "list-add-symbolic", `More: ${name}`, () => change(range.step), 11);
  const actor = row("bi-stepper", [less, value, more], { y_align: CENTER });
  const limits = () => {
    less.opacity = get() <= range.min ? 80 : 255;
    more.opacity = get() >= range.max ? 80 : 255;
  };
  limits();
  return {
    actor,
    sync() {
      limits();
      const text = format(get());
      if (value.text === text) return;
      setText(value, text);
      if (value.mapped) pop(value, 0.85);
    },
  };
}

/** A row of words with a highlight that slides to the chosen one. */
export function segmented<T extends string>(
  s: number,
  options: readonly (readonly [T, string])[],
  segment: number,
  get: () => T,
  set: (value: T) => void,
  height = 22,
): Control {
  const width = segment * s;
  const actor = new St.Widget({ style_class: "bi-segments", y_align: CENTER, layout_manager: new Clutter.FixedLayout(), width: width * options.length, height: height * s });
  const thumb = new St.Widget({ style_class: "bi-segment-thumb", width: width - 4 * s, height: (height - 4) * s, y: 2 * s });
  actor.add_child(thumb);
  const index = () => Math.max(0, options.findIndex(([value]) => value === get()));
  const spring = new Spring(actor, 0, (x) => (thumb.x = Math.round(x) + 2 * s));
  const buttons = options.map(([value, text], i) => {
    const b = new St.Button({ style_class: "bi-segment", label: text, can_focus: true, x: i * width, width, height: height * s });
    b.connect("clicked", () => set(value));
    actor.add_child(b);
    return b;
  });
  const sync = (animate: boolean) => {
    const current = index();
    if (animate) spring.to(current * width, SNAPPY);
    else spring.snap(current * width);
    buttons.forEach((b, i) => setChecked(b, i === current));
  };
  sync(false);
  return { actor, sync: () => sync(actor.mapped) };
}

export function swatches(get: () => keyof typeof ACCENTS, set: (value: keyof typeof ACCENTS) => void): Control {
  const actor = new St.BoxLayout({ style_class: "bi-swatches", y_align: CENTER });
  const names = Object.keys(ACCENTS) as (keyof typeof ACCENTS)[];
  const buttons = names.map((name) => {
    const b = new St.Button({ style_class: "bi-swatch", can_focus: true, accessible_name: name, style: `background-color: rgb(${ACCENTS[name].join(",")});` });
    pressable(b);
    b.connect("clicked", () => set(name));
    actor.add_child(b);
    return b;
  });
  const sync = () => buttons.forEach((b, i) => setChecked(b, names[i] === get()));
  sync();
  return { actor, sync };
}
