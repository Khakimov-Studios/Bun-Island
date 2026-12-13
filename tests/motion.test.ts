import { expect, test } from "bun:test";
import { vividColor } from "../src/core/color";
import { SpringState } from "../src/core/spring";

const run = (s: SpringState, damping: number, frame = 16) => {
  const path: number[] = [];
  for (let t = 0; t < 3000; t += frame) {
    const done = s.step(frame, { response: 0.4, damping });
    path.push(s.value);
    if (done) return path;
  }
  throw new Error("never settled");
};

test("spring settles exactly on the target, overshooting only when asked", () => {
  const loose = new SpringState(0);
  loose.target = 100;
  expect(Math.max(...run(loose, 0.7))).toBeGreaterThan(102);
  expect(loose.value).toBe(100);

  const firm = new SpringState(0);
  firm.target = 100;
  expect(Math.max(...run(firm, 1))).toBeLessThanOrEqual(100.5);
});

test("spring survives long dropped frames", () => {
  const s = new SpringState(0);
  s.target = 100;
  expect(Math.max(...run(s, 0.7, 400))).toBeLessThan(140);
});

test("cover colour is vivid, readable, and absent for grey covers", () => {
  const of = (...rgb: number[]) => vividColor(new Uint8Array([...rgb, ...rgb, 128, 128, 128, 0, 0, 0]), 2, 2, 6, 3);
  const [r, g, b] = of(120, 10, 20)!;
  expect(r).toBeGreaterThan(g);
  expect((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255).toBeGreaterThan(0.48);
  expect(of(90, 90, 90)).toBeNull();
});

test("spring shrugs off a target that is not a number", () => {
  const s = new SpringState(0);
  s.aim(NaN);
  s.aim(100);
  s.aim(0 / 0);
  run(s, 1);
  expect(s.value).toBe(100);
  s.snap(Infinity);
  expect(s.value).toBe(100);
});
