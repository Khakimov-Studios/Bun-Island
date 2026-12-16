import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { fromCodexLog, parseLimits, type LimitAgent, type Limits } from "../core/limits";

/** The last answers of a session, where its newest limits are. */
const TAIL = 65_536;
/** Sessions just started have no limits yet, so a few before them are read too. */
const MAX_LOGS = 6;

export interface AgentLimits {
  /** Whether the agent is on this computer at all. */
  installed: boolean;
  limits: Limits | null;
}

/** Reads the usage limits that Claude Code and Codex leave on disk. Nothing leaves the computer. */
export function readLimits(): Record<LimitAgent, AgentLimits> {
  return { claude: claude(), codex: codex() };
}

/** Written by the status line: see claudeStatus() in src/cli/gjs.ts. */
function claude(): AgentLimits {
  const home = GLib.getenv("CLAUDE_CONFIG_DIR") || GLib.build_filenamev([GLib.get_home_dir(), ".claude"]);
  const saved = text(GLib.build_filenamev([GLib.get_user_state_dir(), "bun-island", "limits", "claude.json"]));
  return { installed: GLib.file_test(home, GLib.FileTest.IS_DIR), limits: saved ? parseLimits(saved) : null };
}

/** Codex writes each session to sessions/YYYY/MM/DD/rollout-….jsonl, with the limits after every answer. */
function codex(): AgentLimits {
  const home = GLib.getenv("CODEX_HOME") || GLib.build_filenamev([GLib.get_home_dir(), ".codex"]);
  if (!GLib.file_test(home, GLib.FileTest.IS_DIR)) return { installed: false, limits: null };
  for (const path of newestLogs(GLib.build_filenamev([home, "sessions"]))) {
    const limits = fromCodexLog(tail(path));
    if (limits) return { installed: true, limits };
  }
  return { installed: true, limits: null };
}

/** Newest first, from the newest days. */
function newestLogs(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    for (const name of children(dir, depth < 3)) {
      if (found.length >= MAX_LOGS) return;
      const path = GLib.build_filenamev([dir, name]);
      if (depth < 3) walk(path, depth + 1);
      else if (name.endsWith(".jsonl")) found.push(path);
    }
  };
  walk(root, 0);
  return found;
}

/** By name, last first; for files, by when they last changed, as several sessions may run in one day. */
function children(dir: string, folders: boolean): string[] {
  const out: { name: string; changed: number }[] = [];
  try {
    const list = Gio.File.new_for_path(dir).enumerate_children("standard::name,standard::type,time::modified", Gio.FileQueryInfoFlags.NONE, null);
    for (let info = list.next_file(null); info; info = list.next_file(null)) {
      const isFolder = info.get_file_type() === Gio.FileType.DIRECTORY;
      if (isFolder === folders) out.push({ name: info.get_name(), changed: info.get_attribute_uint64("time::modified") });
    }
    list.close(null);
  } catch {
    return [];
  }
  return folders ? out.map((c) => c.name).sort().reverse() : out.sort((a, b) => b.changed - a.changed).map((c) => c.name);
}

function text(path: string): string {
  try {
    return new TextDecoder().decode(GLib.file_get_contents(path)[1]);
  } catch {
    return "";
  }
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
    return "";
  }
}
