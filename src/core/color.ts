export type Rgb = [number, number, number];

/**
 * The colour a cover is "about": an average that favours vivid pixels, lightened until it reads on black.
 * Returns null for covers without any real colour.
 */
export function vividColor(pixels: Uint8Array, width: number, height: number, stride: number, channels: number): Rgb | null {
  const sum = [0, 0, 0];
  let total = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * stride + x * channels;
      const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
      const max = Math.max(r, g, b);
      const chroma = (max - Math.min(r, g, b)) / 255;
      const weight = chroma * chroma * (max / 255);
      sum[0]! += r * weight;
      sum[1]! += g * weight;
      sum[2]! += b * weight;
      total += weight;
    }
  }
  if (total / (width * height) < 0.004) return null;
  const color = sum.map((c) => c / total) as Rgb;
  // Full brightness first, then towards white until it is light enough.
  const gain = 255 / Math.max(...color);
  const bright = color.map((c) => c * gain) as Rgb;
  const light = (0.2126 * bright[0] + 0.7152 * bright[1] + 0.0722 * bright[2]) / 255;
  const mix = Math.max(0, (0.5 - light) / (1 - light));
  return bright.map((c) => Math.round(c + (255 - c) * mix)) as Rgb;
}
