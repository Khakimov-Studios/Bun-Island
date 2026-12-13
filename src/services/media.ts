import Gio from "gi://Gio";
import GLib from "gi://GLib";

const PREFIX = "org.mpris.MediaPlayer2.";
const PATH = "/org/mpris/MediaPlayer2";
const PLAYER = "org.mpris.MediaPlayer2.Player";
const LOOPS = ["None", "Playlist", "Track"] as const;
/** Live streams claim to last for ever; nothing real is longer than this. */
const ENDLESS_MS = 100 * 3_600_000;
type Loop = (typeof LOOPS)[number];

export interface Track {
  title: string;
  artist: string;
  artUrl: string;
  lengthMs: number;
  playing: boolean;
  canGoNext: boolean;
  canGoPrevious: boolean;
  canSeek: boolean;
  /** null when the player does not offer it. */
  shuffle: boolean | null;
  loop: Loop | null;
}

/** The program behind a track. */
export interface Source {
  name: string;
  /** Desktop id without ".desktop"; may be empty. */
  entry: string;
}

/** Follows every MPRIS player on the session bus (Spotify, browsers, VLC…) and exposes the most relevant one. */
export class Media {
  private readonly players = new Map<string, Gio.DBusProxy>();
  private readonly cancellable = new Gio.Cancellable();
  private readonly watchId: number;
  private readonly sources = new Map<string, Source>();
  private current: string | null = null;
  /** Picked by hand: stays, even while paused, until another player starts. */
  private pinned: string | null = null;

  constructor(private readonly changed: () => void) {
    this.watchId = Gio.DBus.session.signal_subscribe(
      "org.freedesktop.DBus", "org.freedesktop.DBus", "NameOwnerChanged", "/org/freedesktop/DBus",
      PREFIX.slice(0, -1), Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE,
      (_c, _s, _p, _i, _n, params) => {
        const [name, , owner] = params.deepUnpack() as [string, string, string];
        this.players.delete(name);
        this.sources.delete(name);
        if (this.pinned === name) this.pinned = null;
        if (owner) this.add(name);
        else this.update();
      },
    );
    Gio.DBus.session.call(
      "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames", null, null,
      Gio.DBusCallFlags.NONE, -1, this.cancellable,
      (bus, result) => {
        try {
          const [names] = bus!.call_finish(result).deepUnpack() as [string[]];
          for (const name of names) if (name.startsWith(PREFIX)) this.add(name);
        } catch (e) {
          this.report(e);
        }
      },
    );
  }

  destroy(): void {
    this.cancellable.cancel();
    Gio.DBus.session.signal_unsubscribe(this.watchId);
    this.players.clear();
  }

  get track(): Track | null {
    const p = this.proxy;
    if (!p) return null;
    const metadata = p.get_cached_property("Metadata");
    const read = (key: string): unknown => metadata?.lookup_value(key, null)?.recursiveUnpack();
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    const artists = read("xesam:artist");
    const title = text(read("xesam:title"));
    const lengthMs = micros(metadata?.lookup_value("mpris:length", null));
    const shuffle = p.get_cached_property("Shuffle")?.unpack();
    const loop = p.get_cached_property("LoopStatus")?.unpack() as Loop;
    if (!title) return null;
    return {
      title,
      artist: Array.isArray(artists) ? artists.filter((a) => typeof a === "string").join(", ") : text(artists),
      artUrl: text(read("mpris:artUrl")),
      lengthMs: lengthMs < ENDLESS_MS ? Math.max(0, lengthMs) : 0,
      playing: status(p) === "Playing",
      canGoNext: p.get_cached_property("CanGoNext")?.unpack() !== false,
      canGoPrevious: p.get_cached_property("CanGoPrevious")?.unpack() !== false,
      canSeek: p.get_cached_property("CanSeek")?.unpack() === true,
      shuffle: typeof shuffle === "boolean" ? shuffle : null,
      loop: LOOPS.includes(loop) ? loop : null,
    };
  }

  get playing(): boolean {
    return !!this.track?.playing;
  }

  get source(): Source | null {
    return (this.current && this.sources.get(this.current)) || null;
  }

  get playerCount(): number {
    return this.players.size;
  }

  /** Moves on to the next open player. */
  switchPlayer(): void {
    const names = [...this.players.keys()];
    if (names.length < 2) return;
    this.pinned = this.current = names[(names.indexOf(this.current ?? "") + 1) % names.length]!;
    this.changed();
  }

  seek(ms: number): void {
    const p = this.proxy;
    if (!p) return;
    const id = p.get_cached_property("Metadata")?.lookup_value("mpris:trackid", null)?.unpack();
    const to = Math.round(ms * 1000);
    if (typeof id === "string" && GLib.Variant.is_object_path(id)) {
      this.send("SetPosition", new GLib.Variant("(ox)", [id, to]));
    } else {
      // Without a track id only relative jumps are possible.
      this.position((now) => this.send("Seek", new GLib.Variant("(x)", [to - Math.round(now * 1000)])));
    }
  }

  toggleShuffle(): void {
    const { track } = this;
    if (track && track.shuffle !== null) this.write("Shuffle", new GLib.Variant("b", !track.shuffle));
  }

  /** Off → whole list → one song → off. */
  cycleLoop(): void {
    const loop = this.track?.loop;
    if (loop) this.write("LoopStatus", new GLib.Variant("s", LOOPS[(LOOPS.indexOf(loop) + 1) % LOOPS.length]!));
  }

  private write(property: string, value: GLib.Variant): void {
    if (!this.current) return;
    Gio.DBus.session.call(
      this.current, PATH, "org.freedesktop.DBus.Properties", "Set", new GLib.Variant("(ssv)", [PLAYER, property, value]), null,
      Gio.DBusCallFlags.NONE, -1, this.cancellable,
      (bus, result) => {
        try {
          bus!.call_finish(result);
        } catch (e) {
          this.report(e);
        }
      },
    );
  }

  send(method: "PlayPause" | "Next" | "Previous" | "SetPosition" | "Seek", args: GLib.Variant | null = null): void {
    this.proxy?.call(method, args, Gio.DBusCallFlags.NONE, -1, this.cancellable, (p, result) => {
      try {
        p!.call_finish(result);
      } catch (e) {
        this.report(e);
      }
    });
  }

  /** Players do not announce position changes, so it has to be asked for. */
  position(done: (ms: number) => void): void {
    const name = this.current;
    if (!name) return;
    Gio.DBus.session.call(
      name, PATH, "org.freedesktop.DBus.Properties", "Get", new GLib.Variant("(ss)", [PLAYER, "Position"]), null,
      Gio.DBusCallFlags.NONE, 1000, this.cancellable,
      (bus, result) => {
        try {
          const ms = micros(bus!.call_finish(result).get_child_value(0).get_variant());
          if (name === this.current) done(ms);
        } catch {
          // Position is optional in practice; the bar simply stays where it is.
        }
      },
    );
  }

  private get proxy(): Gio.DBusProxy | null {
    return this.current ? (this.players.get(this.current) ?? null) : null;
  }

  private add(name: string): void {
    Gio.DBusProxy.new(
      Gio.DBus.session, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, name, PATH, PLAYER, this.cancellable,
      (_source, result) => {
        try {
          const proxy = Gio.DBusProxy.new_finish(result);
          if (!proxy.g_name_owner) return; // quit while we were connecting
          this.players.set(name, proxy);
          let wasPlaying = status(proxy) === "Playing";
          proxy.connect("g-properties-changed", () => {
            if (this.players.get(name) !== proxy) return;
            const playing = status(proxy) === "Playing";
            if (playing && !wasPlaying && this.pinned !== name) this.pinned = null;
            wasPlaying = playing;
            this.update();
          });
          this.identify(name);
          this.update();
        } catch (e) {
          this.report(e);
        }
      },
    );
  }

  private identify(name: string): void {
    Gio.DBus.session.call(
      name, PATH, "org.freedesktop.DBus.Properties", "GetAll", new GLib.Variant("(s)", ["org.mpris.MediaPlayer2"]), null,
      Gio.DBusCallFlags.NONE, -1, this.cancellable,
      (bus, result) => {
        try {
          const [all] = bus!.call_finish(result).recursiveUnpack() as [Record<string, unknown>];
          if (!this.players.has(name)) return;
          this.sources.set(name, { name: String(all.Identity ?? ""), entry: String(all.DesktopEntry ?? "") });
          this.changed();
        } catch (e) {
          this.report(e);
        }
      },
    );
  }

  /** Stay with the current player unless another one is playing and this one is not. */
  private update(): void {
    const mine = this.proxy;
    if (!mine || (status(mine) !== "Playing" && this.pinned !== this.current)) {
      const playing = [...this.players].find(([, p]) => status(p) === "Playing");
      this.current = playing?.[0] ?? (mine ? this.current : ([...this.players.keys()][0] ?? null));
    }
    this.changed();
  }

  private report(e: unknown): void {
    if (!this.cancellable.is_cancelled()) console.warn("bun-island: media:", e);
  }
}

/** Microseconds as milliseconds. Read as text: a live stream reports a length too big for a JavaScript number, and GNOME logs each attempt. */
function micros(value: GLib.Variant | null | undefined): number {
  return Number(value?.print(false) ?? 0) / 1000 || 0;
}

function status(p: Gio.DBusProxy): string {
  return String(p.get_cached_property("PlaybackStatus")?.unpack() ?? "");
}
