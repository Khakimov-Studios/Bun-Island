import Meta from "gi://Meta";
import Shell from "gi://Shell";
import St from "gi://St";

import { addClip, isSecret, type Clip } from "../core/clips";

const { CLIPBOARD } = St.ClipboardType;

/** The last few copied texts. They are only ever in memory: never in a file, and gone after logging out. */
export class Clipboard {
  private readonly selection = Shell.Global.get().display.get_selection();
  private id = 0;

  constructor(private readonly changed: () => void, public clips: Clip[] = []) {}

  configure(on: boolean): void {
    if (on === !!this.id) return;
    if (on) {
      this.id = this.selection.connect("owner-changed", (_s, type) => {
        if (type === Meta.SelectionType.SELECTION_CLIPBOARD) this.read();
      });
      return;
    }
    this.stop();
    this.clear();
  }

  copy(text: string): void {
    St.Clipboard.get_default().set_text(CLIPBOARD, text);
  }

  clear(): void {
    this.clips = [];
    this.changed();
  }

  /** Stops listening, and returns what there was. */
  destroy(): Clip[] {
    this.stop();
    return this.clips;
  }

  private stop(): void {
    if (this.id) this.selection.disconnect(this.id);
    this.id = 0;
  }

  private read(): void {
    const types = this.selection.get_mimetypes(Meta.SelectionType.SELECTION_CLIPBOARD);
    if (isSecret(types) || !types.some((type) => type.startsWith("text/plain") || type === "UTF8_STRING")) return;
    St.Clipboard.get_default().get_text(CLIPBOARD, (_c, text) => {
      if (!this.id || !text) return;
      const clips = addClip(this.clips, text, Date.now());
      if (clips === this.clips) return;
      this.clips = clips;
      this.changed();
    });
  }
}
