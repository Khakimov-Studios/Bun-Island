import type { Rgb } from "./color";

export type Sky = "clear" | "night" | "cloudy" | "overcast" | "rain" | "snow" | "storm" | "fog" | "windy" | "alert";

/** `local` is the clock of the city, written as if it were UTC, so every reader sees the hours of that place. */
export interface Sample {
  local: number;
  temp: number;
  icon: string;
}

export interface Day {
  name: string;
  icon: string;
  min: number;
  max: number;
}

export interface Forecast {
  hours: { time: string; temp: number; icon: string }[];
  days: Day[];
}

const DAY_MS = 86_400_000;
const NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const SKIES: [string, Sky, string][] = [
  ["storm", "storm", "Thunderstorm"],
  ["tornado", "alert", "Tornado"],
  ["severe", "alert", "Severe weather"],
  ["snow", "snow", "Snow"],
  ["showers-scattered", "rain", "Light rain"],
  ["showers", "rain", "Rain"],
  ["fog", "fog", "Fog"],
  ["windy", "windy", "Windy"],
  ["overcast", "overcast", "Overcast"],
  ["few-clouds", "cloudy", "Partly cloudy"],
  ["clear", "clear", "Clear"],
];

/** What an icon of the weather service stands for, in words and as a kind. */
export function describeSky(icon: string): { sky: Sky; text: string } {
  const found = SKIES.find(([part]) => icon.includes(part));
  if (!found) return { sky: "overcast", text: "Weather" };
  const [, sky, text] = found;
  return { sky: sky === "clear" && icon.includes("night") ? "night" : sky, text };
}

/** The next hours, and the days after that with their lowest and highest temperature. */
export function digest(samples: Sample[], localNow: number, hours = 6, days = 4): Forecast {
  const ahead = samples.filter(({ local }) => local > localNow).sort((a, b) => a.local - b.local);
  const byDay = new Map<number, Sample[]>();
  for (const sample of ahead) {
    const day = Math.floor(sample.local / DAY_MS);
    byDay.set(day, [...(byDay.get(day) ?? []), sample]);
  }
  const today = Math.floor(localNow / DAY_MS);
  const fromNoon = ({ local }: Sample) => Math.abs((local % DAY_MS) - DAY_MS / 2);
  return {
    hours: ahead.slice(0, hours).map(({ local, temp, icon }) => ({ time: new Date(local).toISOString().slice(11, 16), temp, icon })),
    days: [...byDay]
      .filter(([day]) => day > today)
      .slice(0, days)
      .map(([day, list]) => {
        const temps = list.map(({ temp }) => temp);
        const noon = list.reduce((best, sample) => (fromNoon(sample) < fromNoon(best) ? sample : best));
        const name = day === today + 1 ? "Tomorrow" : NAMES[new Date(day * DAY_MS).getUTCDay()]!;
        return { name, icon: noon.icon.replace("-night", ""), min: Math.min(...temps), max: Math.max(...temps) };
      }),
  };
}

/** Without a minus before a zero. */
export const formatTemp = (temp: number) => `${Math.round(temp) || 0}°`;

const SCALE: [number, Rgb][] = [
  [-15, [124, 140, 255]],
  [0, [90, 200, 250]],
  [12, [80, 215, 170]],
  [22, [255, 205, 70]],
  [35, [255, 110, 60]],
];

/** From violet frost to red heat; takes degrees Celsius. */
export function tempColor(celsius: number): Rgb {
  const above = SCALE.findIndex(([at]) => at >= celsius);
  if (above === 0) return SCALE[0]![1];
  if (above < 0) return SCALE.at(-1)![1];
  const [[from, a], [to, b]] = [SCALE[above - 1]!, SCALE[above]!];
  const part = (celsius - from) / (to - from);
  return a.map((v, i) => Math.round(v + (b[i]! - v) * part)) as Rgb;
}

export interface City {
  /** In English, and in the language of the desktop. */
  names: string[];
  country: string[];
  zone: string;
}

const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[ʻʼ‘’'`]/g, "").toLowerCase().trim();

/**
 * Finds a city by the start of its name, "Paris" or "Paris, France". Of several, the best known is the one its time
 * zone is named after, then one in the user's own zone. An empty search gives the city of that zone.
 */
export function pickCity<T extends City>(search: string, cities: T[], zone: string): T | null {
  const [name = "", country = ""] = search.split(",").map(fold);
  const capital = (city: T) => city.names.some((n) => fold(n) === fold((city.zone.split("/").at(-1) ?? "").replaceAll("_", " ")));
  const score = (city: T): number => {
    const own = city.zone === zone ? 1 : 0;
    if (!name) return own ? 1 + (capital(city) ? 2 : 0) : 0;
    if (country && !city.country.some((c) => fold(c).startsWith(country))) return 0;
    const exact = city.names.some((n) => fold(n) === name);
    if (!exact && !city.names.some((n) => fold(n).startsWith(name))) return 0;
    return 1 + (exact ? 8 : 0) + (capital(city) ? 4 : 0) + own;
  };
  let best: T | null = null;
  let top = 0;
  for (const city of cities) {
    const points = score(city);
    if (points > top) [best, top] = [city, points];
  }
  return best;
}
