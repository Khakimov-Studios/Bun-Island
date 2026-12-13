import Gio from "gi://Gio";
import GLib from "gi://GLib";

const BLUEZ = "org.bluez";
const DEVICE = "org.bluez.Device1";
const PROPERTIES = "org.freedesktop.DBus.Properties";
/** A connection counts once it has lasted this long. */
const SETTLE_MS = 450;
/** The battery level arrives later than the connection; look for it this often, this many times. */
const BATTERY_MS = 500;
const BATTERY_TRIES = 5;

export interface Headphones {
  name: string;
  /** Percent, or null when unknown, as always with a cable. */
  battery: number | null;
}

export interface HeadphoneEvents {
  connected(headphones: Headphones): void;
  disconnected(name: string): void;
  /** The battery level of headphones that connected without one. */
  battery(headphones: Headphones): void;
}

/** Announces Bluetooth headphones as they come and go. Ones that are already connected are not news. */
export class BluetoothHeadphones {
  /** What every paired device calls itself, so that others can tell its sound output apart. */
  readonly names = new Set<string>();
  private readonly cancellable = new Gio.Cancellable();
  private readonly signalId: number;
  private readonly timers = new Map<string, number>();
  /** Announced, by object path, so that leaving is only mentioned for what was headphones. */
  private readonly present = new Map<string, string>();

  constructor(private readonly on: HeadphoneEvents) {
    this.signalId = Gio.DBus.system.signal_subscribe(
      BLUEZ, PROPERTIES, "PropertiesChanged", null, DEVICE, Gio.DBusSignalFlags.NONE,
      (_c, _s, path, _i, _n, params) => {
        const [, changed] = params.recursiveUnpack() as [string, Record<string, unknown>];
        if (typeof changed.Connected === "boolean") this.changed(path, changed.Connected);
      },
    );
    this.read((devices) => {
      for (const [path, device] of devices) if (device.connected) this.present.set(path, device.name);
    });
  }

  destroy(): void {
    this.cancellable.cancel();
    Gio.DBus.system.signal_unsubscribe(this.signalId);
    for (const id of this.timers.values()) GLib.source_remove(id);
    this.timers.clear();
  }

  private changed(path: string, connected: boolean): void {
    const pending = this.timers.get(path);
    if (pending) GLib.source_remove(pending);
    this.timers.delete(path);
    if (!connected) {
      const name = this.present.get(path);
      this.present.delete(path);
      if (name !== undefined) this.on.disconnected(name);
      return;
    }
    if (this.present.has(path)) return;
    this.read(() => {}); // a device paired just now needs its name known before its sound output appears
    this.timers.set(
      path,
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, () => {
        this.timers.delete(path);
        this.read((devices) => {
          const device = devices.get(path);
          if (!device?.connected || this.present.has(path)) return; // gone again already
          this.present.set(path, device.name);
          this.on.connected({ name: device.name, battery: device.battery });
          if (device.battery === null) this.awaitBattery(path, BATTERY_TRIES);
        });
        return GLib.SOURCE_REMOVE;
      }),
    );
  }

  private awaitBattery(path: string, tries: number): void {
    if (tries === 0 || this.timers.has(path)) return;
    this.timers.set(
      path,
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, BATTERY_MS, () => {
        this.timers.delete(path);
        this.read((devices) => {
          const device = devices.get(path);
          if (!device?.connected) return;
          if (device.battery === null) this.awaitBattery(path, tries - 1);
          else this.on.battery({ name: device.name, battery: device.battery });
        });
        return GLib.SOURCE_REMOVE;
      }),
    );
  }

  /** All known headphones, whether connected or not. */
  private read(done: (devices: Map<string, Headphones & { connected: boolean }>) => void): void {
    Gio.DBus.system.call(
      BLUEZ, "/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects", null, null,
      Gio.DBusCallFlags.NO_AUTO_START, 3000, this.cancellable,
      (bus, result) => {
        try {
          const [objects] = bus!.call_finish(result).recursiveUnpack() as [Record<string, Record<string, Record<string, unknown>>>];
          const devices = new Map<string, Headphones & { connected: boolean }>();
          for (const [path, interfaces] of Object.entries(objects)) {
            const device = interfaces[DEVICE];
            for (const name of [device?.Alias, device?.Name]) if (name) this.names.add(String(name));
            if (!device || !/^audio-head(phones|set)/.test(String(device.Icon ?? ""))) continue;
            const battery = interfaces["org.bluez.Battery1"]?.Percentage;
            devices.set(path, {
              name: String(device.Alias ?? device.Name ?? "Headphones"),
              battery: typeof battery === "number" ? battery : null,
              connected: device.Connected === true,
            });
          }
          done(devices);
        } catch {
          // No Bluetooth on this machine, or it is switched off: nothing to announce.
        }
      },
    );
  }
}
