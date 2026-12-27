import { readFileSync, writeFileSync } from "node:fs";

/** Android and iOS compare a number of their own, and it has to grow with each version. 1.2.3 becomes 10203. */
const path = new URL("../app.json", import.meta.url);
const app = JSON.parse(readFileSync(path, "utf8"));
const [major, minor, patch] = app.expo.version.split(".").map(Number);
const code = major * 10000 + minor * 100 + patch;
if (!Number.isInteger(code) || minor > 99 || patch > 99) throw new Error(`${app.expo.version} is not a version like 1.2.3`);
app.expo.android.versionCode = code;
app.expo.ios.buildNumber = String(code);
writeFileSync(path, JSON.stringify(app, null, 2));
console.log(app.expo.version, code);
