import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Controller } from "../../core/controller";
import { DEFAULT_TITLE } from "../../core/day";
import { endsAt, formatClock, formatRemaining, progress, remainingMs } from "../../core/session";
import { ACCENTS } from "../../core/settings";
import { cascade, pressable, swapIcon } from "../motion";
import { Ring } from "../ring";
import { Bar, CENTRED, TRAY_WIDTH, WIDTH, column, iconButton, label, lines, row, setText, stack, type Page } from "../widgets";

/** The tray is a capsule of 72, with 2 above and 8 below. */
const IDLE = 82;
/** A running session adds a second row: gap 4, buttons of 40, gap 16. */
const RUNNING = 142;

export class FocusPage implements Page {
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly ring: Ring;
  private readonly number = label("bi-ring-number", CENTRED);
  private readonly status = label("bi-meta");
  private readonly dot = new St.Widget({ style_class: "bi-dot", y_align: Clutter.ActorAlign.CENTER });
  private readonly heading = label("bi-heading");
  private readonly bar: Bar;
  private readonly left = label("bi-meta", { x_expand: true });
  private readonly nextUp = label("bi-meta");
  private readonly play: St.Button;
  private readonly done: St.Button;
  /** Only there while a session runs. */
  private readonly sessionRow: St.BoxLayout;
  private hasSession = false;

  constructor(private readonly controller: Controller, s: number, private readonly onResize: () => void) {
    this.ring = new Ring(56 * s, 4.5 * s);
    this.bar = new Bar((TRAY_WIDTH - 2 * (16 + 40 + 16)) * s, "bi-bar bi-session-bar");
    this.play = iconButton("bi-button", "media-playback-start-symbolic", "Start", () => (controller.state.session ? controller.togglePause() : controller.startNext()), 20);
    this.done = iconButton("bi-button bi-button-done", "object-select-symbolic", "Finish", () => controller.finish(), 22);
    const adjust = (minutes: number, text: string, name: string) => {
      const button = new St.Button({ style_class: "bi-round bi-adjust", label: text, can_focus: true, accessible_name: name, y_align: Clutter.ActorAlign.CENTER });
      button.connect("clicked", () => controller.extend(minutes));
      pressable(button);
      return button;
    };

    const dial = stack([this.ring.actor, this.number], { y_align: Clutter.ActorAlign.CENTER });
    const text = lines("bi-focus-text", [row("bi-status-row", [this.status, this.dot]), this.heading]);
    const buttons = row("bi-buttons", [this.play, this.done]);
    this.sessionRow = row(
      "bi-focus-row",
      [adjust(-5, "−5", "5 minutes less"), lines("", [this.bar.actor, row("bi-meta-row", [this.left, this.nextUp])]), adjust(5, "+5", "5 minutes more")],
      { visible: false },
    );

    this.actor = column("bi-page", [row("bi-focus-top", [dial, text, buttons]), this.sessionRow], { width: WIDTH * s });
    this.parts = [dial, text, buttons, this.sessionRow];
  }

  get height(): number {
    return this.hasSession ? RUNNING : IDLE;
  }

  appear(): void {
    this.ring.sweep();
  }

  refresh(): void {
    const now = Date.now();
    const { session } = this.controller.state;
    const next = this.controller.next;
    const paused = !!session && session.pausedAt !== null;
    const resting = session?.kind === "break";
    const running = !!session && !paused;

    const color = resting ? ACCENTS.green : ACCENTS[this.controller.settings.accent];
    this.bar.tint(color);

    if (session) {
      const left = remainingMs(session, now);
      const done = progress(session, now);
      this.ring.set(1 - done, paused, color);
      this.bar.set(done);
      setText(this.number, String(Math.ceil(left / 60_000)));
      setText(this.status, paused ? "Paused" : resting ? "Break" : "Focus");
      setText(this.heading, session.title);
      setText(this.left, `${formatRemaining(left)} left${paused ? "" : ` · ends ${formatClock(endsAt(session, now))}`}`);
      setText(this.nextUp, next ? `Next: ${next.title} ${next.at ?? `· ${next.minutes} min`}` : "");
    } else {
      const minutes = next?.minutes ?? this.controller.settings.focusMinutes;
      this.ring.set(0, false, color);
      this.bar.set(0);
      setText(this.number, String(minutes));
      setText(this.status, next ? `Up next${next.at ? ` · ${next.at}` : ""}` : "Ready");
      setText(this.heading, next?.title ?? DEFAULT_TITLE);
    }
    this.dot.visible = running;
    this.done.visible = !!session;
    if (!!session !== this.hasSession) {
      this.hasSession = this.sessionRow.visible = !!session;
      if (session && this.actor.mapped) cascade([this.sessionRow], { y: 14 }, 80);
      this.onResize();
    }
    swapIcon(this.play, running ? "media-playback-pause-symbolic" : "media-playback-start-symbolic");
    this.play.accessible_name = running ? "Pause" : "Start";
  }
}
