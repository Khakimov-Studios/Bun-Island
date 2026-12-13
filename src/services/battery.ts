import Gio from "gi://Gio";

const CHARGING = 1;
const DISCHARGING = 2;
const LOW_LEVELS = [20, 10, 5];

export interface BatteryEvent {
  kind: "charging" | "unplugged" | "low";
  percent: number;
  /** Until full, while charging; null when not known yet. */
  msToFull: number | null;
}

/** The combined laptop battery, from UPower. */
export class Battery {
  private proxy: Gio.DBusProxy | null = null;
  private readonly cancellable = new Gio.Cancellable();
  private signalId = 0;
  private lastState = 0;
  private lastPercent = 100;

  constructor(private readonly changed: () => void, private readonly event: (e: BatteryEvent) => void) {
    Gio.DBusProxy.new(
      Gio.DBus.system, Gio.DBusProxyFlags.NONE, null,
      "org.freedesktop.UPower", "/org/freedesktop/UPower/devices/DisplayDevice", "org.freedesktop.UPower.Device",
      this.cancellable,
      (_source, result) => {
        try {
          this.proxy = Gio.DBusProxy.new_finish(result);
        } catch (e) {
          if (!this.cancellable.is_cancelled()) console.warn("bun-island: battery:", e);
          return;
        }
        this.lastState = this.read("State");
        this.lastPercent = this.read("Percentage");
        this.signalId = this.proxy.connect("g-properties-changed", () => this.update());
        this.changed();
      },
    );
  }

  destroy(): void {
    this.cancellable.cancel();
    if (this.signalId) this.proxy?.disconnect(this.signalId);
    this.proxy = null;
  }

  /** null on machines without a battery. */
  get percent(): number | null {
    return this.proxy?.get_cached_property("IsPresent")?.unpack() ? Math.round(this.read("Percentage")) : null;
  }

  get charging(): boolean {
    return this.read("State") === CHARGING;
  }

  private read(name: string): number {
    return Number(this.proxy?.get_cached_property(name)?.unpack() ?? 0);
  }

  private update(): void {
    const percent = this.percent;
    if (percent === null) return;
    const state = this.read("State");
    if (state !== this.lastState) {
      if (state === CHARGING) this.event({ kind: "charging", percent, msToFull: this.read("TimeToFull") * 1000 || null });
      else if (state === DISCHARGING) this.event({ kind: "unplugged", percent, msToFull: null });
    } else if (state === DISCHARGING && LOW_LEVELS.some((l) => this.lastPercent > l && percent <= l)) {
      this.event({ kind: "low", percent, msToFull: null });
    }
    this.lastState = state;
    this.lastPercent = percent;
    this.changed();
  }
}
