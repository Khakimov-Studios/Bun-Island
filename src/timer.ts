import GLib from "gi://GLib";

/** One thing to do later. Setting it again replaces what was planned. */
export class Timer {
  private id = 0;

  get pending(): boolean {
    return this.id !== 0;
  }

  set(ms: number, action: () => void): void {
    this.clear();
    this.id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      this.id = 0;
      action();
      return GLib.SOURCE_REMOVE;
    });
  }

  clear(): void {
    if (this.id) GLib.source_remove(this.id);
    this.id = 0;
  }
}
