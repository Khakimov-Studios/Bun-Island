import Clutter from "gi://Clutter";
import Cogl from "gi://Cogl";
import GdkPixbuf from "gi://GdkPixbuf";
import Gio from "gi://Gio";
import Shell from "gi://Shell";
import St from "gi://St";

import { paced } from "./motion";
import { COLUMNS, EASING, FRAMES } from "./turntable-size";

const TURN_IN_MS = 1500;
const TURN_AWAY_MS = 1100;
/** How far back it turns when leaving, as a fraction of the frames. */
const AWAY = 0.42;

/** Plays a sheet of frames of something turning round, by sliding the sheet behind a window one frame in size. */
export class Turntable {
  readonly actor: St.Widget;
  private readonly sheet: Clutter.Actor;
  private readonly timeline: Clutter.Timeline;
  private readonly cancellable = new Gio.Cancellable();
  private frameAt: (progress: number) => number = () => 1;

  constructor(file: Gio.File, private readonly size: number) {
    this.actor = new St.Widget({ width: size, height: size, clip_to_allocation: true, layout_manager: new Clutter.FixedLayout() });
    this.sheet = new Clutter.Actor({ width: COLUMNS * size, height: Math.ceil(FRAMES / COLUMNS) * size });
    this.actor.add_child(this.sheet);
    this.timeline = new Clutter.Timeline({ actor: this.actor, duration: TURN_IN_MS });
    this.timeline.connect("new-frame", () => this.show(this.frameAt(this.timeline.get_progress())));
    this.actor.connect("destroy", () => {
      this.timeline.stop();
      this.cancellable.cancel();
    });
    this.show(1);
    this.load(file);
  }

  /** Comes round fast and settles gently. */
  turnIn(delay: number): void {
    this.run(TURN_IN_MS, delay, (t) => 1 - (1 - t) ** (3.2 / EASING));
  }

  /** Looks away again. */
  turnAway(delay: number): void {
    this.run(TURN_AWAY_MS, delay, (t) => 1 - (1 - AWAY) * t * t * (3 - 2 * t));
  }

  /** Fades the picture itself; the widget around it stays free for other animations. */
  dim(delay: number): void {
    this.sheet.ease({ opacity: 80, delay: paced(delay), duration: paced(700), mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD } as object);
  }

  light(atOnce: boolean): void {
    this.sheet.remove_all_transitions();
    if (atOnce) this.sheet.opacity = 255;
    else this.sheet.ease({ opacity: 255, duration: paced(250), mode: Clutter.AnimationMode.EASE_OUT_QUAD } as object);
  }

  private run(ms: number, delay: number, frameAt: (progress: number) => number): void {
    this.timeline.stop();
    this.frameAt = frameAt;
    const { enable_animations, slow_down_factor } = St.Settings.get();
    this.show(frameAt(enable_animations ? 0 : 1));
    if (!enable_animations) return;
    this.timeline.set_delay(paced(delay) * slow_down_factor);
    this.timeline.duration = paced(ms) * slow_down_factor;
    this.timeline.start();
  }

  private show(fraction: number): void {
    const frame = Math.round(Math.min(1, Math.max(0, fraction)) * (FRAMES - 1));
    // Translating, unlike moving, costs no new layout.
    this.sheet.translation_x = -(frame % COLUMNS) * this.size;
    this.sheet.translation_y = -Math.floor(frame / COLUMNS) * this.size;
  }

  /** Reads the sheet in the background as soon as the island starts: doing it on first use froze the animation. */
  private load(file: Gio.File): void {
    file.read_async(0, this.cancellable, (_f, opened) => {
      try {
        GdkPixbuf.Pixbuf.new_from_stream_async(file.read_finish(opened), this.cancellable, (_s, decoded) => {
          try {
            const picture = GdkPixbuf.Pixbuf.new_from_stream_finish(decoded)!;
            const { width, height, rowstride } = picture;
            const content = St.ImageContent.new_with_preferred_size(width, height) as St.ImageContent;
            const cogl = (Shell.Global.get().stage as Clutter.Stage).context.get_backend().get_cogl_context();
            content.set_bytes(cogl, picture.read_pixel_bytes(), Cogl.PixelFormat.RGBA_8888, width, height, rowstride);
            this.sheet.content = content;
          } catch (e) {
            this.report(e);
          }
        });
      } catch (e) {
        this.report(e);
      }
    });
  }

  private report(e: unknown): void {
    if (!this.cancellable.is_cancelled()) console.warn("bun-island: headphones picture:", e);
  }
}
