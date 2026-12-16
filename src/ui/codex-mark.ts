import type Cairo from "cairo";
import St from "gi://St";

import type { Rgb } from "../core/color";

/** Stands for Codex, a coding agent of the terminal: a prompt, `>_`, drawn with round ends. */
export function codexMark(size: number, [r, g, b]: Rgb): St.DrawingArea {
  const area = new St.DrawingArea({ width: size, height: size });
  area.connect("repaint", () => {
    const cr = area.get_context() as unknown as Cairo.Context;
    const [w, h] = area.get_surface_size();
    const u = Math.min(w, h) / 16;
    cr.setSourceRGBA(r / 255, g / 255, b / 255, 1);
    cr.setLineWidth(2 * u);
    cr.setLineCap(1 as Cairo.LineCap); // round
    cr.setLineJoin(1 as Cairo.LineJoin); // round
    cr.translate((w - 16 * u) / 2, (h - 16 * u) / 2);
    // >
    cr.moveTo(2.5 * u, 3.5 * u);
    cr.lineTo(7 * u, 8 * u);
    cr.lineTo(2.5 * u, 12.5 * u);
    // _
    cr.moveTo(9 * u, 12.5 * u);
    cr.lineTo(13.5 * u, 12.5 * u);
    cr.stroke();
    cr.$dispose();
  });
  return area;
}
