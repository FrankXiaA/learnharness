import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "dist");
const stat = fs.lstatSync(out, { throwIfNoEntry: false });
if (stat && (!stat.isDirectory() || fs.lstatSync(path.join(out, "data"), { throwIfNoEntry: false }))) {
  throw new Error("Refusing to replace linked output or learner data.");
}
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
const common = { absWorkingDir: root, bundle: true, target: "es2022", minify: true };
await build({ ...common, entryPoints: ["src/main.ts"], outfile: "dist/main.js", format: "esm", platform: "browser" });
await build({ ...common, entryPoints: ["src/backend.ts"], outfile: "dist/backend.cjs", format: "cjs", platform: "node" });
await build({ ...common, entryPoints: ["src/styles.css"], outfile: "dist/styles.css" });
for (const file of ["manifest.json", "README.md", "schedule.md", "LICENSE"]) {
  fs.copyFileSync(path.join(root, file), path.join(out, file));
}
