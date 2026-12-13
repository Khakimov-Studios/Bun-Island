import type { Rgb } from "./color";

export const ACCENTS = {
  white: [226, 226, 232],
  blue: [64, 156, 255],
  purple: [191, 140, 255],
  pink: [255, 105, 160],
  orange: [255, 159, 64],
  green: [64, 215, 110],
} satisfies Record<string, Rgb>;

export interface Settings {
  // Timer
  focusMinutes: number;
  shortBreak: number;
  longBreak: number;
  /** Minutes of focus to aim for each day; 0 is no goal. */
  dailyGoal: number;
  autoBreak: boolean;
  sounds: boolean;
  // Deep work: what goes away while a focus session runs
  silence: boolean;
  hideDock: boolean;
  cleanBar: boolean;
  minimizeOthers: boolean;
  /** Desktop ids, such as "org.telegram.desktop.desktop". */
  blockedApps: string[];
  // Island
  openOn: "hover" | "click";
  levels: boolean;
  music: boolean;
  batteryAlerts: boolean;
  headphones: boolean;
  scrollVolume: boolean;
  /** Caps Lock, keyboard layout, network, and the dot for microphone, camera and recording. */
  live: boolean;
  /** What coding agents such as Claude Code are doing. */
  agents: boolean;
  // Extras
  weather: boolean;
  /** In the closed notch, when there is nothing else to show. */
  idleWeather: boolean;
  /** As it was typed; empty for the city of the time zone. */
  city: string;
  /** Remember the last copied texts. */
  clipboard: boolean;
  // Look
  accent: keyof typeof ACCENTS;
  speed: "calm" | "normal" | "fast";
  bounce: boolean;
  glow: boolean;
  confetti: boolean;
}

export const DEFAULTS: Settings = {
  focusMinutes: 25,
  shortBreak: 5,
  longBreak: 15,
  dailyGoal: 120,
  autoBreak: true,
  sounds: true,
  silence: true,
  hideDock: true,
  cleanBar: true,
  minimizeOthers: true,
  blockedApps: [],
  openOn: "hover",
  levels: true,
  music: true,
  batteryAlerts: true,
  headphones: true,
  scrollVolume: true,
  live: true,
  agents: true,
  weather: true,
  idleWeather: true,
  city: "",
  clipboard: true,
  accent: "white",
  speed: "normal",
  bounce: true,
  glow: true,
  confetti: true,
};

export const RANGES = {
  focusMinutes: { min: 5, max: 180, step: 5 },
  shortBreak: { min: 1, max: 30, step: 1 },
  longBreak: { min: 5, max: 60, step: 5 },
  dailyGoal: { min: 0, max: 720, step: 30 },
} as const;

const CHOICES = {
  openOn: ["hover", "click"],
  speed: ["calm", "normal", "fast"],
  accent: Object.keys(ACCENTS) as Settings["accent"][],
} as const;

/** Keeps every saved value that makes sense and uses the default for the rest. */
export function parseSettings(raw: unknown): Settings {
  const from = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = from[key];
    const ok =
      key in RANGES
        ? Number.isInteger(value) && (value as number) >= RANGES[key as keyof typeof RANGES].min && (value as number) <= RANGES[key as keyof typeof RANGES].max
        : key in CHOICES
          ? (CHOICES[key as keyof typeof CHOICES] as readonly unknown[]).includes(value)
          : Array.isArray(fallback)
            ? Array.isArray(value) && value.every((v) => typeof v === "string")
            : typeof value === typeof fallback;
    if (ok) out[key] = value;
  }
  return out as unknown as Settings;
}
