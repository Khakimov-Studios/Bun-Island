import Gio from "gi://Gio";
import GLib from "gi://GLib";
import GioUnix from "gi://GioUnix";
import System from "system";

import { uuid } from "../../assets/metadata.json";
import { BUS_NAME, INTERFACE, OBJECT_PATH } from "../dbus";
import { fromClaude, fromOpenCode, type AgentEvent, type AgentName } from "../core/agents";
import { fromClaudeStatus } from "../core/limits";
import { CLAUDE_STATUS, CLAUDE_WAIT, HOOK, connect, disconnect, earlierStatusLine, isConnected, skill } from "./claude";
import { Failure, run } from "./commands";
import { OPENCODE_EVENT, OPENCODE_HOOK, OPENCODE_WAIT, plugin } from "./opencode";

const EXTENSIONS = ["org.gnome.Shell.Extensions", "/org/gnome/Shell/Extensions", "org.gnome.Shell.Extensions"] as const;

function dbus(name: string, path: string, iface: string, method: string, args: GLib.Variant | null, timeout = 10_000): unknown[] {
  const answer = Gio.DBus.session.call_sync(name, path, iface, method, args, null, Gio.DBusCallFlags.NONE, timeout, null);
  return answer.recursiveUnpack() as unknown[];
}

/** Started at every login; switches the island on once, so that switching it off later is respected. */
function firstLogin(): void {
  const marker = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_state_dir(), "bun-island", "welcomed"]));
  if (marker.query_exists(null)) return;
  enable(true);
  GLib.mkdir_with_parents(marker.get_parent()!.get_path()!, 0o700);
  marker.replace_contents("", null, false, Gio.FileCreateFlags.NONE, null);
}

function enable(on: boolean): void {
  const [done] = dbus(...EXTENSIONS, on ? "EnableExtension" : "DisableExtension", new GLib.Variant("(s)", [uuid]));
  if (!done) throw new Failure("GNOME does not know the island yet. Log out and back in, then try again.");
}

function read(path: string): string | null {
  try {
    const [, bytes] = Gio.File.new_for_path(path).load_contents(null);
    return new TextDecoder().decode(bytes);
  } catch (e) {
    if (e instanceof GLib.Error && e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) return null;
    throw e;
  }
}

function write(path: string, text: string): void {
  GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
  const bytes = new TextEncoder().encode(text);
  Gio.File.new_for_path(path).replace_contents(bytes, null, false, Gio.FileCreateFlags.NONE, null);
}

type Action = "on" | "off" | "status";

/** Removes a file, and its folder when nothing else is in it. */
function remove(path: string): void {
  if (read(path) === null) return;
  Gio.File.new_for_path(path).delete(null);
  GLib.rmdir(GLib.path_get_dirname(path));
}

function opencode(action: Action): boolean {
  const home = GLib.getenv("OPENCODE_CONFIG_DIR") || GLib.build_filenamev([GLib.get_user_config_dir(), "opencode"]);
  const path = GLib.build_filenamev([home, "plugins", "bun-island.js"]);
  const skillPath = GLib.build_filenamev([home, "skills", "bun-island", "SKILL.md"]);
  if (action === "status") return read(path) !== null;
  if (action === "on") {
    write(path, plugin(System.programPath!));
    write(skillPath, skill(System.programPath!));
  } else {
    remove(path);
    remove(skillPath);
  }
  return action === "on";
}

function claude(action: Action): boolean {
  const home = GLib.getenv("CLAUDE_CONFIG_DIR") || GLib.build_filenamev([GLib.get_home_dir(), ".claude"]);
  const path = GLib.build_filenamev([home, "settings.json"]);
  const skillPath = GLib.build_filenamev([home, "skills", "bun-island", "SKILL.md"]);
  const old = read(path);
  let settings: Record<string, unknown>;
  try {
    settings = JSON.parse(old?.trim() || "{}");
    if (typeof settings !== "object" || settings === null || Array.isArray(settings)) throw new Error("not an object");
    if (action === "status") return isConnected(settings);
    const next = action === "on" ? connect(settings, System.programPath!) : disconnect(settings);
    if (JSON.stringify(next) !== JSON.stringify(settings)) {
      if (old !== null) write(`${path}.before-bun-island`, old);
      write(path, `${JSON.stringify(next, null, 2)}\n`);
    }
  } catch (e) {
    throw new Failure(`Left ${path} as it was: ${(e as Error).message}`);
  }
  if (action === "on") write(skillPath, skill(System.programPath!));
  else remove(skillPath);
  return action === "on";
}

/** Claude Code starts its hooks through a shell, so the first parent that is not one is Claude Code itself. */
function agentPid(): number {
  let pid = "self";
  do {
    pid = /^PPid:\s*(\d+)/m.exec(read(`/proc/${pid}/status`) ?? "")?.[1] ?? "0";
  } while (pid !== "0" && /^(sh|bash|dash|zsh|fish)$/.test((read(`/proc/${pid}/comm`) ?? "").trim()));
  return pid === "1" ? 0 : Number(pid);
}

function readInput(): string {
  const all = Gio.MemoryOutputStream.new_resizable();
  const { CLOSE_SOURCE, CLOSE_TARGET } = Gio.OutputStreamSpliceFlags;
  all.splice(GioUnix.InputStream.new(0, false), CLOSE_SOURCE | CLOSE_TARGET, null);
  return new TextDecoder().decode(all.steal_as_bytes().toArray());
}

/** Run for everything an agent does. */
function tellIsland(event: AgentEvent | null): void {
  if (event) dbus(BUS_NAME, OBJECT_PATH, INTERFACE, "Agent", new GLib.Variant("(s)", [JSON.stringify(event)]), 1000);
}

/**
 * Waits until the Continue button is pressed for this session, and then returns true. Gives up when there is nothing
 * left to go on with, when the agent is gone, or when a newer wait for the same session takes over.
 */
function waitForAnswer(event: AgentEvent): boolean {
  const loop = new GLib.MainLoop(null, false);
  const { session: bus } = Gio.DBus;
  let goOn = false;
  const finish = (answer: boolean) => {
    goOn = answer;
    loop.quit();
  };
  bus.signal_subscribe(BUS_NAME, INTERFACE, "Answer", OBJECT_PATH, event.session, Gio.DBusSignalFlags.NONE, (...args) => finish((args[5].recursiveUnpack() as [string, boolean])[1]));
  const ready = () => {
    try {
      tellIsland({ ...event, kind: "resumable" });
    } catch {
      // the island is switched off for now
    }
  };
  const name = `dev.bunisland.Agent.s${event.session.replace(/[^\w-]/g, "_")}`;
  const flags = Gio.BusNameOwnerFlags.ALLOW_REPLACEMENT | Gio.BusNameOwnerFlags.REPLACE;
  Gio.bus_own_name_on_connection(bus, name, flags, ready, () => finish(false));
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
    if (event.pid && !GLib.file_test(`/proc/${event.pid}`, GLib.FileTest.EXISTS)) finish(false);
    return GLib.SOURCE_CONTINUE;
  });
  loop.run();
  return goOn;
}

/**
 * Claude Code passes this on as an automated notice, not as the user's own words. So Claude goes on with its work, but
 * rightly asks again before a tool call that was refused or cut off; nothing here should talk it out of that.
 */
const GO_ON = "The user paused you and has now pressed the Continue button in Bun Island: carry on with the interrupted task.";

/** Read by the island: see src/services/limits.ts. */
const limitsFile = (agent: string) => GLib.build_filenamev([GLib.get_user_state_dir(), "bun-island", "limits", `${agent}.json`]);

/** Runs as Claude Code's status line, which is told the usage limits. Prints what the earlier status line prints. */
function claudeStatus(hex: string | undefined): void {
  const input = readInput();
  try {
    const limits = fromClaudeStatus(JSON.parse(input), Date.now());
    if (limits) write(limitsFile("claude"), JSON.stringify(limits));
  } catch {
    // not JSON, or nowhere to write: the status line must still show
  }
  const command = earlierStatusLine(hex);
  if (!command) return;
  const flags = Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE;
  const shown = Gio.Subprocess.new(["sh", "-c", command], flags);
  const [, out] = shown.communicate_utf8(input, null);
  if (out) print(out.replace(/\n$/, ""));
}

const fromOpenCodeEnv = () => fromOpenCode(JSON.parse(GLib.getenv(OPENCODE_EVENT) ?? "null"));

try {
  if (System.programArgs[0] === "first-login") firstLogin();
  else if (System.programArgs[0] === CLAUDE_STATUS) claudeStatus(System.programArgs[1]);
  else if (System.programArgs[0] === HOOK) tellIsland(fromClaude(JSON.parse(readInput()), agentPid()));
  else if (System.programArgs[0] === OPENCODE_HOOK) tellIsland(fromOpenCodeEnv());
  else if (System.programArgs[0] === CLAUDE_WAIT || System.programArgs[0] === OPENCODE_WAIT) {
    const event = System.programArgs[0] === CLAUDE_WAIT ? fromClaude(JSON.parse(readInput()), agentPid()) : fromOpenCodeEnv();
    if (event && waitForAnswer(event)) {
      print(GO_ON); // read by Claude Code
      System.exit(2);
    }
  }
  else run(System.programArgs, {
    call(method, signature = "", ...args) {
      try {
        return dbus(BUS_NAME, OBJECT_PATH, INTERFACE, method, new GLib.Variant(`(${signature})` as string, args as never))[0];
      } catch (e) {
        const { message } = e as Error;
        if (/no such object|does not exist|unknown method|unknown interface|unknown object|not provided/i.test(message)) {
          throw new Failure("The island is not running. Switch it on with `bun-island on`. Just installed? Log out and back in first.");
        }
        throw new Failure(message.replace(/^.*?GDBus\.Error:\S+ /, ""));
      }
    },
    enable,
    agent: (name: AgentName, action) => (name === "claude" ? claude(action) : opencode(action)),
    print,
  });
} catch (e) {
  printerr(e instanceof Failure ? e.message : String(e));
  System.exit(1);
}
