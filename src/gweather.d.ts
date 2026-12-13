/** The few parts of GWeather 4 used here; @girs has no typings for it. */
declare module "gi://GWeather?version=4.0" {
  export interface Location {
    get_level(): number;
    get_name(): string;
    get_english_name(): string;
    get_country_name(): string | null;
    get_timezone(): import("gi://GLib").default.TimeZone | null;
    get_coords(): [number, number];
    next_child(after: Location | null): Location | null;
  }
  export interface Info {
    connect(signal: "updated", callback: () => void): number;
    disconnect(id: number): void;
    update(): void;
    abort(): void;
    is_valid(): boolean;
    get_symbolic_icon_name(): string;
    get_value_temp(unit: number): [boolean, number];
    get_value_update(): [boolean, number];
    get_forecast_list(): Info[];
  }
  const GWeather: {
    Location: { get_world(): Location | null };
    LocationLevel: { CITY: number };
    Provider: { MET_NO: number };
    TemperatureUnit: { DEFAULT: number; FAHRENHEIT: number; to_real(unit: number): number };
    Info: new (props: { application_id: string; contact_info: string; enabled_providers: number; location: Location }) => Info;
  };
  export default GWeather;
}
