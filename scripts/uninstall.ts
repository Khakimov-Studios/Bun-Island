import { $ } from "bun";
import { homedir } from "node:os";
import { join } from "node:path";
import { uuid } from "../assets/metadata.json";

await $`gnome-extensions disable ${uuid}`.nothrow().quiet();
const data = process.env.XDG_DATA_HOME ?? join(homedir(), ".local/share");
const cache = process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache");
const state = process.env.XDG_STATE_HOME ?? join(homedir(), ".local/state");
// Without "welcomed", the package switches the island on again at the next login, should it be installed later.
await $`rm -f ${join(state, "bun-island/welcomed")}`;
await $`rm -rf ${join(data, "gnome-shell/extensions", uuid)} ${join(cache, "bun-island")}`;
console.log("Removed Bun Island. Your plan and settings are still in ~/.local/state/bun-island.");
