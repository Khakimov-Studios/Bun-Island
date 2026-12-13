import Clutter from "gi://Clutter";
import St from "gi://St";

import { clipKind, preview, type Clip } from "../../core/clips";
import type { Clipboard } from "../../services/clipboard";
import { pressable } from "../motion";
import { CENTRED, WIDTH, column, iconButton, label, row, setText, stack, type Page } from "../widgets";

const ROW = 32;
const EMPTY_ROWS = 2;
/** Above the tray 2, gap 10, header 28, 4 under it, gap 16, and 8 below the tray. */
const FRAME = 68;

/** What was copied before. A click copies it again. */
export class ClipsPage implements Page {
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly hint = label("bi-meta");
  private readonly clear: St.Button;
  private readonly list = column("bi-clips-list", []);
  private shown: Clip[] | null = null;
  private wasOn = false;
  private rows = EMPTY_ROWS;

  constructor(
    private readonly clipboard: Clipboard,
    private readonly s: number,
    private readonly on: { resize(): void; isOn(): boolean; copied(): void },
  ) {
    this.clear = iconButton("bi-mini", "user-trash-symbolic", "Clear the clipboard history", () => clipboard.clear(), 13);
    this.parts = [row("bi-plan-header bi-clips-header", [label("bi-title", { text: "Clipboard", x_expand: true }), this.hint, this.clear]), this.list];
    this.actor = column("bi-clips", this.parts, { width: WIDTH * s });
  }

  get height(): number {
    return FRAME + this.rows * ROW;
  }

  refresh(): void {
    const { clips } = this.clipboard;
    const on = this.on.isOn();
    if (clips === this.shown && on === this.wasOn) return;
    this.shown = clips;
    this.wasOn = on;
    setText(this.hint, clips.length > 0 ? "Click to copy again" : "");
    this.clear.visible = clips.length > 0;
    this.list.destroy_all_children();
    for (const clip of clips) this.list.add_child(this.build(clip));
    if (clips.length === 0) {
      const text = on ? "Copy some text and it will wait for you here." : "Clipboard history is off. Turn it on in Settings, Extras.";
      this.list.add_child(stack([label("bi-meta", { text, ...CENTRED })], { height: EMPTY_ROWS * ROW * this.s }));
    }
    const rows = clips.length || EMPTY_ROWS;
    if (rows === this.rows) return;
    this.rows = rows;
    this.on.resize();
  }

  private build({ text }: Clip): St.Widget {
    const kind = clipKind(text);
    const sign =
      kind === "color"
        ? new St.Widget({ style: `width: 14px; height: 14px; border-radius: 7px; background-color: ${text.trim()};`, y_align: Clutter.ActorAlign.CENTER })
        : new St.Icon({ style_class: "bi-ai-step-icon", icon_name: kind === "link" ? "insert-link-symbolic" : "edit-paste-symbolic", icon_size: 14, y_align: Clutter.ActorAlign.CENTER });
    const b = new St.Button({
      style_class: "bi-clip",
      height: ROW * this.s,
      can_focus: true,
      x_expand: true,
      accessible_name: `Copy ${preview(text)}`,
      child: row("bi-clip-content", [sign, label("bi-row-title", { text: preview(text), x_expand: true })], { x_expand: true, x_align: Clutter.ActorAlign.FILL }),
    });
    pressable(b, 0.97);
    b.connect("clicked", () => {
      this.clipboard.copy(text);
      this.on.copied();
    });
    return b;
  }
}
