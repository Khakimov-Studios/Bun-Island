import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { cpuLoad, defaultInterface, parseCpu, parseMemory, parseTraffic, type CpuTimes } from "../core/usage";

export interface Usage {
  /** 0 to 1. */
  cpu: number;
  /** Of the processor, in degrees Celsius. */
  heat: number | null;
  memory: { used: number; total: number };
  disk: { used: number; total: number } | null;
  /** Bytes a second; null when offline. */
  network: { down: number; up: number } | null;
}

const SENSORS = ["coretemp", "k10temp", "zenpower", "cpu_thermal"];

/** How busy the computer is. Costs nothing unless it is asked. */
export class UsageMeter {
  private cpu: CpuTimes | null = null;
  private traffic: { name: string; at: number; down: number; up: number } | null = null;
  private sensor: string | null | undefined;

  /** Forgets the last reading, so that the next one is not an average over a long time. */
  reset(): void {
    this.cpu = this.traffic = null;
  }

  /** Rates are measured since the last call; they are 0 the first time. */
  read(): Usage {
    const times = parseCpu(text("/proc/stat"));
    const cpu = this.cpu ? cpuLoad(this.cpu, times) : 0;
    this.cpu = times;
    this.sensor ??= findSensor();
    const heat = this.sensor ? Number(text(this.sensor)) / 1000 : 0;
    return { cpu, heat: heat > 0 ? heat : null, memory: parseMemory(text("/proc/meminfo")), disk: disk(), network: this.network() };
  }

  private network(): Usage["network"] {
    const name = defaultInterface(text("/proc/net/route"));
    const now = name ? parseTraffic(text("/proc/net/dev"), name) : null;
    if (!name || !now) return (this.traffic = null);
    const at = GLib.get_monotonic_time() / 1e6;
    const last = this.traffic;
    this.traffic = { name, at, ...now };
    if (last?.name !== name || at <= last.at) return { down: 0, up: 0 };
    const rate = (a: number, b: number) => Math.max(0, (b - a) / (at - last.at));
    return { down: rate(last.down, now.down), up: rate(last.up, now.up) };
  }
}

function text(path: string): string {
  try {
    return new TextDecoder().decode(GLib.file_get_contents(path)[1]);
  } catch {
    return "";
  }
}

function findSensor(): string {
  for (let i = 0; i < 16; i++) {
    const dir = `/sys/class/hwmon/hwmon${i}`;
    if (SENSORS.includes(text(`${dir}/name`).trim())) return `${dir}/temp1_input`;
  }
  return "";
}

function disk(): Usage["disk"] {
  try {
    const info = Gio.File.new_for_path(GLib.get_home_dir()).query_filesystem_info("filesystem::size,filesystem::free", null);
    const total = info.get_attribute_uint64("filesystem::size");
    return { total, used: total - info.get_attribute_uint64("filesystem::free") };
  } catch {
    return null;
  }
}
