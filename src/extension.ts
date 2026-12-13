import Gio from "gi://Gio";
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";

import type { App } from "./app";

/**
 * GNOME loads this file once per login and never again. The real program is app.js, which is loaded afresh
 * whenever it has changed, so an update only needs the extension switched off and on.
 */
export default class BunIslandExtension extends Extension {
  private app: App | null = null;
  private enabled = false;

  // GNOME waits for this promise.
  override async enable(): Promise<void> {
    this.enabled = true;
    const file = this.dir.get_child("app.js");
    const changed = file.query_info("time::modified,time::modified-usec", Gio.FileQueryInfoFlags.NONE, null);
    const version = `${changed.get_attribute_uint64("time::modified")}.${changed.get_attribute_uint32("time::modified-usec")}`;
    const { App } = (await import(`${file.get_uri()}?v=${version}`)) as typeof import("./app");
    if (!this.enabled || this.app) return; // switched off while loading
    this.app = new App(this.dir);
    try {
      this.app.enable();
    } catch (e) {
      this.disable(); // GNOME does not call it for an extension that failed to start
      throw e;
    }
  }

  // GNOME also calls this when the screen locks; the state file brings the session back on unlock.
  override disable(): void {
    this.enabled = false;
    this.app?.disable();
    this.app = null;
  }
}
