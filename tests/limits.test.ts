import { expect, test } from "bun:test";

import { connect, disconnect, earlierStatusLine } from "../src/cli/claude";
import { current, limitLines, formatReset, fromClaudeStatus, fromCodexLog, fromHex, parseLimits, toHex, windowName } from "../src/core/limits";

const NOW = Date.UTC(2026, 11, 16, 12, 0);
const H = 3_600_000;

test("Claude Code's status line gives both windows", () => {
  const input = {
    model: { id: "x" },
    rate_limits: { five_hour: { used_percentage: 73, resets_at: (NOW + 2 * H) / 1000 }, seven_day: { used_percentage: 41.4, resets_at: (NOW + 80 * H) / 1000 } },
  };
  expect(fromClaudeStatus(input, NOW)).toEqual({
    at: NOW,
    windows: [
      { minutes: 300, used: 0.73, resetsAt: NOW + 2 * H },
      { minutes: 10080, used: 0.414, resetsAt: NOW + 80 * H },
    ],
  });
  expect(fromClaudeStatus({ rate_limits: { seven_day: { used_percentage: 140 } } }, NOW)?.windows).toEqual([{ minutes: 10080, used: 1, resetsAt: null }]);
  // On an API key there are no limits, and nothing is saved.
  for (const input of [{}, null, "x", { rate_limits: {} }, { rate_limits: { five_hour: { used_percentage: "73" } } }]) expect(fromClaudeStatus(input, NOW)).toBeNull();
});

test("Codex's session log, newest line first, in both of its formats", () => {
  const line = (at: number, primary: object, secondary?: object) =>
    JSON.stringify({ timestamp: new Date(at).toISOString(), type: "event_msg", payload: { type: "token_count", info: null, rate_limits: { primary, secondary } } });
  const log = [
    line(NOW - H, { used_percent: 5, window_minutes: 300, resets_in_seconds: 600 }),
    line(NOW, { used_percent: 21, window_minutes: 300, resets_at: (NOW + H) / 1000 }, { used_percent: 52, window_minutes: 10080, resets_at: (NOW + 50 * H) / 1000 }),
    '{"timestamp":"2026-12-16T12:01:00Z","type":"response_item","payload":{"type":"message"}}',
    '{"payload":{"rate_limits":{"primary":{"used_perc', // still being written
  ].join("\n");
  expect(fromCodexLog(log)).toEqual({
    at: NOW,
    windows: [
      { minutes: 300, used: 0.21, resetsAt: NOW + H },
      { minutes: 10080, used: 0.52, resetsAt: NOW + 50 * H },
    ],
  });
  expect(fromCodexLog(line(NOW, { used_percent: 5, window_minutes: 300, resets_in_seconds: 600 }))?.windows[0]?.resetsAt).toBe(NOW + 600_000);
  expect(fromCodexLog('{"type":"session_meta"}\n\n')).toBeNull();
  expect(fromCodexLog(line(NOW, { used_percent: 5 }))).toBeNull();
});

test("a window that started again is empty; a saved reading round-trips", () => {
  const limits = fromClaudeStatus({ rate_limits: { five_hour: { used_percentage: 90, resets_at: (NOW - 1000) / 1000 }, seven_day: { used_percentage: 30 } } }, NOW)!;
  expect(current(limits, NOW).map((w) => w.used)).toEqual([0, 0.3]);
  expect(parseLimits(JSON.stringify(limits))).toEqual(limits);
  for (const bad of ["", "{", "[]", '{"at":1,"windows":[]}', '{"at":"1","windows":[{"minutes":300,"used":1,"resetsAt":null}]}']) expect(parseLimits(bad)).toBeNull();
});

test("words", () => {
  expect([300, 10080, 1440, 90].map(windowName)).toEqual(["5-hour", "Weekly", "1-day", "90-minute"]);
  expect([1, 40 * 60_000, 2 * H, 2 * H + 14 * 60_000, 76 * H, 48 * H].map(formatReset)).toEqual(["1m", "40m", "2h", "2h 14m", "3d 4h", "2d"]);
  const windows = [
    { minutes: 300, used: 0.73, resetsAt: NOW + 2 * H + 14 * 60_000 },
    { minutes: 10080, used: 0.414, resetsAt: null },
  ];
  expect(limitLines(windows, NOW)).toEqual([
    { name: "5-hour", percent: "73%", reset: "resets in 2h 14m" },
    { name: "Weekly", percent: "41%", reset: "" },
  ]);
  expect(limitLines([{ minutes: 300, used: 0, resetsAt: null }], NOW)[0]?.reset).toBe("not started");
  expect(fromHex(toHex("ccstatusline --theme 'ö'"))).toBe("ccstatusline --theme 'ö'");
  expect(fromHex("zz")).toBeNull();
});

test("the status line is taken over, still shown, and given back", () => {
  const theirs = { type: "command", command: "~/bin/my-line.sh", padding: 1 };
  const on = connect({ theme: "dark", statusLine: theirs }, "/usr/bin/bun-island");
  const line = on.statusLine as { command: string; padding: number };
  expect(line.padding).toBe(1);
  expect(line.command).toStartWith("test -f '/usr/bin/bun-island' && gjs -m '/usr/bin/bun-island' claude-status ");
  expect(earlierStatusLine(/claude-status ([0-9a-f]+)/.exec(line.command)?.[1])).toBe("~/bin/my-line.sh");
  expect(connect(on, "/usr/bin/bun-island")).toEqual(on);
  expect(disconnect(on)).toEqual({ theme: "dark", statusLine: theirs });

  const fresh = connect({}, "/x");
  expect((fresh.statusLine as { command: string }).command).toContain(" claude-status 2>");
  expect(earlierStatusLine(undefined)).toBeNull();
  expect(disconnect(fresh)).toEqual({});
});
