import Clutter from "gi://Clutter";
import Shell from "gi://Shell";
import type St from "gi://St";

/** Lets a bar be dragged: it follows the pointer from the first touch, also when the pointer slips off it. */
export class Drag {
  private grab: Clutter.Grab | null = null;
  private fraction = 0;

  constructor(
    actor: St.Widget,
    width: () => number,
    on: {
      enabled(): boolean;
      start(): void;
      move(fraction: number): void;
      /** fraction is null when the drag was called off. */
      end(fraction: number | null): void;
    },
  ) {
    const pan = new Clutter.PanGesture();
    pan.set_begin_threshold(0);
    const move = () => {
      this.fraction = Math.min(1, Math.max(0, pan.get_centroid().x / width()));
      on.move(this.fraction);
    };
    const release = (fraction: number | null) => {
      if (!this.grab) return;
      this.grab.dismiss();
      this.grab = null;
      // The pointer may have left during the drag, which the grab kept from being noticed.
      actor.sync_hover();
      on.end(fraction);
    };
    pan.connect("recognize", () => {
      if (!on.enabled()) return;
      this.grab = Shell.Global.get().stage.grab(actor);
      on.start();
      move();
    });
    pan.connect("pan-update", () => {
      if (this.grab) move();
    });
    pan.connect("end", () => release(this.fraction));
    pan.connect("cancel", () => release(null));
    actor.add_action(pan);
    actor.connect("destroy", () => this.grab?.dismiss());
  }

  get active(): boolean {
    return this.grab !== null;
  }
}
