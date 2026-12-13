import Gio from "gi://Gio";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { getMixerControl } from "resource:///org/gnome/shell/ui/status/volume.js";

import { stepLevel } from "../core/level";

/** level and max are fractions: 1 is 100%. */
type LevelHandler = (icon: Gio.Icon, level: number, max: number) => boolean;

interface OsdManager {
  show(icon: Gio.Icon, label: string | null, levels: Record<number, { level?: number | null; maxLevel?: number } | undefined>): void;
  showAll(icon: Gio.Icon, label: string | null, level?: number | null, maxLevel?: number): void;
}

/**
 * Sends volume and brightness pop-ups to the island instead of GNOME's own bubble.
 * Anything without a level, or that the handler declines (returns false), still goes to GNOME.
 */
export function redirectOsd(handler: LevelHandler): () => void {
  const manager = Main.osdWindowManager as unknown as OsdManager;
  const { show, showAll } = manager;
  manager.showAll = (icon, label, level, maxLevel) => {
    if (level == null || !handler(icon, level, maxLevel ?? 1)) showAll.call(manager, icon, label, level, maxLevel);
  };
  manager.show = (icon, label, levels) => {
    const primary = Main.layoutManager.primaryIndex;
    const mine = levels[primary];
    if (mine?.level != null && handler(icon, mine.level, mine.maxLevel ?? 1)) levels = { ...levels, [primary]: undefined };
    show.call(manager, icon, label, levels);
  };
  return () => {
    // Both are class methods; removing our own properties uncovers them again.
    delete (manager as Partial<OsdManager>).show;
    delete (manager as Partial<OsdManager>).showAll;
  };
}

/** The output volume, 1 being 100%; null if there is no output. */
export function getVolume(): number | null {
  const control = getMixerControl();
  const sink = control.get_default_sink();
  if (!sink) return null;
  return sink.is_muted ? 0 : sink.volume / control.get_vol_max_norm();
}

export function setVolume(level: number): void {
  const control = getMixerControl();
  const sink = control.get_default_sink();
  if (!sink) return;
  sink.volume = Math.round(level * control.get_vol_max_norm());
  if (level > 0 && sink.is_muted) sink.change_is_muted(false);
  sink.push_volume();
}

/** 1, or more when GNOME's settings allow amplified sound. */
function maxVolume(): number {
  const control = getMixerControl();
  sound ??= new Gio.Settings({ schema_id: "org.gnome.desktop.sound" });
  return sound.get_boolean("allow-volume-above-100-percent") ? control.get_vol_max_amplified() / control.get_vol_max_norm() : 1;
}
let sound: Gio.Settings | null = null;

/**
 * Changes the output volume by a fraction of 100% and returns the new level, or null if there is no output.
 * While muted, down does nothing and up carries on from the volume there was before.
 */
export function changeVolume(delta: number): number | null {
  const control = getMixerControl();
  const sink = control.get_default_sink();
  if (!sink) return null;
  if (sink.is_muted && delta <= 0) return 0;
  const level = stepLevel(sink.volume / control.get_vol_max_norm(), delta, maxVolume());
  setVolume(level);
  return level;
}

/** GNOME's own slider for the screens' brightness; missing when no screen can be dimmed. */
const brightness = () => (Main as unknown as { brightnessManager?: { globalScale: { value: number } | null } }).brightnessManager?.globalScale ?? null;

export const getBrightness = (): number | null => brightness()?.value ?? null;

export function setBrightness(level: number): void {
  const scale = brightness();
  if (scale) scale.value = level;
}

export function changeBrightness(delta: number): number | null {
  const now = getBrightness();
  if (now === null) return null;
  const level = stepLevel(now, delta);
  setBrightness(level);
  return level;
}

interface CalendarEvent {
  title: string;
  start: Date;
  end: Date;
}

/**
 * Today's events with a clock time. Reads what GNOME's own calendar has already loaded: asking the calendar
 * server for a range ourselves would replace the range GNOME asked for, as both share one connection.
 */
export function todaysEvents(now: Date): CalendarEvent[] {
  interface Source { getEvents(begin: Date, end: Date): { summary: string; date: Date; end: Date }[] }
  const menu = Main.panel.statusArea.dateMenu as unknown as { _eventSource?: Source } | undefined;
  const begin = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return (menu?._eventSource?.getEvents(begin, end) ?? [])
    .filter((e) => e.date >= begin && e.end > now && e.end.getTime() - e.date.getTime() < 86_400_000)
    .map((e) => ({ title: e.summary || "Event", start: e.date, end: e.end }));
}
