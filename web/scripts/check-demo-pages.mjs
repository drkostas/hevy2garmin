// Reads the result of a build with DEMO_MODE=true and fails when a page of the public demo is not
// stored, or is stored for ever. Stored pages keep the demo cheap (#791), and building them again
// every few hours keeps its sample dates near the current day (#871).
import { readFileSync } from "node:fs";

const PAGES = ["/dashboard", "/workouts", "/routines", "/mappings", "/history", "/settings", "/setup"];
// These two are there only when the build knows the app's credentials from Hevy (#910).
if (process.env.HEVY_OAUTH_CLIENT_ID && process.env.HEVY_OAUTH_CLIENT_SECRET) PAGES.push("/try", "/privacy");
const LONGEST = 86400;

const { routes } = JSON.parse(readFileSync(new URL("../.next/prerender-manifest.json", import.meta.url), "utf8"));
const wrong = [];
for (const page of PAGES) {
  const seconds = routes[page]?.initialRevalidateSeconds;
  const text = !routes[page] ? "not stored" : seconds === false ? "stored for ever" : `built again after ${seconds} s`;
  console.log(`${page}  ${text}`);
  if (!(typeof seconds === "number" && seconds > 0 && seconds <= LONGEST)) wrong.push(page);
}
if (wrong.length) {
  console.error(`The demo's dates would stand still, or its pages would cost a render each visit: ${wrong.join(", ")}`);
  process.exit(1);
}
