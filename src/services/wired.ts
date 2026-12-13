import GLib from "gi://GLib";
import Gvc from "gi://Gvc";
import { getMixerControl } from "resource:///org/gnome/shell/ui/status/volume.js";

import type { HeadphoneEvents } from "./bluetooth";

/** After login every output is reported as new; wait until that is over. */
const STARTUP_MS = 4000;
/** Outputs vanish and return for an instant when the sound card changes mode. */
const BLINK_MS = 350;

/** Announces headphones being plugged into or pulled out of a sound card. Bluetooth has its own service. */
export class WiredHeadphones {
  private readonly control = getMixerControl();
  private readonly signals: number[];
  private readonly leaving = new Map<string, number>();
  private quietUntil: number;

  constructor(
    private readonly on: HeadphoneEvents,
    /** Whether a sound card of this name is a Bluetooth device. */
    private readonly isBluetooth: (card: string) => boolean,
  ) {
    const ready = () => this.control.get_state() === Gvc.MixerControlState.READY;
    this.quietUntil = ready() ? 0 : Infinity;
    this.signals = [
      this.control.connect("state-changed", () => {
        if (ready()) this.quietUntil = Math.min(this.quietUntil, Date.now() + STARTUP_MS);
      }),
      this.control.connect("output-added", (_c, id) => this.added(id)),
      this.control.connect("output-removed", (_c, id) => this.removed(id)),
    ];
  }

  destroy(): void {
    for (const id of this.signals) this.control.disconnect(id);
    for (const id of this.leaving.values()) GLib.source_remove(id);
    this.leaving.clear();
  }

  private added(id: number): void {
    const name = this.headphones(id);
    if (!name || Date.now() < this.quietUntil) return;
    const blink = this.leaving.get(name);
    if (blink) {
      GLib.source_remove(blink);
      this.leaving.delete(name);
      return;
    }
    this.on.connected({ name, battery: null });
  }

  private removed(id: number): void {
    const name = this.headphones(id);
    if (!name || Date.now() < this.quietUntil || this.leaving.has(name)) return;
    this.leaving.set(
      name,
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, BLINK_MS, () => {
        this.leaving.delete(name);
        this.on.disconnected(name);
        return GLib.SOURCE_REMOVE;
      }),
    );
  }

  private headphones(id: number): string | null {
    const output = this.control.lookup_output_id(id);
    if (!output) return null;
    const looks = `${output.get_icon_name() ?? ""} ${output.get_port() ?? ""}`;
    // The origin is the card's name. (output.card itself is a bare pointer, which JavaScript cannot read.)
    if (/bluetooth|bluez/i.test(looks) || this.isBluetooth(output.get_origin() ?? "")) return null;
    return /head(phone|set)/i.test(looks) ? output.get_description() || "Headphones" : null;
  }
}
