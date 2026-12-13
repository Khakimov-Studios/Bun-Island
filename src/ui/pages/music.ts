import Clutter from "gi://Clutter";
import Shell from "gi://Shell";
import St from "gi://St";

import { formatRemaining } from "../../core/session";
import type { Artwork } from "../../services/artwork";
import type { Media } from "../../services/media";
import { Cover } from "../cover";
import { cascade, pressable, swapIcon } from "../motion";
import { SeekBar } from "../seekbar";
import { TRAY_RADIUS, TRAY_WIDTH, WIDTH, column, iconButton, label, lines, row, setChecked, setText, stack, type Page } from "../widgets";

const COVER_GAP = 12;
const BUTTON_GAP = 16;
const TIME_WIDTH = 46;
/** Players need a moment to report the new position after a jump. */
const SETTLE_MS = 900;

export class MusicPage implements Page {
  readonly height = 174;
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly cover: Cover;
  private readonly title = label("bi-heading bi-track");
  private readonly artist = label("bi-meta");
  private readonly source: St.Button;
  private readonly sourceIcon = new St.Icon({ icon_size: 16, y_align: Clutter.ActorAlign.CENTER });
  private readonly sourceName = label("bi-meta");
  private readonly switcher: St.Button;
  private readonly bar: SeekBar;
  private readonly position = label("bi-meta");
  private readonly length = label("bi-meta bi-right");
  private readonly timeline: St.BoxLayout;
  private readonly shuffle: St.Button;
  private readonly loop: St.Button;
  private readonly previous: St.Button;
  private readonly play: St.Button;
  private readonly next: St.Button;
  private track = "";
  private app = "";
  private lengthMs = 0;
  private settledAt = 0;

  constructor(private readonly media: Media, private readonly artwork: Artwork, s: number, hold: (held: boolean) => void) {
    this.cover = new Cover(64 * s, TRAY_RADIUS - COVER_GAP, 26);

    this.source = new St.Button({ style_class: "bi-source", can_focus: true, y_align: Clutter.ActorAlign.START, child: row("bi-source-content", [this.sourceIcon, this.sourceName]) });
    this.source.connect("clicked", () => this.openApp());
    pressable(this.source);
    this.switcher = iconButton("bi-round small", "media-playlist-consecutive-symbolic", "Next player", () => media.switchPlayer(), 14);
    this.switcher.y_align = Clutter.ActorAlign.START;

    const song = row("bi-song-row", [this.cover.actor, lines("bi-song", [this.title, this.artist]), this.source, this.switcher]);

    this.position.width = this.length.width = TIME_WIDTH * s;
    this.bar = new SeekBar((TRAY_WIDTH - 2 * 20 - 2 * TIME_WIDTH) * s, 20 * s, s, {
      hold,
      preview: (fraction) => setText(this.position, formatRemaining(fraction * this.lengthMs)),
      seek: (fraction) => {
        this.settledAt = Date.now() + SETTLE_MS;
        media.seek(fraction * this.lengthMs);
      },
    });
    this.timeline = row("bi-timeline", [this.position, this.bar.actor, this.length]);

    this.shuffle = iconButton("bi-round", "media-playlist-shuffle-symbolic", "Shuffle", () => media.toggleShuffle(), 16);
    this.loop = iconButton("bi-round", "media-playlist-repeat-symbolic", "Repeat", () => media.cycleLoop(), 16);
    this.previous = iconButton("bi-button bi-flat", "media-skip-backward-symbolic", "Previous", () => media.send("Previous"), 18);
    this.play = iconButton("bi-button", "media-playback-start-symbolic", "Play", () => media.send("PlayPause"), 18);
    this.next = iconButton("bi-button bi-flat", "media-skip-forward-symbolic", "Next", () => media.send("Next"), 18);
    const transport = row("bi-buttons", [this.previous, this.play, this.next], { x_expand: true, x_align: Clutter.ActorAlign.CENTER });
    this.shuffle.set({ x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.START });
    this.loop.set({ x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.END });
    // Layers, so the middle stays in the middle whether or not the corners are used.
    const controls = stack([transport, this.shuffle, this.loop], { style_class: "bi-transport", width: (TRAY_WIDTH - 2 * BUTTON_GAP) * s });

    this.parts = [song, this.timeline, controls];
    this.actor = column("bi-music", this.parts, { width: WIDTH * s, height: this.height * s });
  }

  refresh(): void {
    const track = this.media.track;
    const art = track ? this.artwork.art : null;
    this.cover.set(art);
    this.cover.setPlaying(!track || track.playing);
    this.bar.tint(art?.color ?? null);
    setText(this.title, track?.title ?? "Nothing is playing");
    setText(this.artist, track ? track.artist : "Play something in any music app or browser");
    this.refreshSource();

    enable(this.previous, !!track?.canGoPrevious);
    enable(this.play, !!track);
    enable(this.next, !!track?.canGoNext);
    this.shuffle.visible = track?.shuffle != null;
    this.loop.visible = track?.loop != null;
    this.lengthMs = track?.lengthMs ?? 0;
    this.timeline.opacity = this.lengthMs > 0 ? 255 : 90;
    this.bar.setEnabled(!!track?.canSeek && this.lengthMs > 0);
    swapIcon(this.play, track?.playing ? "media-playback-pause-symbolic" : "media-playback-start-symbolic");
    this.play.accessible_name = track?.playing ? "Pause" : "Play";

    const id = track ? `${track.title}\n${track.artist}` : "";
    if (id !== this.track) {
      this.track = id;
      this.settledAt = 0;
      this.bar.set(0);
      setText(this.position, "00:00");
      if (track && this.title.mapped) cascade([this.title, this.artist], { x: 18 });
    }
    setText(this.length, formatRemaining(this.lengthMs));
    if (!track) return;

    setChecked(this.shuffle, track.shuffle === true);
    setChecked(this.loop, track.loop !== null && track.loop !== "None");
    swapIcon(this.loop, track.loop === "Track" ? "media-playlist-repeat-song-symbolic" : "media-playlist-repeat-symbolic");
    if (this.lengthMs > 0) {
      this.media.position((ms) => {
        // The track may have changed while the player was answering.
        if (this.lengthMs <= 0 || this.bar.dragging || Date.now() < this.settledAt) return;
        this.bar.set(ms / this.lengthMs);
        setText(this.position, formatRemaining(Math.min(ms, this.lengthMs)));
      });
    }
  }

  private refreshSource(): void {
    const { source } = this.media;
    this.source.visible = !!source?.name;
    this.switcher.visible = this.media.playerCount > 1;
    if (!source) return;
    const key = `${source.name}\n${source.entry}`;
    if (key === this.app) return;
    this.app = key;
    setText(this.sourceName, source.name);
    this.source.accessible_name = `Open ${source.name}`;
    const app = source.entry ? Shell.AppSystem.get_default().lookup_app(`${source.entry}.desktop`) : null;
    if (app) this.sourceIcon.gicon = app.get_icon();
    else this.sourceIcon.icon_name = "audio-x-generic-symbolic";
  }

  private openApp(): void {
    const entry = this.media.source?.entry;
    if (entry) Shell.AppSystem.get_default().lookup_app(`${entry}.desktop`)?.activate();
  }
}

function enable(button: St.Button, on: boolean): void {
  button.reactive = on;
  button.opacity = on ? 255 : 90;
}
