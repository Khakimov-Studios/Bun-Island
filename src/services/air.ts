import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Soup from "gi://Soup?version=3.0";

import { parseAir, type Air } from "../core/air";
import { Timer } from "../timer";

const REFRESH_MS = 60 * 60_000;
const RETRY_MS = 2 * 60_000;
const STALE_MS = 4 * 3_600_000;

/** How clean the air is, from the European model CAMS through Open-Meteo. No account or key is needed. */
export class AirQuality {
  private readonly session = new Soup.Session({ user_agent: "bun-island", timeout: 20 });
  private readonly again = new Timer();
  private asking: Gio.Cancellable | null = null;
  private place: [number, number] | null = null;
  private last: Air | null = null;
  private at = 0;

  constructor(private readonly changed: () => void) {}

  get air(): Air | null {
    return Date.now() - this.at < STALE_MS ? this.last : null;
  }

  /** Follows another place, or none. */
  watch(place: [number, number] | null): void {
    this.again.clear();
    this.asking?.cancel();
    this.asking = this.last = null;
    this.at = 0;
    this.place = place;
    if (place) this.ask();
  }

  wake(): void {
    if (this.place && Date.now() - this.at > REFRESH_MS) this.again.set(5000, () => this.ask());
  }

  private ask(): void {
    if (!this.place) return;
    this.again.set(RETRY_MS, () => this.ask()); // unless an answer comes
    const [latitude, longitude] = this.place.map((degrees) => degrees.toFixed(2));
    const message = Soup.Message.new("GET", `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${latitude}&longitude=${longitude}&current=us_aqi,pm2_5`);
    this.asking?.cancel();
    const asking = (this.asking = new Gio.Cancellable());
    this.session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, asking, (_s, result) => {
      let air: Air | null = null;
      try {
        const bytes = this.session.send_and_read_finish(result);
        if (message.status_code === 200) air = parseAir(new TextDecoder().decode(bytes.toArray()));
      } catch {
        // offline, or no longer wanted
      }
      if (asking.is_cancelled() || !air) return;
      this.last = air;
      this.at = Date.now();
      this.again.set(REFRESH_MS, () => this.ask());
      this.changed();
    });
  }
}
