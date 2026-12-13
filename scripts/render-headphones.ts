/**
 * Draws assets/headphones.png: a sheet of frames in which a pair of headphones turns to face you.
 * Everything is ray marched from simple shapes, so the picture is our own. Run: bun scripts/render-headphones.ts
 */
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { COLUMNS, EASING, FRAMES, FRAME_SIZE } from "../src/ui/turntable-size";

type V = [number, number, number];
const { abs, hypot, max, min, pow, exp, cos, sin } = Math;
const SAMPLES = 4;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const unit = ([x, y, z]: V): V => {
  const l = hypot(x, y, z);
  return [x / l, y / l, z / l];
};
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ── Shape ──

const R = 0.76; // radius of the headband
const TOP = 0.13; // height of its centre
const TILT = 0.1;
const CT = cos(TILT), ST = sin(TILT);

/** A flat outline (distance d) given a thickness (distance w from its middle plane), with round edges. */
const slab = (d: number, w: number, round: number) => {
  const a = d + round, b = w + round;
  return min(max(a, b), 0) + hypot(max(a, 0), max(b, 0)) - round;
};
let material = 0;

function scene(px: number, y: number, z: number): number {
  const x = abs(px);
  // Ear cup, leaning in at the bottom as on a head.
  const cx = x - 0.77, cy = y + 0.42;
  const u = cx * CT - cy * ST, v = cx * ST + cy * CT;
  const outline = hypot(max(abs(v) - 0.15, 0), max(abs(z) - 0.06, 0)) - 0.33;
  let shell = slab(outline, abs(u - 0.05) - 0.12, 0.1);
  // A fine seam around the shell, and a shallow dish in its face.
  shell = max(shell, 0.012 - hypot(outline, u - 0.02));
  shell = max(shell, -(slab(outline + 0.09, abs(u - 0.2) - 0.045, 0.03)));
  const cushion = slab(abs(outline + 0.13) - 0.125, abs(u + 0.15) - 0.095, 0.09);
  const plate = slab(outline + 0.1, abs(u + 0.1) - 0.04, 0.02);

  // Stem, sliding into the band.
  const sy = clamp(y, -0.16, 0.2);
  const stem = hypot(x - R, y - sy, z) - 0.034;

  // Band, and the soft pad under its crown.
  const ry = y - TOP;
  const r = hypot(x, ry);
  const arc = ry > 0 ? abs(r - R) : hypot(x - R, ry);
  const band = slab(arc - 0.05, abs(z) - 0.085 - 0.05 * smooth(0, R, ry), 0.04);
  const thin = 0.075 * smooth(0.2, 0.62, ry); // tapers away towards the sides
  const pad = ry > 0.1 ? slab(abs(r - R + 0.05) - thin, abs(z) - 0.06 - 0.9 * thin, min(0.045, thin + 0.005)) : 1;

  let d = shell;
  material = 0;
  if (band < d) (d = band), (material = 0);
  if (cushion < d) (d = cushion), (material = 1);
  if (pad < d) (d = pad), (material = 1);
  if (plate < d) (d = plate), (material = 2);
  if (stem < d) (d = stem), (material = 3);
  return d;
}

// ── Light: a dark studio with a big soft box above, a strip on each side ──

const KEY = unit([-0.5, 0.85, 0.75]);
const LEFT = unit([-1, 0.15, 0.25]);
const RIGHT = unit([1, 0.25, -0.1]);
const studio = (d: V): V => {
  const key = smooth(0.62, 0.93, dot(d, KEY)) * 1.7;
  const left = smooth(0.8, 0.97, dot(d, LEFT)) * 1.1;
  const right = smooth(0.75, 0.96, dot(d, RIGHT)) * 1.3;
  const sky = 0.06 + 0.26 * (d[1] * 0.5 + 0.5);
  return [sky + key + left * 0.8 + right * 0.85, sky + key + left * 0.85 + right * 0.8, sky * 1.15 + key + left + right];
};

const MATERIALS = [
  { base: [0.62, 0.7, 0.92], shine: 0.55, rough: 0.2 }, // satin aluminium
  { base: [0.2, 0.22, 0.36], shine: 0.05, rough: 1 }, // cloth
  { base: [0.1, 0.1, 0.13], shine: 0.05, rough: 1 },
  { base: [0.75, 0.77, 0.82], shine: 0.9, rough: 0 }, // polished steel
] as const;

function shade(p: V, n: V, view: V, m: number): V {
  const { base, shine, rough } = MATERIALS[m]!;
  let ao = 0;
  for (let i = 1; i <= 5; i++) {
    const h = 0.035 * i;
    ao += (h - scene(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h)) / pow(1.6, i);
  }
  ao = clamp(1 - 3.2 * ao);
  let shadow = 1;
  for (let t = 0.04; t < 1.6; ) {
    const h = scene(p[0] + sun[0] * t, p[1] + sun[1] * t, p[2] + sun[2] * t);
    shadow = min(shadow, (9 * h) / t);
    if (shadow < 0.01) break;
    t += clamp(h, 0.02, 0.15);
  }
  const facing = max(0, -dot(n, view));
  const k = 2 * dot(view, n);
  const bounce = toCamera([view[0] - k * n[0], view[1] - k * n[1], view[2] - k * n[2]]);
  const nc = toCamera(n);
  const env = studio(bounce);
  const fresnel = pow(1 - facing, 4);
  const diffuse = 0.17 + 0.13 * nc[1] + 0.95 * max(0, dot(n, sun)) * clamp(shadow);
  const rim = 0.55 * pow(1 - facing, 3) * (0.5 + 0.5 * abs(nc[0]));
  const fall = 0.5 + 0.62 * smooth(-1, 0.9, toCamera(p)[1] - 0.35 * toCamera(p)[0]); // light fades away from the key
  return [0, 1, 2].map((c) => {
    const gloss = env[c]! * (1 - 0.35 * rough) * (shine + (1 - shine) * fresnel * (1 - 0.8 * rough));
    return ao * fall * (base[c]! * diffuse * (1 - 0.45 * shine) + gloss * (0.25 + 0.75 * base[c]!) * 0.62 + rim * base[c]!);
  }) as V;
}

// ── Camera: turns around the headphones ──

let cosYaw = 1, sinYaw = 0;
const PITCH = 0.16;
const CP = cos(PITCH), SP = sin(PITCH);
let sun: V = KEY;
const toWorld = ([x, y, z]: V): V => {
  const y1 = y * CP + z * SP, z1 = -y * SP + z * CP;
  return [x * cosYaw + z1 * sinYaw, y1, -x * sinYaw + z1 * cosYaw];
};
const toCamera = ([x, y, z]: V): V => {
  const x1 = x * cosYaw - z * sinYaw, z1 = x * sinYaw + z * cosYaw;
  return [x1, y * CP - z1 * SP, y * SP + z1 * CP];
};

function ray(sx: number, sy: number): [number, number, number, number] {
  const o = toWorld([sx * 0.12, sy * 0.12, 7]);
  const target: V = toWorld([sx * 1.15, sy * 1.15, 0]);
  const d = unit([target[0] - o[0], target[1] - o[1], target[2] - o[2]]);
  for (let t = 5.3, i = 0; i < 160 && t < 8.6; i++) {
    const p: V = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    const h = scene(...p);
    if (h < 0.0012) {
      const m = material, e = 0.002;
      const n = unit([
        scene(p[0] + e, p[1], p[2]) - scene(p[0] - e, p[1], p[2]),
        scene(p[0], p[1] + e, p[2]) - scene(p[0], p[1] - e, p[2]),
        scene(p[0], p[1], p[2] + e) - scene(p[0], p[1], p[2] - e),
      ]);
      const c = shade(p, n, d, m);
      return [c[0], c[1], c[2], 1];
    }
    t += h * 0.8;
  }
  return [0, 0, 0, 0];
}

/** One frame as premultiplied floats turned into straight RGBA bytes. */
function frame(index: number): Uint8Array {
  const t = index / (FRAMES - 1);
  // Settles in three-quarter view.
  const yaw = -0.62 + 3.9 * pow(1 - t, EASING);
  cosYaw = cos(yaw);
  sinYaw = sin(yaw);
  sun = toWorld(KEY);
  const out = new Uint8Array(FRAME_SIZE * FRAME_SIZE * 4);
  const n = FRAME_SIZE * SAMPLES;
  for (let y = 0; y < FRAME_SIZE; y++)
    for (let x = 0; x < FRAME_SIZE; x++) {
      const sum = [0, 0, 0, 0];
      for (let j = 0; j < SAMPLES; j++)
        for (let i = 0; i < SAMPLES; i++) {
          const c = ray(((x * SAMPLES + i + 0.5) / n) * 2 - 1, 1 - ((y * SAMPLES + j + 0.5) / n) * 2);
          for (let k = 0; k < 3; k++) sum[k]! += pow(1 - exp(-1.65 * c[k]!), 1 / 1.9) * c[3];
          sum[3]! += c[3];
        }
      const at = (y * FRAME_SIZE + x) * 4;
      for (let k = 0; k < 3; k++) out[at + k] = sum[3]! ? Math.round((255 * sum[k]!) / sum[3]!) : 0;
      out[at + 3] = Math.round((255 * sum[3]!) / SAMPLES ** 2);
    }
  return out;
}

function png(width: number, height: number, rgba: Uint8Array): Buffer {
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) rows.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4), crc = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(Bun.hash.crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", new Uint8Array())]);
}

declare const self: Worker;
if (!Bun.isMainThread) {
  self.onmessage = ({ data }: MessageEvent<number>) => self.postMessage({ index: data, pixels: frame(data) });
} else if (process.argv[2]) {
  // One frame, for a quick look: bun scripts/render-headphones.ts 59 /tmp/frame.png
  await Bun.write(process.argv[3] ?? "frame.png", png(FRAME_SIZE, FRAME_SIZE, frame(Number(process.argv[2]))));
} else {
  const width = COLUMNS * FRAME_SIZE, height = Math.ceil(FRAMES / COLUMNS) * FRAME_SIZE;
  const sheet = new Uint8Array(width * height * 4);
  let next = 0, done = 0;
  await new Promise<void>((finished) => {
    for (let i = 0; i < max(1, navigator.hardwareConcurrency - 2); i++) {
      const worker = new Worker(import.meta.url);
      const feed = () => (next < FRAMES ? worker.postMessage(next++) : worker.terminate());
      worker.onmessage = ({ data: { index, pixels } }: MessageEvent<{ index: number; pixels: Uint8Array }>) => {
        const left = (index % COLUMNS) * FRAME_SIZE, top = Math.floor(index / COLUMNS) * FRAME_SIZE;
        for (let y = 0; y < FRAME_SIZE; y++) sheet.set(pixels.subarray(y * FRAME_SIZE * 4, (y + 1) * FRAME_SIZE * 4), ((top + y) * width + left) * 4);
        feed();
        if (++done === FRAMES) finished();
      };
      feed();
    }
  });
  await Bun.write(join(import.meta.dir, "../assets/headphones.png"), png(width, height, sheet));
  console.log(`Drew ${FRAMES} frames`);
}
