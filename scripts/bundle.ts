import { $, type BuildConfig } from "bun";
import { join } from "node:path";
import metadata from "../assets/metadata.json";

export const root = join(import.meta.dir, "..");
export const { uuid } = metadata;
export const version = metadata["version-name"];

/** Puts the finished GNOME extension, with its command line tool, into a folder. Returns the id of this build. */
export async function bundleExtension(folder: string): Promise<string> {
  const id = `${version} ${Date.now()}`;
  await $`rm -rf ${folder} && mkdir -p ${folder}`;
  const options = {
    define: { BUILD_ID: JSON.stringify(id) },
    outdir: folder,
    format: "esm",
    target: "browser",
    external: ["gi://*", "resource://*", "cairo", "system"], // provided by GNOME at runtime
  } satisfies Partial<BuildConfig>;
  await Bun.build({ ...options, entrypoints: [join(root, "src/extension.ts"), join(root, "src/app.ts")] });
  await Bun.build({ ...options, entrypoints: [join(root, "src/cli/gjs.ts")], naming: "cli.js" });
  await $`cp ${root}/assets/metadata.json ${root}/assets/stylesheet.css ${root}/assets/headphones.png ${root}/assets/ai-symbolic.svg ${root}/assets/limits-symbolic.svg ${folder}`;
  return id;
}
