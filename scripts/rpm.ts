/** Builds release/bun-island-<version>-1.fc<N>.noarch.rpm. Needs rpmbuild (sudo dnf install rpm-build). */
import { $ } from "bun";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleExtension, root, version } from "./bundle";

const work = await mkdtemp(join(tmpdir(), "bun-island-rpm-"));
try {
  const source = join(work, `bun-island-${version}`);
  await bundleExtension(join(source, "extension"));
  const cli = await Bun.file(join(source, "extension/cli.js")).text();
  await Bun.write(join(source, "bun-island"), `#!/usr/bin/gjs -m\n${cli}`);
  await $`rm ${source}/extension/cli.js`;
  await $`cp ${root}/README.md ${root}/packaging/icon.svg ${root}/packaging/linux/bun-island.desktop ${root}/packaging/linux/bun-island-first-login.desktop ${source}`;
  await $`tar -C ${work} -czf ${work}/bun-island-${version}.tar.gz bun-island-${version}`;
  await $`rpmbuild -bb --quiet --define ${`_topdir ${work}/rpm`} --define ${`_sourcedir ${work}`} --define ${`island_version ${version}`} --define ${"_buildhost bun-island"} ${root}/packaging/linux/bun-island.spec`;
  await $`mkdir -p ${root}/release && find ${work}/rpm/RPMS -name ${"*.rpm"} -exec cp {} ${root}/release/ ${";"}`;
} finally {
  await $`rm -rf ${work}`;
}
console.log(`Built release/ for version ${version}`);
