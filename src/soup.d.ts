/** The few parts of libsoup 3 used here; @girs/gnome-shell brings no typings for it. */
declare module "gi://Soup?version=3.0" {
  export interface Message {
    status_code: number;
  }
  export interface Session {
    send_and_read_async(
      message: Message,
      priority: number,
      cancellable: import("gi://Gio").default.Cancellable | null,
      done: (session: Session | null, result: import("gi://Gio").default.AsyncResult) => void,
    ): void;
    send_and_read_finish(result: import("gi://Gio").default.AsyncResult): import("gi://GLib").default.Bytes;
  }
  const Soup: {
    Session: new (props: { user_agent: string; timeout: number }) => Session;
    Message: { "new"(method: string, uri: string): Message };
  };
  export default Soup;
}
