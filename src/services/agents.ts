import Gio from "gi://Gio";
import GLib from "gi://GLib";

import type { Agents } from "../core/agents";

/** An interruption is among the very last things in a conversation. */
const TAIL = 16_384;

/** Notices agents that were killed or interrupted. Called every two seconds; reads only while an agent works. */
export function checkAgents(agents: Agents): void {
  agents.check((pid) => GLib.file_test(`/proc/${pid}`, GLib.FileTest.EXISTS), tail);
}

function tail(path: string): string {
  try {
    const stream = Gio.File.new_for_path(path).read(null);
    try {
      const size = stream.query_info("standard::size", null).get_size();
      stream.seek(Math.max(0, size - TAIL), GLib.SeekType.SET, null);
      return new TextDecoder().decode(stream.read_bytes(TAIL, null).toArray());
    } finally {
      stream.close(null);
    }
  } catch {
    return ""; // not written yet, or cleaned up
  }
}
