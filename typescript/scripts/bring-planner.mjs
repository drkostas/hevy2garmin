// The gym planner (hevy2garmin/planner) is the package machobrace, which is not on npm. After tsc, this puts its
// built files with their licence into dist/machobrace and points dist/planner.js there, so whoever installs
// hevy2garmin gets the planner too. What machobrace needs has to stand in our own dependencies, in the same versions.
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = (path) => readFileSync(at(path), "utf8");
const from = "node_modules/machobrace", to = "dist/machobrace";

const needs = JSON.parse(read(`${from}/package.json`)).dependencies, ours = JSON.parse(read("package.json")).dependencies;
const wrong = Object.entries(needs).filter(([name, version]) => ours[name] !== version).map(([name, version]) => `"${name}": "${version}"`);
if (wrong.length) throw new Error(`machobrace needs ${wrong.join(", ")} in the dependencies of this package`);

rmSync(at(to), { recursive: true, force: true });
// This package is CommonJS, so the file for `import` needs the ending mjs.
for (const [f, as = f] of [["dist/index.cjs", "index.cjs"], ["dist/index.js", "index.mjs"], ["dist/types", "types"], ["LICENSE"], ["NOTICE.md"]]) cpSync(at(`${from}/${f}`), at(`${to}/${as}`), { recursive: true });
for (const [file, target] of [["dist/planner.js", "./machobrace/index.cjs"], ["dist/planner.d.ts", "./machobrace/types/index"]]) {
  const text = read(file);
  if (!text.includes('"machobrace"')) throw new Error(`${file} does not name machobrace`);
  writeFileSync(at(file), text.replaceAll('"machobrace"', `"${target}"`));
}
