/** Readers for the files in /proc. */

export interface CpuTimes {
  busy: number;
  total: number;
}

export function parseCpu(stat: string): CpuTimes {
  const times = (stat.split("\n")[0] ?? "").trim().split(/\s+/).slice(1, 9).map(Number);
  const total = times.reduce((sum, t) => sum + t, 0);
  return { busy: total - (times[3] ?? 0) - (times[4] ?? 0), total }; // without idle and iowait
}

export function cpuLoad(before: CpuTimes, now: CpuTimes): number {
  const total = now.total - before.total;
  return total <= 0 ? 0 : Math.min(1, Math.max(0, (now.busy - before.busy) / total));
}

/** In bytes. */
export function parseMemory(meminfo: string): { used: number; total: number } {
  const read = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+)`, "m").exec(meminfo)?.[1] ?? 0) * 1024;
  const total = read("MemTotal");
  return { used: total - read("MemAvailable"), total };
}

/** The interface that leads to the internet, or null. */
export function defaultInterface(routes: string): string | null {
  const rows = routes.split("\n").slice(1).map((line) => line.trim().split(/\s+/));
  const defaults = rows.filter((r) => r[1] === "00000000" && r[7] === "00000000");
  return defaults.sort((a, b) => Number(a[6]) - Number(b[6]))[0]?.[0] ?? null;
}

export function parseTraffic(dev: string, name: string): { down: number; up: number } | null {
  const line = dev.split("\n").find((l) => l.trim().startsWith(`${name}:`));
  if (!line) return null;
  const n = line.slice(line.indexOf(":") + 1).trim().split(/\s+/).map(Number);
  return { down: n[0] ?? 0, up: n[8] ?? 0 };
}

/** "7.4 GB", "120 KB". */
export function formatBytes(bytes: number, base = 1000): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let i = 0;
  while (value >= base && i < units.length - 1) {
    value /= base;
    i++;
  }
  return `${value >= 10 || i < 2 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}
