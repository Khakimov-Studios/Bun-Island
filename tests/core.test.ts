import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { Controller } from "../src/core/controller";
import { addTask, emptyState, localDate, parseState, parseTaskInput, parseTime, rollOver } from "../src/core/day";
import { stepLevel } from "../src/core/level";
import { DEFAULTS, parseSettings } from "../src/core/settings";
import { endsAt, formatRemaining, progress, remainingMs, startSession, togglePause } from "../src/core/session";

const T0 = new Date(2026, 11, 12, 14, 0, 0).getTime();
const MIN = 60_000;

describe("session", () => {
  test("counts down", () => {
    const s = startSession("x", 20, T0);
    expect(remainingMs(s, T0 + 5 * MIN)).toBe(15 * MIN);
    expect(progress(s, T0 + 5 * MIN)).toBe(0.25);
    expect(remainingMs(s, T0 + 99 * MIN)).toBe(0);
  });
  test("pause freezes time and pushes the end back", () => {
    let s = togglePause(startSession("x", 20, T0), T0 + 5 * MIN);
    expect(remainingMs(s, T0 + 50 * MIN)).toBe(15 * MIN);
    s = togglePause(s, T0 + 15 * MIN);
    expect(endsAt(s, T0 + 15 * MIN)).toBe(T0 + 30 * MIN);
  });
  test("formats", () => {
    expect(formatRemaining(1_081_000)).toBe("18:01");
    expect(formatRemaining(3_723_000)).toBe("1:02:03");
    expect(formatRemaining(0)).toBe("00:00");
  });
});

describe("day", () => {
  test("times", () => {
    expect(parseTime("9:05")).toBe("09:05");
    expect(parseTime("24:00")).toBeNull();
    expect(parseTime("abc")).toBeNull();
  });
  test("orders timed before untimed", () => {
    let tasks = addTask([], { title: "any", minutes: 25, at: null });
    tasks = addTask(tasks, { title: "late", minutes: 25, at: "15:00" });
    tasks = addTask(tasks, { title: "early", minutes: 25, at: "09:00" });
    expect(tasks.map((t) => t.title)).toEqual(["early", "late", "any"]);
  });
  test("new day keeps tasks but drops times", () => {
    const next = rollOver({ ...emptyState(T0), tasks: [{ title: "a", minutes: 5, at: "15:00" }] }, T0 + 24 * 60 * MIN);
    expect(next.tasks).toEqual([{ title: "a", minutes: 5, at: null }]);
    expect(next.date).toBe(localDate(T0 + 24 * 60 * MIN));
  });
  test("damaged state is survivable", () => {
    expect(parseState("{oops", T0)).toEqual(emptyState(T0));
    expect(parseState('{"date":"2026-12-12","tasks":[null,{"title":1}],"session":{}}', T0)).toEqual(emptyState(T0));
  });
  test("state round-trips", () => {
    const s = { ...emptyState(T0), session: startSession("x", 20, T0) };
    expect(parseState(JSON.stringify(s), T0)).toEqual(s);
  });
});

test("task input", () => {
  expect(parseTaskInput("Weekly report 15:00 45m")).toEqual({ title: "Weekly report", at: "15:00", minutes: 45 });
  expect(parseTaskInput("9:30 1h Read")).toEqual({ title: "Read", at: "09:30", minutes: 60 });
  expect(parseTaskInput("Fix bug 404")).toEqual({ title: "Fix bug 404", at: null, minutes: 25 });
  expect(parseTaskInput(" 15:00 ")).toBeNull();
});

test("a 0.1 state file still loads, with its running session", () => {
  const { kind: _, ...old } = startSession("x", 20, T0);
  const state = parseState(JSON.stringify({ date: "2026-12-12", tasks: [], session: old }), T0);
  expect(state.session?.kind).toBe("focus");
  expect(state.settings).toEqual(DEFAULTS);
  expect(parseState(JSON.stringify({ date: "2026-12-12", tasks: [], session: null, autoBreak: false }), T0).settings.autoBreak).toBe(false);
});

describe("controller", () => {
  afterEach(() => void setSystemTime());
  const make = () => new Controller(emptyState(T0), { changed() {}, timeUp() {} });
  const at = (minutes: number) => setSystemTime(new Date(T0 + minutes * MIN));

  test("time up counts the session and starts a break, which then ends", () => {
    at(0);
    const c = make();
    c.start("x", 25);
    at(25);
    c.tick();
    expect(c.state.stats).toEqual({ sessions: 1, focusMs: 25 * MIN });
    expect(c.state.session).toMatchObject({ kind: "break", durationMs: 5 * MIN });
    at(30);
    c.tick();
    expect(c.state.session).toBeNull();
    expect(c.state.stats.sessions).toBe(1);
  });
  test("fourth break is long; breaks can be turned off", () => {
    at(0);
    const c = make();
    c.state.stats.sessions = 3;
    c.start("x", 1);
    at(1);
    c.tick();
    expect(c.state.session?.durationMs).toBe(15 * MIN);
    c.configure({ autoBreak: false });
    c.start("y", 1);
    at(2);
    c.tick();
    expect(c.state.session).toBeNull();
  });
  test("finishing early counts the time spent; extend adds time", () => {
    at(0);
    const c = make();
    c.start("x", 25);
    c.extend(5);
    expect(c.state.session?.durationMs).toBe(30 * MIN);
    at(10);
    c.finish();
    expect(c.state.stats).toEqual({ sessions: 1, focusMs: 10 * MIN });
  });
  test("start and remove a task by position", () => {
    at(0);
    const c = make();
    for (const t of ["a", "b", "c"]) c.add(t, "", 10);
    c.startTask(1);
    expect(c.state.session?.title).toBe("b");
    c.removeTask(0);
    expect(c.state.tasks.map((t) => t.title)).toEqual(["c"]);
  });
});

test("settings keep good values and replace bad ones", () => {
  const s = parseSettings({ focusMinutes: 50, shortBreak: -3, accent: "blue", speed: "warp", blockedApps: ["a.desktop"], music: "yes", junk: 1 });
  expect(s).toEqual({ ...DEFAULTS, focusMinutes: 50, accent: "blue", blockedApps: ["a.desktop"] });
  expect(parseSettings(null)).toEqual(DEFAULTS);
});

test("taking minutes away never ends the session", () => {
  try {
    setSystemTime(new Date(T0));
    const c = new Controller(emptyState(T0), { changed() {}, timeUp() {} });
    c.start("x", 25);
    setSystemTime(new Date(T0 + 12 * MIN));
    c.extend(-5);
    expect(c.state.session?.durationMs).toBe(20 * MIN);
    c.extend(-5);
    c.extend(-5);
    expect(remainingMs(c.state.session!, Date.now())).toBe(1 * MIN);
    setSystemTime(new Date(T0 + 12.5 * MIN));
    c.extend(-5);
    expect(remainingMs(c.state.session!, Date.now())).toBe(0.5 * MIN);
  } finally {
    setSystemTime();
  }
});

describe("sessions nobody was watching", () => {
  afterEach(() => void setSystemTime());
  const HOUR = 60 * MIN;
  const load = (startedAt: number, now: number) => {
    setSystemTime(new Date(now));
    let celebrated = 0;
    const saved = JSON.stringify({ ...emptyState(startedAt), session: startSession("x", 25, startedAt) });
    const c = new Controller(parseState(saved, now), { changed() {}, timeUp: () => void celebrated++ });
    c.settle();
    c.tick();
    return { c, celebrated: () => celebrated };
  };

  test("yesterday's does not count today", () => {
    const { c, celebrated } = load(T0 - 24 * HOUR, T0);
    expect(c.state.session).toBeNull();
    expect(c.state.stats).toEqual({ sessions: 0, focusMs: 0 });
    expect(celebrated()).toBe(0);
  });
  test("this morning's counts, quietly and without a break", () => {
    const { c, celebrated } = load(T0 - 3 * HOUR, T0);
    expect(c.state.session).toBeNull();
    expect(c.state.stats).toEqual({ sessions: 1, focusMs: 25 * MIN });
    expect(celebrated()).toBe(0);
  });
  test("one that ended just now is still celebrated; a running one runs on", () => {
    const ended = load(T0 - 26 * MIN, T0);
    expect(ended.celebrated()).toBe(1);
    expect(ended.c.state.session?.kind).toBe("break");
    expect(load(T0 - 10 * MIN, T0).c.state.session?.title).toBe("x");
  });
  test("sleep is not focus, but it is rest", () => {
    setSystemTime(new Date(T0));
    const c = new Controller(emptyState(T0), { changed() {}, timeUp() {} });
    c.start("x", 25);
    setSystemTime(new Date(T0 + 65 * MIN)); // 5 minutes of work, an hour asleep
    c.skip(HOUR);
    c.tick();
    expect(remainingMs(c.state.session!, Date.now())).toBe(20 * MIN);
    c.togglePause();
    const paused = c.state.session;
    c.skip(HOUR);
    expect(c.state.session).toBe(paused);
    c.state.session = startSession("Short break", 5, T0, "break");
    c.skip(HOUR);
    expect(c.state.session.startedAt).toBe(T0);
  });
});

test("a damaged plan does not take the settings with it", () => {
  const state = parseState(JSON.stringify({ tasks: 5, settings: { focusMinutes: 50 } }), T0);
  expect(state).toEqual({ ...emptyState(T0), settings: { ...DEFAULTS, focusMinutes: 50 } });
});

test("a level never jumps the wrong way", () => {
  expect(stepLevel(0.5, 0.04)).toBeCloseTo(0.54);
  expect(stepLevel(0.99, 0.04)).toBe(1);
  expect(stepLevel(1.3, 0.04)).toBe(1.3);
  expect(stepLevel(1.3, 0.04, 1.5)).toBeCloseTo(1.34);
  expect(stepLevel(1.3, -0.04)).toBeCloseTo(1.26);
  expect(stepLevel(0.02, -0.04)).toBe(0);
});
