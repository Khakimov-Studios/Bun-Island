import Clutter from "gi://Clutter";
import Pango from "gi://Pango";
import St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

import type { Rgb } from "../core/color";
import { GENTLE, Spring, pressable } from "./motion";

export const WIDTH = 516;

/*
 * Corners, as on Apple's devices: a shape inside another has the outer radius minus the gap between them, so
 * both curves share a centre and run parallel. One set of numbers holds for every page:
 *
 *   notch 44  - gap  8 = tray 36      the grey surface everything lies on
 *   tray  36  - gap  8 = 28           ring, badge and the buttons beside it, circles of 56
 *             - gap 12 = 24           album cover
 *             - gap 16 = 20           round buttons, text field, category picker: 40 high
 *             - gap 20 = 16           player's name: 32 high
 *   closed 16 - gap  6 = 10           ring and cover, circles of 20
 */
export const OPEN_RADIUS = 44;
/** Between the notch and the tray. */
export const GAP = 8;
/** Between the panel and the tray. */
export const TOP = 2;
export const TRAY_RADIUS = OPEN_RADIUS - GAP;
export const TRAY_WIDTH = WIDTH - 2 * GAP;
export const CLOSED_RADIUS = 16;
export const CLOSED_GAP = 6;

export const scaleFactor = () =>
  St.ThemeContext.get_for_stage(Main.layoutManager.uiGroup.get_stage() as Clutter.Stage).scale_factor;

export interface Page {
  readonly actor: St.Widget;
  /** Height below the panel, unscaled. */
  readonly height: number;
  refresh(): void;
  /** Pieces that rise into place one after another when the page appears. */
  readonly parts: Clutter.Actor[];
  /** The text field, if it has one. */
  readonly input?: Clutter.Text;
  /** Called twice a second while it can be seen. */
  tick?(): void;
  /** Called each time the page comes into view. */
  appear?(): void;
}

export function label(styleClass: string, props: Partial<St.Label.ConstructorProps> = {}): St.Label {
  const l = new St.Label({ style_class: styleClass, y_align: Clutter.ActorAlign.CENTER, ...props });
  l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
  return l;
}

/** Goes up whenever some text in the notch changes, so that an idle notch need not be painted again. */
export const texts = { changes: 0 };

export function setText(l: St.Label, text: string): void {
  if (l.text === text) return;
  l.text = text;
  texts.changes++;
}

/** Children side by side. */
export function row(styleClass: string, children: Clutter.Actor[], props: Partial<St.BoxLayout.ConstructorProps> = {}): St.BoxLayout {
  const box = new St.BoxLayout({ style_class: styleClass, ...props });
  for (const child of children) box.add_child(child);
  return box;
}

/** Children below each other. */
export function column(styleClass: string, children: Clutter.Actor[], props: Partial<St.BoxLayout.ConstructorProps> = {}): St.BoxLayout {
  return row(styleClass, children, { orientation: Clutter.Orientation.VERTICAL, ...props });
}

/** Lines of text, in the middle of the height there is. */
export function lines(styleClass: string, children: Clutter.Actor[]): St.BoxLayout {
  return column(styleClass, children, { x_expand: true, y_align: Clutter.ActorAlign.CENTER });
}

/** Children on top of each other. */
export function stack(children: Clutter.Actor[], props: Partial<St.Widget.ConstructorProps> = {}): St.Widget {
  const box = new St.Widget({ layout_manager: new Clutter.BinLayout(), ...props });
  for (const child of children) box.add_child(child);
  return box;
}

/** Makes a label sit in the very middle of a stack. */
export const CENTRED = { x_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true };

export function setChecked(widget: St.Widget, on: boolean): void {
  if (on) widget.add_style_pseudo_class("checked");
  else widget.remove_style_pseudo_class("checked");
}

export function iconButton(styleClass: string, icon: string, name: string, onClick: () => void, size = 14): St.Button {
  const b = new St.Button({
    style_class: styleClass,
    y_align: Clutter.ActorAlign.CENTER,
    can_focus: true,
    accessible_name: name,
    child: new St.Icon({ icon_name: icon, icon_size: size }),
  });
  b.connect("clicked", onClick);
  pressable(b);
  return b;
}

/** A thin horizontal progress bar. */
export class Bar {
  readonly actor: St.Widget;
  private readonly fill = new St.Widget({ style_class: "bi-bar-fill" });
  private readonly spring: Spring;
  private color = "";

  constructor(private readonly width: number, styleClass = "bi-bar", private readonly feel = GENTLE) {
    this.actor = new St.Widget({
      style_class: styleClass,
      width,
      y_align: Clutter.ActorAlign.CENTER,
      layout_manager: new Clutter.FixedLayout(),
    });
    this.actor.add_child(this.fill);
    this.spring = new Spring(this.actor, 0, (w) => {
      // Never shorter than it is thick, so even the first sliver has round ends.
      this.fill.width = Math.max(this.actor.height, Math.round(w));
      this.fill.visible = w > 0.2;
    });
  }

  set(fraction: number, tone: "" | "green" | "red" = ""): void {
    const target = this.width * Math.min(1, Math.max(0, fraction));
    if (this.actor.mapped) this.spring.to(target, this.feel);
    else this.spring.snap(target);
    const wanted = `bi-bar-fill ${tone}`.trim();
    if (this.fill.style_class !== wanted) this.fill.style_class = wanted;
  }

  tint(color: Rgb | null): void {
    const style = color ? `background-color: rgb(${color.join(",")});` : "";
    if (style === this.color) return;
    this.color = style;
    this.fill.style = style || null;
  }
}
