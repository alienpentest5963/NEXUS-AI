import { spawnSync } from "node:child_process";
import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const webDirectory = fileURLToPath(new URL("../../web/", import.meta.url));
const source = fileURLToPath(new URL("../../web/out/", import.meta.url));
const destination = fileURLToPath(new URL("./dist/", import.meta.url));
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

const build = spawnSync(npmCommand, ["run", "build:static"], {
  cwd: webDirectory,
  stdio: "inherit",
  env: process.env,
});

if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
await cp(source, destination, { recursive: true });
console.log(`Copied static frontend from ${source} to ${destination}`);

for (const file of ["startup.html", "startup.webp"]) {
  await cp(new URL(file, import.meta.url), new URL(`./dist/${file}`, import.meta.url));
}
