import GdkPixbuf from "gi://GdkPixbuf";
import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { vividColor, type Rgb } from "../core/color";

const MAX_BYTES = 10 * 1024 * 1024;
const CHUNK = 256 * 1024;
const SIZE = 256;
const CACHE = GLib.build_filenamev([GLib.get_user_cache_dir(), "bun-island"]);

export interface Art {
  /** A small local copy, safe to use in a stylesheet. */
  uri: string;
  color: Rgb | null;
}

/**
 * Fetches album art, local or https, off the main thread. It is re-encoded as a small PNG in our own cache,
 * so the notch never draws straight from an address another program handed us. Only the latest is kept.
 */
export class Artwork {
  art: Art | null = null;
  private url = "";
  private cancellable = new Gio.Cancellable();
  private file: Gio.File | null = null;
  private serial = 0;

  constructor(private readonly changed: () => void) {
    this.sweep();
  }

  set(url: string): void {
    if (url === this.url) return;
    this.url = url;
    this.cancellable.cancel();
    this.cancellable = new Gio.Cancellable();
    if (url.startsWith("file://") || url.startsWith("https://")) void this.load(url, this.cancellable);
    else this.finish(null, null);
  }

  destroy(): void {
    this.cancellable.cancel();
    this.forget(this.file);
  }

  private async load(url: string, cancellable: Gio.Cancellable): Promise<void> {
    let art: Art | null = null;
    let file: Gio.File | null = null;
    try {
      const source = Gio.File.new_for_uri(url);
      if (url.startsWith("file://")) {
        // Reading something like a pipe would never end.
        const info = await new Promise<Gio.FileInfo>((resolve, reject) =>
          source.query_info_async("standard::type,standard::size", Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, cancellable, (_s, r) => {
            try { resolve(source.query_info_finish(r)); } catch (e) { reject(e); }
          }),
        );
        if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_size() > MAX_BYTES) throw new Error("not a usable image file");
      }
      const stream = await new Promise<Gio.FileInputStream>((resolve, reject) =>
        source.read_async(GLib.PRIORITY_LOW, cancellable, (_s, r) => {
          try { resolve(source.read_finish(r)); } catch (e) { reject(e); }
        }),
      );
      const bytes = await readAll(stream, cancellable);
      const pixbuf = await new Promise<GdkPixbuf.Pixbuf>((resolve, reject) =>
        GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(Gio.MemoryInputStream.new_from_bytes(bytes), SIZE, SIZE, true, cancellable, (_s, r) => {
          try { resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(r)!); } catch (e) { reject(e); }
        }),
      );
      if (cancellable.is_cancelled()) return;

      GLib.mkdir_with_parents(CACHE, 0o700);
      // A new name every time: GNOME caches images by address.
      file = Gio.File.new_for_path(GLib.build_filenamev([CACHE, `cover-${Date.now()}-${this.serial++}.png`]));
      pixbuf.savev(file.get_path()!, "png", [], []);
      const tiny = pixbuf.scale_simple(24, 24, GdkPixbuf.InterpType.BILINEAR)!;
      art = { uri: file.get_uri(), color: vividColor(tiny.get_pixels(), 24, 24, tiny.rowstride, tiny.n_channels) };
    } catch (e) {
      if (!cancellable.is_cancelled()) console.debug(`bun-island: no cover: ${e}`);
    }
    if (cancellable.is_cancelled()) this.forget(file);
    else this.finish(art, file);
  }

  private finish(art: Art | null, file: Gio.File | null): void {
    this.forget(this.file);
    this.file = file;
    this.art = art;
    this.changed();
  }

  /** Removes covers that a crash left behind. */
  private sweep(): void {
    try {
      const dir = Gio.File.new_for_path(CACHE);
      for (const info of dir.enumerate_children("standard::name", Gio.FileQueryInfoFlags.NONE, null)) this.forget(dir.get_child(info.get_name()));
    } catch {
      // Nothing cached yet.
    }
  }

  private forget(file: Gio.File | null): void {
    file?.delete_async(GLib.PRIORITY_LOW, null, null);
  }
}

/** Everything in the stream, which it also closes. Gives up on more than MAX_BYTES: a server may send without end. */
async function readAll(stream: Gio.InputStream, cancellable: Gio.Cancellable): Promise<GLib.Bytes> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const bytes = await new Promise<GLib.Bytes>((resolve, reject) =>
        stream.read_bytes_async(CHUNK, GLib.PRIORITY_LOW, cancellable, (_s, r) => {
          try { resolve(stream.read_bytes_finish(r)); } catch (e) { reject(e); }
        }),
      );
      const chunk = bytes.toArray();
      if (chunk.length === 0) break;
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error("the image is too big");
      chunks.push(chunk);
    }
  } finally {
    stream.close_async(GLib.PRIORITY_LOW, null, null);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return new GLib.Bytes(all);
}
