/**
 * Takes one picture of every screen of the installed app, and one of an error (#902).
 *
 * The unit tests cannot show whether a screen still looks right, so an upgrade of Expo or of the shared
 * components needs a look at the real app. This script answers the app's requests with the example data
 * of pictures-data.ts, taps through the tab bar the way a person does, and writes a picture and the
 * visible texts of each screen to OUT. The texts of two runs can be compared with diff.
 *
 * It needs an emulator with a release build on it, made with EXPO_PUBLIC_API_URL=http://10.0.2.2:3472,
 * which is how an emulator reaches the machine it runs on. A release build refuses plain http unless
 * its manifest allows it (see app-pictures.yml).
 *
 *   OUT=/tmp/pictures node scripts/pictures-on-android.mjs
 */
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { answers } from "./pictures-data.ts";

const OUT = process.env.OUT ?? "app-pictures";
const { name: NAME, android: { package: APP } } = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8")).expo;
mkdirSync(OUT, { recursive: true });

// Each screen, the tab that opens it, and texts that only this screen shows once its data is there.
const SCREENS = [
  ["1-sync", "Sync", ["Sync status", "Garmin connected", "128"]],
  ["2-workouts", "Workouts", ["Marked synced", "Garmin did not accept the file"]],
  ["3-history", "History", ["Total kcal", "Full body"]],
  ["4-mappings", "Mappings", ["438", "Sled Push", "Bench Press (Barbell)"]],
  ["5-settings", "Settings", ["Connections", "Refresh status", "128"]],
];

let broken = false;
const asked = new Set();
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  asked.add(pathname);
  const status = broken ? 500 : pathname in answers ? 200 : 404;
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(status === 200 ? answers[pathname] : { error: "example" }));
});
await new Promise((ready) => server.listen(3472, "127.0.0.1", ready));

// Never the synchronous form, because the server above could not answer the app while adb runs.
const adb = async (args, encoding) =>
  (await promisify(execFile)("adb", args, { timeout: 60_000, maxBuffer: 64 << 20, encoding })).stdout;
const shell = async (command) => (await adb(["shell", command], "utf8")).replaceAll("\r", "");
const picture = async (name) => writeFileSync(`${OUT}/${name}.png`, await adb(["exec-out", "screencap", "-p"], "buffer"));

/** What is on the screen, as Android's accessibility tree. Empty while something still moves. */
async function screen() {
  try {
    await shell("uiautomator dump /sdcard/screen.xml");
    return await shell("cat /sdcard/screen.xml");
  } catch {
    return "";
  }
}
const plain = (s) => s.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&#10;", " ").replaceAll("&amp;", "&");
const nodes = (xml) =>
  (xml.match(/<node [^>]*>/g) ?? []).map((n) => {
    const value = (name) => plain(new RegExp(` ${name}="([^"]*)"`).exec(n)?.[1] ?? "");
    const [x1, y1, x2, y2] = value("bounds").match(/\d+/g).map(Number);
    return { id: value("resource-id"), text: value("text") || value("content-desc"), x: (x1 + x2) >> 1, y: (y1 + y2) >> 1 };
  });
const texts = (xml) => nodes(xml).map((n) => n.text).filter(Boolean);
const tap = ({ x, y }) => shell(`input tap ${x} ${y}`);

async function until(what, seconds, check) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(1000)) {
    const found = await check();
    if (found) return found;
  }
  await picture("failed");
  writeFileSync(`${OUT}/failed.xml`, await screen());
  writeFileSync(`${OUT}/failed-log.txt`, await shell("logcat -d -s ReactNativeJS:V AndroidRuntime:E ActivityManager:I ActivityTaskManager:I | tail -300"));
  throw new Error(`${what} was not there after ${seconds} seconds. The app asked for ${[...asked].join(", ") || "nothing"}`);
}

/** Waits until the screen shows every text and two looks in a row are the same, then keeps it. */
async function keep(name, expected) {
  let last = "";
  const xml = await until(`${name} with ${expected.join(", ")}`, 120, async () => {
    const now = await front();
    // A style can turn a label into capitals, so the case does not count.
    const all = texts(now).join("\n").toLowerCase();
    const ready = now !== "" && now === last && expected.every((t) => all.includes(t.toLowerCase()));
    last = now;
    return ready && now;
  });
  await picture(name);
  writeFileSync(`${OUT}/${name}.txt`, `${texts(xml).join("\n")}\n`);
  console.log(`${name}: ${texts(xml).length} texts`);
}

/** Names the activity, because Android does not find an Expo app's by the package alone. */
async function start() {
  const said = (await shell(`am start -W -n ${APP}/.MainActivity 2>&1`)).replaceAll("\n", " ");
  if (said.includes("Error")) throw new Error(`the app did not start. ${said}`);
  return said;
}
/**
 * The screen once the app is on it. A fresh emulator is slow, and its home screen can stop answering
 * and cover the app with a message. That one is closed, because it would come back after "Wait".
 */
async function front() {
  const xml = await screen();
  const all = nodes(xml);
  const press = (id) => all.find((n) => n.id === `android:id/${id}`);
  const stuck = press("alertTitle")?.text;
  if (stuck && press("aerr_wait")) {
    console.log(stuck);
    await tap(press(stuck.startsWith(NAME) ? "aerr_wait" : "aerr_close"));
  } else if (xml && !xml.includes(`package="${APP}"`)) console.log(`the app is not in front, start again. ${await start()}`);
  else return xml;
  return "";
}
const demo = (command) => shell(`am broadcast -a com.android.systemui.demo -e command ${command}`);

// The same status bar in every picture.
await shell("settings put global sysui_demo_allowed 1");
for (const c of ["enter", "clock -e hhmm 1000", "battery -e level 100 -e plugged false", "network -e wifi show -e level 4 -e mobile hide", "notifications -e visible false"]) await demo(c);

await shell(`am force-stop ${APP}`);
await start();
for (const [name, tab, expected] of SCREENS) {
  // A screen can repeat the name of its tab in a title, and the tab bar is the lowest place it stands.
  const button = await until(`the tab ${tab}`, 180, async () =>
    nodes(await front()).filter((n) => n.text === tab || n.text.startsWith(`${tab},`)).sort((a, b) => b.y - a.y)[0]);
  await tap(button);
  await keep(name, expected);
}

broken = true;
await shell(`am force-stop ${APP}`);
await start();
await keep("6-error", ["HTTP 500"]);

const never = Object.keys(answers).filter((path) => !asked.has(path));
if (never.length) throw new Error(`the app never asked for ${never.join(", ")}`);
await demo("exit");
server.close();
