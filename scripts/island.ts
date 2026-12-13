/** `bun run island …` from the project folder: the installed command line tool. */
import { homedir } from "node:os";
import { join } from "node:path";
import { uuid } from "./bundle";

const cli = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local/share"), "gnome-shell/extensions", uuid, "cli.js");
if (!(await Bun.file(cli).exists())) {
  console.error("Run `bun run setup` first.");
  process.exit(1);
}
process.exit(Bun.spawnSync(["gjs", "-m", cli, ...Bun.argv.slice(2)], { stdio: ["inherit", "inherit", "inherit"] }).exitCode);
