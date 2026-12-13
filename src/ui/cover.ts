import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Art } from "../services/artwork";
import { pop } from "./motion";

/** Album art with rounded corners, or a note when there is none. */
export class Cover {
  readonly actor: St.Widget;
  private readonly icon: St.Icon;
  private uri: string | null = null;
  private playing = true;

  constructor(size: number, private readonly radius: number, iconSize: number) {
    this.actor = new St.Widget({
      style_class: "bi-cover",
      style: `border-radius: ${radius}px;`,
      width: size,
      height: size,
      y_align: Clutter.ActorAlign.CENTER,
      layout_manager: new Clutter.BinLayout(),
    });
    this.actor.set_pivot_point(0.5, 0.5);
    this.icon = new St.Icon({
      icon_name: "audio-x-generic-symbolic",
      icon_size: iconSize,
      x_expand: true,
      y_expand: true,
      x_align: Clutter.ActorAlign.CENTER,
      y_align: Clutter.ActorAlign.CENTER,
    });
    this.actor.add_child(this.icon);
  }

  set(art: Art | null): void {
    const uri = art?.uri ?? null;
    if (uri === this.uri) return;
    this.uri = uri;
    this.icon.visible = !uri;
    this.actor.style = `border-radius: ${this.radius}px;` + (uri ? `background-image: url("${uri}"); background-size: cover;` : "");
    if (uri && this.actor.mapped) pop(this.actor, 0.8);
  }

  /** Like Apple Music: the cover shrinks back a little while paused. */
  setPlaying(playing: boolean): void {
    const scale = playing ? 1 : 0.86;
    if (this.playing === playing) return;
    this.playing = playing;
    this.actor.ease({ scale_x: scale, scale_y: scale, duration: 420, mode: Clutter.AnimationMode.EASE_OUT_BACK } as object);
  }
}
