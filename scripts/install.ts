import { $ } from "bun";
import { homedir } from "node:os";
import { join } from "node:path";
import { bundleExtension, root, uuid } from "./bundle";

const dist = join(root, "dist");
const build = await bundleExtension(dist);
const target = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local/share"), "gnome-shell/extensions", uuid);
await $`mkdir -p ${target} && cp -r ${dist}/. ${target} && rm -rf ${dist}`;

// `gnome-extensions enable` refuses extensions the running shell has not seen yet, so set the list directly.
const current = (await $`gsettings get org.gnome.shell enabled-extensions`.text()).trim();
if (!current.includes(`'${uuid}'`)) {
  const list = current.startsWith("@as") ? `['${uuid}']` : current.replace(/\]$/, `, '${uuid}']`);
  await $`gsettings set org.gnome.shell enabled-extensions ${list}`;
}
// Switching it off puts it on a second list, which wins over the first.
const off = (await $`gsettings get org.gnome.shell disabled-extensions`.text()).trim();
if (off.includes(`'${uuid}'`)) {
  const rest = [...off.matchAll(/'([^']*)'/g)].map((m) => m[1]!).filter((id) => id !== uuid);
  await $`gsettings set org.gnome.shell disabled-extensions ${`[${rest.map((id) => `'${id}'`).join(", ")}]`}`;
}
console.log(`Installed to ${target}`);

// The running extension picks up the new app.js when it is switched off and on.
await $`gnome-extensions disable ${uuid}`.nothrow().quiet();
await Bun.sleep(700);
await $`gnome-extensions enable ${uuid}`.nothrow().quiet();
let running = "";
for (let i = 0; i < 20 && !running.includes(build); i++) {
  await Bun.sleep(200);
  running = await $`busctl --user call org.gnome.Shell /dev/bunisland/Island dev.bunisland.Island Build`.nothrow().quiet().text();
}
console.log(running.includes(build) ? "Running now." : "Log out and back in once to load it.");
