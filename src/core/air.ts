import type { Rgb } from "./color";

export interface Air {
  /** The index of the US, from 0 to 500. It looks at the last day, not only at this moment. */
  aqi: number;
  /** Fine dust right now, in µg/m³. */
  dust: number | null;
}

const LEVELS: [number, string, Rgb][] = [
  [50, "Good", [48, 209, 88]],
  [100, "Moderate", [255, 214, 10]],
  [150, "Unhealthy if sensitive", [255, 159, 10]],
  [200, "Unhealthy", [255, 69, 58]],
  [300, "Very unhealthy", [191, 90, 242]],
  [Infinity, "Hazardous", [190, 50, 80]],
];

export function describeAir(aqi: number): { text: string; color: Rgb } {
  const [, text, color] = LEVELS.find(([top]) => aqi <= top)!;
  return { text, color };
}

/** Reads an answer of Open-Meteo; null when there is no index in it. */
export function parseAir(json: string): Air | null {
  try {
    const { us_aqi, pm2_5 } = (JSON.parse(json) as { current?: Record<string, unknown> }).current ?? {};
    if (typeof us_aqi !== "number" || !Number.isFinite(us_aqi) || us_aqi < 0) return null;
    return { aqi: Math.round(us_aqi), dust: typeof pm2_5 === "number" ? pm2_5 : null };
  } catch {
    return null;
  }
}
