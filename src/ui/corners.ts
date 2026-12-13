import Clutter from "gi://Clutter";
import Cogl from "gi://Cogl";
import GObject from "gi://GObject";

const DECLARATIONS = "uniform float width; uniform float height; uniform float radius;";
const CUT = `
  vec2 p = cogl_tex_coord_in[0].xy * vec2(width, height);
  vec2 c = vec2(abs(p.x - width * 0.5) - width * 0.5 + radius, p.y - height + radius);
  if (c.x > 0.0 && c.y > 0.0) cogl_color_out *= clamp(radius + 0.5 - length(c), 0.0, 1.0);
`;

// Type names are taken for as long as GNOME runs, and an update loads this file again.
const Effect = GObject.registerClass(
  { GTypeName: `BunIslandRoundClip${Date.now()}` },
  class extends Clutter.ShaderEffect {
    override vfunc_get_static_snippet(): Cogl.Snippet {
      return Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, DECLARATIONS, CUT);
    }
  },
);

/** Cuts an actor off along the notch's round bottom corners. Clutter itself can only clip to a rectangle. */
export class RoundClip {
  readonly effect = new Effect();

  constructor() {
    this.effect.enabled = false;
  }

  /** null switches it off. */
  shape(size: { width: number; height: number; radius: number } | null): void {
    if (this.effect.enabled !== !!size) this.effect.enabled = !!size;
    if (!size) return;
    for (const [name, value] of Object.entries(size)) this.effect.set_uniform_float(name, 1, [value]);
  }
}
