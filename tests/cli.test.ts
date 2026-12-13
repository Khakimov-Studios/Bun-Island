import { expect, test } from "bun:test";
import { run } from "../src/cli/commands";

const cli = (...argv: string[]) => {
  const calls: unknown[][] = [];
  run(argv, { call: (...args) => void calls.push(args), enable: (on) => void calls.push(["enable", on]), agent: (name, action) => calls.push([name, action]) > 0, print() {} });
  return calls;
};

test("commands reach the island", () => {
  expect(cli("start", "Deep", "work", "--min", "40")).toEqual([["Start", "su", "Deep work", 40]]);
  expect(cli("add", "Report", "--at=9:05")).toEqual([["Add", "ssu", "Report", "09:05", 25]]);
  expect(cli("extend")).toEqual([["Extend", "i", 5]]);
  expect(cli("shorten", "-m", "10")).toEqual([["Extend", "i", -10]]);
  expect(cli("breaks", "off")).toEqual([["SetAutoBreak", "b", false]]);
  expect(cli("claude", "on")).toEqual([["claude", "on"]]);
  expect(cli("opencode", "off")).toEqual([["opencode", "off"]]);
  expect(cli("off")).toEqual([["enable", false]]);
});

test("mistakes are explained, not sent", () => {
  for (const argv of [["add"], ["start", "--min", "0"], ["start", "--min"], ["add", "x", "--at", "25:00"], ["breaks", "maybe"], ["claude"], ["show", "x"], ["dance"], ["start", "--loud"]]) {
    expect(() => cli(...argv)).toThrow();
  }
});
