import GLib from "gi://GLib";
import GWeather, { type Info, type Location } from "gi://GWeather?version=4.0";

import type { Air } from "../core/air";
import { digest, pickCity, type City, type Forecast, type Sample } from "../core/weather";
import { Timer } from "../timer";
import { AirQuality } from "./air";

const REFRESH_MS = 30 * 60_000;
/** The network is often not there yet, right after logging in or waking up. */
const RETRY_MS = 60_000;
/** Older than this, it says nothing about now. */
const STALE_MS = 3 * 3_600_000;

export interface Report extends Forecast {
  city: string;
  temp: number;
  icon: string;
  /** null while it is not known. */
  air: Air | null;
}

interface Place extends City {
  location: Location;
}

/** The weather, from MET Norway through GNOME's own library. Asks for nothing while it is off. */
export class Weather {
  private on = false;
  private search: string | null = null;
  private place: Place | null = null;
  private info: Info | null = null;
  private infoId = 0;
  private samples: (Sample & { at: number })[] = [];
  private now: { temp: number; icon: string } | null = null;
  private at = 0;
  private readonly again = new Timer();

  private readonly air: AirQuality;

  constructor(private readonly changed: () => void) {
    this.air = new AirQuality(changed);
  }

  /** The city that was found; an empty search means the one of the time zone. */
  get city(): string | null {
    return this.place?.names[0] ?? null;
  }

  get report(): Report | null {
    const now = Date.now();
    if (!this.on || !this.now || !this.place || now - this.at > STALE_MS) return null;
    return { city: this.place.names[0]!, ...this.now, air: this.air.air, ...digest(this.samples, now + offset(this.place.location, now)) };
  }

  /** From the user's own unit, which may be Fahrenheit. */
  toCelsius(temp: number): number {
    return fahrenheit() ? ((temp - 32) * 5) / 9 : temp;
  }

  /** Whether there is such a city. */
  static knows(search: string): boolean {
    return !!find(search);
  }

  configure(on: boolean, search: string): void {
    if (on === this.on && search === this.search) return;
    this.on = on;
    this.search = search;
    this.forget();
    if (!on) return;
    this.place = find(search) ?? find("");
    if (!this.place) return;
    const info = new GWeather.Info({
      application_id: "dev.bunisland.Island",
      contact_info: "bun-island",
      enabled_providers: GWeather.Provider.MET_NO,
      location: this.place.location,
    });
    this.info = info;
    this.infoId = info.connect("updated", () => this.read());
    this.ask();
    this.air.watch(this.place.location.get_coords());
  }

  /** The computer woke up, or the network is back. */
  wake(): void {
    this.air.wake();
    if (this.info && Date.now() - this.at > REFRESH_MS) this.again.set(5000, () => this.ask());
  }

  destroy(): void {
    this.on = false;
    this.forget();
  }

  private ask(): void {
    this.again.set(RETRY_MS, () => this.ask()); // unless an answer comes
    this.info?.update();
  }

  private read(): void {
    const { info, place } = this;
    if (!info || !place || !info.is_valid()) return;
    const [known, temp] = info.get_value_temp(GWeather.TemperatureUnit.DEFAULT);
    if (!known) return;
    this.now = { temp, icon: info.get_symbolic_icon_name() };
    this.samples = info.get_forecast_list().flatMap((it) => {
      const [timed, seconds] = it.get_value_update();
      const [ok, degrees] = it.get_value_temp(GWeather.TemperatureUnit.DEFAULT);
      const at = seconds * 1000;
      return timed && ok ? [{ at, local: at + offset(place.location, at), temp: degrees, icon: it.get_symbolic_icon_name() }] : [];
    });
    this.at = Date.now();
    this.again.set(REFRESH_MS, () => this.ask());
    this.changed();
  }

  private forget(): void {
    this.air.watch(null);
    this.again.clear();
    if (this.info) {
      this.info.disconnect(this.infoId);
      this.info.abort();
    }
    this.info = this.place = this.now = null;
    this.samples = [];
    this.at = 0;
  }
}

const fahrenheit = () => GWeather.TemperatureUnit.to_real(GWeather.TemperatureUnit.DEFAULT) === GWeather.TemperatureUnit.FAHRENHEIT;

/** How far the clock there is ahead of UTC at a moment. */
function offset(location: Location, at: number): number {
  const zone = location.get_timezone() ?? GLib.TimeZone.new_local();
  const interval = zone.find_interval(GLib.TimeType.UNIVERSAL, Math.floor(at / 1000));
  return zone.get_offset(Math.max(0, interval)) * 1000;
}

/** Looks in the list of cities that comes with GNOME; nothing is asked on the internet. */
function find(search: string): Place | null {
  const world = GWeather.Location.get_world();
  if (!world) return null;
  const cities: Place[] = [];
  const walk = (location: Location) => {
    if (location.get_level() === GWeather.LocationLevel.CITY) {
      cities.push({
        names: [location.get_english_name(), location.get_name()],
        country: [location.get_country_name() ?? ""],
        zone: location.get_timezone()?.get_identifier() ?? "",
        location,
      });
    }
    for (let child = location.next_child(null); child; child = location.next_child(child)) walk(child);
  };
  walk(world);
  return pickCity(search, cities, GLib.TimeZone.new_local().get_identifier());
}
