import Clutter from "gi://Clutter";
import St from "gi://St";

import type { Controller } from "../../core/controller";
import { parseTaskInput } from "../../core/day";
import { formatAmount, formatClock } from "../../core/session";
import { todaysEvents } from "../../services/system";
import { CENTRED, WIDTH, column, iconButton, label, row, setText, stack, type Page } from "../widgets";

const MAX_ROWS = 5;
const ROW = 28;
/** An empty plan is this many rows tall, so its message has room around it. */
const EMPTY_ROWS = 2;
/** Above the tray 2, its padding 10, header 28, gap 8, input 40, gap 16, and 8 below the tray. */
const FRAME = 112;

interface Item {
  time: string;
  title: string;
  detail: string;
  /** Position in the task list; calendar events have none. */
  task: number | null;
}

export class PlanPage implements Page {
  readonly actor: St.BoxLayout;
  readonly parts: Clutter.Actor[];
  private readonly summary = label("bi-meta");
  private readonly list = column("", []);
  private readonly entry: St.Entry;
  private rows = EMPTY_ROWS;
  private shown = "";

  constructor(
    private readonly controller: Controller,
    private readonly s: number,
    private readonly on: {
      /** The number of rows changed. */
      resize(): void;
      /** A task was started from the list. */
      start(): void;
    },
  ) {
    this.entry = new St.Entry({ style_class: "bi-entry", hint_text: "Add a task…  e.g. Weekly report 15:00 45m", can_focus: true });
    this.entry.clutter_text.connect("activate", () => {
      const task = parseTaskInput(this.entry.text, controller.settings.focusMinutes);
      if (!task) return;
      this.entry.text = "";
      controller.add(task.title, task.at ?? "", task.minutes);
    });

    // Only the text itself takes focus on a click; make the padding around it work too.
    this.entry.connect("button-press-event", () => {
      this.input.grab_key_focus();
      return Clutter.EVENT_PROPAGATE;
    });

    this.parts = [row("bi-plan-header", [label("bi-title", { text: "Today", x_expand: true }), this.summary]), this.list, this.entry];
    this.actor = column("bi-plan", this.parts, { width: WIDTH * s });
  }

  get height(): number {
    return FRAME + this.rows * ROW;
  }

  get input(): Clutter.Text {
    return this.entry.clutter_text as unknown as Clutter.Text;
  }

  refresh(): void {
    const { stats, settings } = this.controller.state;
    const goal = settings.dailyGoal * 60_000;
    const focused = goal === 0 ? `${formatAmount(stats.focusMs)} focused` : `${formatAmount(stats.focusMs)} of ${formatAmount(goal)}${stats.focusMs >= goal ? " ✓" : ""}`;
    setText(
      this.summary,
      stats.sessions === 0 ? "No sessions yet" : `${stats.sessions} ${stats.sessions === 1 ? "session" : "sessions"} · ${focused}`,
    );

    const rows = this.collect();
    const key = JSON.stringify(rows);
    if (key === this.shown) return;
    this.shown = key;

    this.list.destroy_all_children();
    const visible = rows.length > MAX_ROWS ? rows.slice(0, MAX_ROWS - 1) : rows;
    for (const item of visible) this.list.add_child(this.build(item));
    const hidden = rows.length - visible.length;
    if (hidden > 0) this.list.add_child(this.note(`+${hidden} more`, 1));
    if (rows.length === 0) this.list.add_child(this.note("Nothing planned. Enjoy, or add something below.", EMPTY_ROWS));

    const count = rows.length === 0 ? EMPTY_ROWS : this.list.get_n_children();
    if (count !== this.rows) {
      this.rows = count;
      this.on.resize();
    }
  }

  /** A message in the exact middle of the space. */
  private note(text: string, rows: number): St.Widget {
    return stack([label("bi-meta", { text, ...CENTRED })], { height: rows * ROW * this.s });
  }

  private collect(): Item[] {
    const tasks: Item[] = this.controller.state.tasks.map((t, i) => ({ time: t.at ?? "", title: t.title, detail: `${t.minutes} min`, task: i }));
    const events: Item[] = todaysEvents(new Date()).map((e) => ({
      time: formatClock(e.start.getTime()),
      title: e.title,
      detail: `until ${formatClock(e.end.getTime())}`,
      task: null,
    }));
    return [...events, ...tasks].sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
  }

  private build({ time, title, detail, task }: Item): St.Widget {
    const box = row(
      "bi-row",
      [label("bi-meta", { text: time || "Any", width: 42 * this.s }), label("bi-row-title", { text: title, x_expand: true }), label("bi-meta", { text: detail })],
      { height: ROW * this.s },
    );
    if (task === null) {
      box.add_child(new St.Icon({ style_class: "bi-row-event", icon_name: "x-office-calendar-symbolic", icon_size: 13 }));
    } else {
      const start = () => {
        this.controller.startTask(task);
        this.on.start();
      };
      box.add_child(iconButton("bi-mini", "media-playback-start-symbolic", `Start ${title}`, start, 11));
      box.add_child(iconButton("bi-mini", "window-close-symbolic", `Remove ${title}`, () => this.controller.removeTask(task), 13));
    }
    return box;
  }
}
