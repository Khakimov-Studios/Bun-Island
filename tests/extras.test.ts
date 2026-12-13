import { expect, test } from "bun:test";

import { describeAir, parseAir } from "../src/core/air";
import { MAX_CLIPS, addClip, clipKind, isSecret, preview, type Clip } from "../src/core/clips";
import { cpuLoad, defaultInterface, formatBytes, parseCpu, parseMemory, parseTraffic } from "../src/core/usage";
import { describeSky, digest, formatTemp, pickCity, tempColor } from "../src/core/weather";

const at = (iso: string) => Date.parse(`${iso}Z`);

test("the forecast is cut into hours and days", () => {
  const samples = [];
  for (let h = 0; h < 72; h++) samples.push({ local: at("2026-12-13T00:00") + h * 3_600_000, temp: (h % 24) - 10, icon: h % 24 < 7 ? "weather-clear-night-symbolic" : "weather-snow-symbolic" });
  const { hours, days } = digest(samples, at("2026-12-13T14:20"));
  expect(hours.map((h) => h.time)).toEqual(["15:00", "16:00", "17:00", "18:00", "19:00", "20:00"]);
  expect(days).toEqual([
    { name: "Tomorrow", icon: "weather-snow-symbolic", min: -10, max: 13 },
    { name: "Tuesday", icon: "weather-snow-symbolic", min: -10, max: 13 },
  ]);
  expect(digest([], 0)).toEqual({ hours: [], days: [] });
});

test("skies and temperatures", () => {
  expect(describeSky("weather-clear-night-symbolic")).toEqual({ sky: "night", text: "Clear" });
  expect(describeSky("weather-showers-scattered-symbolic").text).toBe("Light rain");
  expect(describeSky("weather-few-clouds-night-symbolic").sky).toBe("cloudy");
  expect(formatTemp(-0.3)).toBe("0°");
  expect(formatTemp(-3.6)).toBe("-4°");
  expect(tempColor(-40)).toEqual([124, 140, 255]);
  expect(tempColor(0)).toEqual([90, 200, 250]);
  expect(tempColor(50)).toEqual([255, 110, 60]);
});

test("cities are found by name, country or time zone", () => {
  const city = (english: string, local: string, country: string, zone: string) => ({ names: [english, local], country: [country], zone });
  const tashkent = city("Tashkent", "Toshkent", "Oʻzbekiston", "Asia/Tashkent");
  const paris = city("Paris", "Parij", "France", "Europe/Paris");
  const texas = city("Paris", "Paris", "United States", "America/Chicago");
  const all = [city("Nukus", "Nukus", "Oʻzbekiston", "Asia/Tashkent"), tashkent, texas, paris, city("São Paulo", "San-Paulu", "Brazil", "America/Sao_Paulo")];
  const find = (search: string) => pickCity(search, all, "Asia/Tashkent");
  expect(find("")).toBe(tashkent);
  expect(find("toshkent")).toBe(tashkent);
  expect(find("Paris")).toBe(paris);
  expect(find("paris, united")).toBe(texas);
  expect(find("sao")?.names[0]).toBe("São Paulo");
  expect(find("Atlantis")).toBeNull();
});

test("the clipboard keeps each text once, newest first", () => {
  let clips: Clip[] = [];
  for (let i = 0; i < 10; i++) clips = addClip(clips, `text ${i}`, i);
  expect(clips).toHaveLength(MAX_CLIPS);
  clips = addClip(clips, "text 5", 99);
  expect(clips.map((c) => c.text).slice(0, 2)).toEqual(["text 5", "text 9"]);
  expect(clips).toHaveLength(MAX_CLIPS);
  expect(addClip(clips, "text 5", 100)).toBe(clips);
  expect(addClip(clips, "  \n", 100)).toBe(clips);
  expect(preview("  a\n\tb  ")).toBe("a b");
  expect([clipKind("https://bun.sh"), clipKind(" #d97757 "), clipKind("#hello")]).toEqual(["link", "color", "text"]);
  expect(isSecret(["text/plain", "x-kde-passwordManagerHint"])).toBe(true);
  expect(isSecret(["text/plain"])).toBe(false);
});

test("the files in /proc", () => {
  const before = parseCpu("cpu  100 0 100 700 100 0 0 0 0 0\ncpu0 1");
  expect(before).toEqual({ busy: 200, total: 1000 });
  expect(cpuLoad(before, { busy: 250, total: 1100 })).toBe(0.5);
  expect(cpuLoad(before, before)).toBe(0);
  expect(parseMemory("MemTotal:       1000 kB\nMemFree: 1 kB\nMemAvailable:    400 kB\n")).toEqual({ used: 600 * 1024, total: 1000 * 1024 });
  const routes = "Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\nwlo1\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\neth0\t00000000\t0101A8C0\t0003\t0\t0\t100\t00000000\n";
  expect(defaultInterface(routes)).toBe("eth0");
  expect(defaultInterface("Iface\n")).toBeNull();
  expect(parseTraffic("  eth0: 500 1 0 0 0 0 0 0 90 1 0 0 0 0 0 0", "eth0")).toEqual({ down: 500, up: 90 });
  expect([formatBytes(0), formatBytes(1_250_000), formatBytes(120_000_000_000)]).toEqual(["0 B", "1.3 MB", "120 GB"]);
});

test("air quality", () => {
  expect(parseAir('{"current":{"us_aqi":59,"pm2_5":4.5}}')).toEqual({ aqi: 59, dust: 4.5 });
  expect(parseAir('{"current":{"us_aqi":null}}')).toBeNull();
  expect(parseAir("<html>")).toBeNull();
  expect([0, 50, 51, 150, 151, 300, 301, 900].map((aqi) => describeAir(aqi).text)).toEqual([
    "Good", "Good", "Moderate", "Unhealthy if sensitive", "Unhealthy", "Very unhealthy", "Hazardous", "Hazardous",
  ]);
});
