/** Shared by the extension (which exports it) and the CLI (which calls it). */
export const BUS_NAME = "org.gnome.Shell";
export const OBJECT_PATH = "/dev/bunisland/Island";
export const INTERFACE = "dev.bunisland.Island";

export const INTERFACE_XML = `<node>
  <interface name="${INTERFACE}">
    <method name="Start"><arg type="s" direction="in" name="title"/><arg type="u" direction="in" name="minutes"/></method>
    <method name="StartNext"/>
    <method name="TogglePause"/>
    <method name="Finish"/>
    <method name="Add"><arg type="s" direction="in" name="title"/><arg type="s" direction="in" name="at"/><arg type="u" direction="in" name="minutes"/></method>
    <method name="Clear"/>
    <method name="Extend"><arg type="i" direction="in" name="minutes"/></method>
    <method name="SetAutoBreak"><arg type="b" direction="in" name="on"/></method>
    <method name="Preview"><arg type="s" direction="in" name="name"/><arg type="b" direction="out" name="shown"/></method>
    <method name="Agent"><arg type="s" direction="in" name="event"/></method>
    <signal name="Answer"><arg type="s" name="session"/><arg type="b" name="goOn"/></signal>
    <method name="Build"><arg type="s" direction="out" name="id"/></method>
    <method name="Status"><arg type="s" direction="out" name="json"/></method>
  </interface>
</node>`;
