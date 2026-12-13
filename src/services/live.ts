import type GObject from "gi://GObject";
import Shell from "gi://Shell";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as Keyboard from "resource:///org/gnome/shell/ui/status/keyboard.js";
import { getMixerControl } from "resource:///org/gnome/shell/ui/status/volume.js";

export type LiveEvent =
  | { kind: "caps"; on: boolean }
  | { kind: "layout"; name: string; short: string }
  /** name is null when the connection was lost. */
  | { kind: "network"; name: string | null; wireless: boolean };

/** What is watching or listening right now. */
type Privacy = "recording" | "camera" | "microphone";

/** Calls without a network before saying so: switching between two takes a moment. */
const PATIENCE = 4;
/** Volume meters, which listen only to draw a bar. The same list as GNOME's. */
const METERS = ["org.gnome.VolumeControl", "org.PulseAudio.pavucontrol"];

interface InputSources {
  currentSource: { id: string; displayName: string; shortName: string } | null;
  connect(signal: string, callback: () => void): number;
  disconnect(id: number): void;
}

interface Menu {
  _network?: { _client?: { primary_connection: { id: string; type: string } | null } | null };
  _camera?: { _indicator?: { visible: boolean } };
  _remoteAccess?: { _indicator?: { visible: boolean } };
}

/** Caps Lock, keyboard layout and network: small news GNOME hardly tells. */
export class Live {
  private readonly keymap = Shell.Global.get().stage.context.get_backend().get_default_seat().get_keymap();
  private readonly keymapId: number;
  private readonly inputs = (Keyboard as unknown as { getInputSourceManager(): InputSources }).getInputSourceManager();
  private readonly inputsId: number;
  private caps = this.keymap.get_caps_lock_state();
  private layout = this.inputs.currentSource?.id ?? "";
  /** undefined until GNOME has found out. */
  private network: string | null | undefined;
  private wireless = false;
  private missing = 0;

  constructor(private readonly tell: (event: LiveEvent) => void) {
    this.keymapId = this.keymap.connect("state-changed", () => {
      const on = this.keymap.get_caps_lock_state();
      if (on === this.caps) return;
      this.caps = on;
      tell({ kind: "caps", on });
    });
    this.inputsId = this.inputs.connect("current-source-changed", () => {
      const source = this.inputs.currentSource;
      if (!source || source.id === this.layout) return;
      const first = !this.layout;
      this.layout = source.id;
      if (!first) tell({ kind: "layout", name: source.displayName, short: source.shortName });
    });
  }

  /** Called twice a second. */
  tick(): void {
    const client = menu()._network?._client;
    if (!client) return;
    const connection = client.primary_connection;
    if (connection) {
      this.missing = 0;
      if (connection.id === this.network) return;
      const first = this.network === undefined;
      this.network = connection.id;
      this.wireless = connection.type === "802-11-wireless";
      if (!first) this.tell({ kind: "network", name: connection.id, wireless: this.wireless });
    } else if (this.network === undefined) {
      this.network = null;
    } else if (this.network !== null && ++this.missing >= PATIENCE) {
      this.network = null;
      this.tell({ kind: "network", name: null, wireless: this.wireless });
    }
  }

  destroy(): void {
    (this.keymap as GObject.Object).disconnect(this.keymapId);
    this.inputs.disconnect(this.inputsId);
  }
}

const menu = (): Menu => (Main.panel.statusArea.quickSettings ?? {}) as unknown as Menu;

/** The most serious one, as a phone shows a single dot. */
export function privacy(): Privacy | null {
  const shot = Main.screenshotUI as unknown as { screencast_in_progress?: boolean };
  const { _camera, _remoteAccess } = menu();
  if (shot.screencast_in_progress || _remoteAccess?._indicator?.visible) return "recording";
  if (_camera?._indicator?.visible) return "camera";
  if (getMixerControl().get_source_outputs().some((o) => !METERS.includes(o.get_application_id()))) return "microphone";
  return null;
}
