import { mkdirSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { SCHEMA_STATEMENTS } from "../../lib/schema";
import { SCREENS, errorsOf, faintWords, tooWide } from "../look";
import { DB_PASSWORD, DB_URL, PICTURES } from "./shared";

/**
 * Every page by day and by night, on a wide screen and on a phone, with workouts that are hard to
 * draw (#921): one that failed, one on its way, one that waits, one without any weight, one with a
 * single set, one with a long name, one with many exercises and one whose sets nobody kept. Then the
 * two ends of a history, no workout at all and three hundred.
 *
 * A page passes when it answers, shows its title, logs no error, nothing on it is wider than the
 * screen, and every word can be read on what is behind it. How it looks is for a person, so each page
 * is saved as a picture, and CI keeps them.
 *
 * The page's own calls to /api are refused, so nothing here reaches Hevy, Garmin or GitHub.
 */

const day = (n: number, hour = 17) => {
  const d = new Date();
  d.setUTCHours(hour, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString();
};
const lift = (title: string, ...kg: number[]) => ({ title, sets: kg.map((v, i) => ({ type: i === 0 ? "warmup" : "normal", weight_kg: v, reps: 12 - i })) });

const LONG = "Upper body strength and conditioning with the whole team before work";
const WORKOUTS = [
  { id: "e2e-look-plain", title: "Before the sets were kept", at: day(-20), exercises: null },
  { id: "e2e-look-many", title: "Full body \u2014 everything", at: day(-12), exercises: Array.from({ length: 14 }, (_, i) => lift(`Exercise number ${i + 1} with a long name (Dumbbell)`, 10 + i, 20 + i * 4, 24 + i * 5)) },
  { id: "e2e-look-push", title: "Push day", at: day(-9), exercises: [lift("Bench Press (Barbell)", 40, 80, 85, 87.5), lift("Shoulder Press (Dumbbell)", 14, 22, 24), lift("Triceps Pushdown", 20, 32, 35)] },
  { id: "e2e-look-body", title: "Bars and planks", at: day(-7), exercises: [{ title: "Pull Up", sets: [{ type: "normal", reps: 11 }, { type: "normal", reps: 8 }] }, { title: "Plank", sets: [{ type: "normal", duration_seconds: 75 }] }, { title: "Rowing", sets: [{ type: "normal", distance_meters: 2000, duration_seconds: 510 }] }] },
  { id: "e2e-look-one", title: "One set", at: day(-6), exercises: [{ title: "Deadlift (Barbell)", sets: [{ type: "normal", weight_kg: 140, reps: 5 }] }] },
  { id: "e2e-look-long", title: LONG, at: day(-5), exercises: [lift("Deadlift (Barbell)", 60, 120, 140, 150)] },
  { id: "e2e-look-failed", title: "Leg day", at: day(-3), exercises: [lift("Squat (Barbell)", 50, 100, 110), lift("Leg Press", 80, 160, 180)] },
  { id: "e2e-look-moving", title: "Pull day", at: day(-1), exercises: [lift("Barbell Row", 40, 60, 70), lift("Biceps Curl", 8, 14, 16)] },
  { id: "e2e-look-waits", title: "Evening run and core", at: day(0, 1), exercises: [{ title: "Running", sets: [{ type: "normal", distance_meters: 5200, duration_seconds: 1710 }] }] },
];
const ROUTINES = ["Push", "Pull", "Legs", LONG, "Core"].map((title, i) => ({ id: `e2e-look-r${i}`, title }));
/** Three hundred workouts in a little more than a year. The weights grow slowly and are never real ones. */
const MANY = Array.from({ length: 300 }, (_, i) => {
  const names = ["Push day", "Pull day", "Leg day"];
  const kg = Math.round((40 + (i % 3) * 25 + i * 0.12 + ((i * 7) % 11)) * 2) / 2;
  return {
    hevy_id: `e2e-look-h${String(i + 1).padStart(3, "0")}`,
    title: names[i % 3],
    at: day(-Math.round((299 - i) * 1.35) - 1),
    exercises: ["Bench Press (Barbell)", "Barbell Row", "Squat (Barbell)"].slice(0, 1 + (i % 3)).map((title, k) => lift(title, kg / 2, kg + k * 5, kg + k * 5 + 2.5)),
  };
});
const IDS = [...WORKOUTS.map((w) => w.id), ...MANY.map((w) => w.hevy_id)];
const ROUTINE_IDS = ROUTINES.map((r) => r.id);

/** A gym plan and a new one that nobody took yet. The routines in Hevy are switched off, so nothing is written there. */
const PLAN = {
  made: day(-30), never: [], once: [], changes: [], wishes: { workouts: 2, minutes: 60, more: ["biceps"], never: [LONG], steps: { barbell: 2.26796185 } },
  workouts: [["Upper body, bench press and row", "Bench Press", "Bench Press (Barbell)", "Seated Row", "Seated Cable Row - Bar Grip"], ["Legs, squat and seated leg curl", "Squat", "Squat (Barbell)", "Seated Leg Curl", "Seated Leg Curl (Machine)"]].map(([name, a, one, b, two]) => ({
    name, group: name.split(",")[0], lifts: [[a, one], [b, two]].map(([n, title]) => ({ name: n, title, sets: 3, reps: [8, 12], rest: 90, warmup: [[60, 8]] })),
  })),
};

const PAGES: Array<{ name: string; path: string; phoneOnly?: boolean; act?: (page: Page) => Promise<void> }> = [
  { name: "start", path: "/dashboard" },
  { name: "plan", path: "/plan" },
  { name: "plan-new", path: "/plan/new" },
  { name: "plan-questions", path: "/plan/new?answers=1" },
  { name: "sync-now", path: "/dashboard", act: (page) => openBox(page, "Sync now", "Send your workouts to Garmin") },
  { name: "menu", path: "/dashboard", phoneOnly: true, act: (page) => press(page, "Open the menu", "Menu") },
  { name: "workouts", path: "/workouts" },
  { name: "workout", path: "/workouts/e2e-look-push" },
  { name: "workout-without-weights", path: "/workouts/e2e-look-body" },
  { name: "workout-one-set", path: "/workouts/e2e-look-one" },
  { name: "workout-many", path: "/workouts/e2e-look-many" },
  { name: "workout-long-name", path: "/workouts/e2e-look-long" },
  { name: "workout-without-sets", path: "/workouts/e2e-look-plain" },
  { name: "workout-failed", path: "/workouts/e2e-look-failed" },
  { name: "workout-on-its-way", path: "/workouts/e2e-look-moving" },
  { name: "workout-waits", path: "/workouts/e2e-look-waits" },
  { name: "routines", path: "/routines" },
  { name: "routine-open", path: "/routines", act: (page) => openBox(page, "Change Push", "Push") },
  { name: "exercises", path: "/mappings" },
  { name: "settings", path: "/settings" },
  { name: "settings-unfolded", path: "/settings", act: (page) => unfold(page) },
  { name: "connect", path: "/setup" },
];

/** Press a button that opens a box. Until React is there a press does nothing, so it is pressed again. */
async function press(page: Page, button: string, dialog: string): Promise<void> {
  await expect(async () => {
    await page.getByRole("button", { name: button, exact: true }).click({ timeout: 1_000 });
    await expect(page.getByRole("dialog", { name: dialog, exact: true })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/** How far two CSS colours of the form rgb(r, g, b) are apart, from 1 (the same) to 21 (black on white). */
function contrast(a: string, b: string): number {
  const light = (css: string) =>
    (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).reduce((sum, c, i) => {
      const v = c / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Opens a box, whose first button has to stand out from it. By day it was once dark blue on dark blue. */
async function openBox(page: Page, button: string, dialog: string): Promise<void> {
  await press(page, button, dialog);
  const [colour, ground] = await page.locator("dialog[open]").evaluate((box) => [
    getComputedStyle(box.querySelector(".btn")!).backgroundColor,
    getComputedStyle(box).backgroundColor,
  ]);
  expect(contrast(colour, ground), `${colour} on ${ground}`).toBeGreaterThan(3);
}

/** Opens every folded section of a page. */
async function unfold(page: Page): Promise<void> {
  const folded = page.locator("details:not([open]) > summary");
  expect(await folded.count()).toBeGreaterThan(0);
  while (await folded.count()) await folded.first().click();
}

let sql: ReturnType<typeof postgres>;
let configBefore: Array<{ key: string; value: string }> = [];
let platforms: string[] = [];
const KEYS = ["user_profile", "auto_sync", "sync_window", "display_units", "gym_plan", "gym_draft", "gym_hevy", "gym_sports", "workout_sets"];

async function clean() {
  await sql`DELETE FROM synced_workouts WHERE hevy_id = ANY(${IDS})`;
  await sql`DELETE FROM pending_uploads WHERE hevy_id = ANY(${IDS})`;
  await sql`DELETE FROM hevy_workouts WHERE hevy_id = ANY(${IDS})`;
  await sql`DELETE FROM routine_schedules WHERE hevy_routine_id = ANY(${ROUTINE_IDS})`;
  await sql`DELETE FROM synced_routines WHERE hevy_routine_id = ANY(${ROUTINE_IDS})`;
}

test.beforeAll(async () => {
  mkdirSync(PICTURES, { recursive: true });
  sql = postgres(DB_URL, { max: 1, prepare: false, onnotice: () => {} });
  for (const statement of SCHEMA_STATEMENTS) await sql.unsafe(statement);
  await clean();
  configBefore = await sql<{ key: string; value: string }[]>`SELECT key, value::text AS value FROM app_cache WHERE key = ANY(${KEYS})`;
  await sql`DELETE FROM app_cache WHERE key = ANY(${KEYS})`;
  await sql`INSERT INTO app_cache (key, value, updated_at) VALUES ('user_profile', '{"timezone": "Europe/Paris"}'::jsonb, NOW())`;

  // The sets were read a moment ago and Garmin was asked a moment ago, so the page of the plan asks neither.
  for (const [key, value] of Object.entries({ gym_plan: PLAN, gym_draft: { ...PLAN, workouts: PLAN.workouts.toReversed() }, workout_sets: { read_at: new Date().toISOString() }, gym_sports: { at: Date.now(), sessions: [] } })) {
    await sql`INSERT INTO app_cache (key, value, updated_at) VALUES (${key}, ${JSON.stringify(value)}::text::jsonb, NOW())`;
  }
  for (const w of WORKOUTS) {
    if (w.exercises) {
      await sql`INSERT INTO hevy_workouts (hevy_id, title, start_time, exercises, routine_id)
        VALUES (${w.id}, ${w.title}, ${w.at}::timestamptz, ${JSON.stringify(w.exercises)}::text::jsonb, ${w.id === "e2e-look-push" ? ROUTINES[0].id : null})`;
    }
    if (w.id === "e2e-look-failed" || w.id === "e2e-look-moving") {
      const failed = w.id === "e2e-look-failed";
      await sql`INSERT INTO pending_uploads (hevy_id, phase, last_error, created_at, payload)
        VALUES (${w.id}, ${failed ? "failed" : "processing"}, ${failed ? "HTTP 429 Too Many Requests" : null}, ${w.at}::timestamptz,
                ${JSON.stringify({ title: w.title, start_time: w.at, exercises: w.exercises })}::text::jsonb)`;
    } else if (w.id !== "e2e-look-waits") {
      await sql`INSERT INTO synced_workouts (hevy_id, garmin_activity_id, title, synced_at, calories, avg_hr, status)
        VALUES (${w.id}, '18000000042', ${w.title}, ${w.at}::timestamptz, 412, 118, 'success')`;
    }
  }
  for (const [i, r] of ROUTINES.entries()) {
    await sql`INSERT INTO synced_routines (hevy_routine_id, garmin_workout_id, title, synced_at, status)
      VALUES (${r.id}, ${i === 2 ? null : `90000${i}`}, ${r.title}, ${day(-30 + i)}::timestamptz, ${i === 2 ? "failed" : "success"})`;
  }
  await sql`INSERT INTO routine_schedules (hevy_routine_id, schedule_id, scheduled_date)
    VALUES (${ROUTINES[0].id}, 'e2e-1', ${day(2).slice(0, 10)}), (${ROUTINES[0].id}, 'e2e-2', ${day(9).slice(0, 10)}), (${ROUTINES[3].id}, 'e2e-3', ${day(4).slice(0, 10)})`;
  // Placeholders, never a real key or token. They only make the two connections read as connected.
  platforms = (
    await sql<{ platform: string }[]>`
      INSERT INTO platform_credentials (platform, auth_type, credentials, connected_at, status) VALUES
        ('hevy', 'api_key', '{"api_key": "placeholder"}', NOW(), 'active'), ('garmin_tokens', 'oauth', '{"di_token": "placeholder"}', NOW(), 'active')
      ON CONFLICT (platform) DO NOTHING RETURNING platform`
  ).map((r) => r.platform);
});

test.afterAll(async () => {
  if (!sql) return;
  await clean();
  if (platforms.length) await sql`DELETE FROM platform_credentials WHERE platform = ANY(${platforms})`;
  await sql`DELETE FROM app_cache WHERE key = ANY(${KEYS})`;
  for (const c of configBefore) await sql`INSERT INTO app_cache (key, value, updated_at) VALUES (${c.key}, ${c.value}::text::jsonb, NOW())`;
  await sql.end();
});

for (const { size, width, height } of SCREENS) {
  for (const light of ["day", "night"] as const) {
    test(`every page on a ${size} screen by ${light}`, async ({ page }) => {
      const errors = errorsOf(page);
      await page.emulateMedia({ colorScheme: light === "day" ? "light" : "dark", reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      await page.route("**/api/**", (route) => route.abort());

      const save = (name: string, fullPage = true) => page.screenshot({ path: `${PICTURES}/${name}-${size}-${light}.png`, fullPage });
      await page.goto("/login");
      await expect(page.locator("h1").first()).toBeVisible();
      expect.soft(await tooWide(page), "login").toEqual([]);
      expect.soft(await faintWords(page), "every word of login can be read").toEqual([]);
      await save("login");
      const res = await page.request.post("/api/login", { data: { password: DB_PASSWORD } });
      expect(res.status(), "sign in").toBe(200);

      for (const p of PAGES) {
        if (p.phoneOnly && size !== "phone") continue;
        await test.step(p.name, async () => {
          const answer = await page.goto(p.path);
          expect.soft(answer?.status(), `${p.name} status`).toBe(200);
          await expect.soft(page.locator("h1").first(), `${p.name} has a title`).toBeVisible();
          if (p.act) await p.act(page);
          expect.soft(await tooWide(page), `${p.name} fits`).toEqual([]);
          expect.soft(await faintWords(page), `every word of ${p.name} can be read`).toEqual([]);
          await save(p.name, !(await page.locator("dialog[open]").count()));
        });
      }
      expect.soft(errors, "errors on the pages").toEqual([]);
    });
  }
}

// These two stand last, because they take the workouts of the tests above away.
for (const { name, count } of [{ name: "no workout", count: 0 }, { name: "three hundred workouts", count: MANY.length }]) {
  test(`the start page and the list with ${name}`, async ({ page }) => {
    await clean();
    if (count) {
      await sql`INSERT INTO hevy_workouts (hevy_id, title, start_time, exercises)
        SELECT w->>'hevy_id', w->>'title', (w->>'at')::timestamptz, w->'exercises' FROM jsonb_array_elements(${JSON.stringify(MANY)}::text::jsonb) w`;
      await sql`INSERT INTO synced_workouts (hevy_id, garmin_activity_id, title, synced_at, calories, avg_hr, status)
        SELECT w->>'hevy_id', '18000000042', w->>'title', (w->>'at')::timestamptz, 380, 115, 'success' FROM jsonb_array_elements(${JSON.stringify(MANY)}::text::jsonb) w`;
    }
    const errors = errorsOf(page);
    await page.route("**/api/**", (route) => route.abort());
    expect((await page.request.post("/api/login", { data: { password: DB_PASSWORD } })).status(), "sign in").toBe(200);
    for (const { size, width, height } of SCREENS) {
      await page.setViewportSize({ width, height });
      for (const light of ["day", "night"] as const) {
        await page.emulateMedia({ colorScheme: light === "day" ? "light" : "dark", reducedMotion: "reduce" });
        for (const [title, path] of [["start", "/dashboard"], ["workouts", "/workouts"], ["routines", "/routines"]]) {
          const shot = `${title}-with-${count || "no"}-workouts-${size}-${light}`;
          await test.step(shot, async () => {
            expect.soft((await page.goto(path))?.status(), `${shot} status`).toBe(200);
            await expect.soft(page.locator("h1").first(), `${shot} has a title`).toBeVisible();
            expect.soft(await tooWide(page), `${shot} fits`).toEqual([]);
            expect.soft(await faintWords(page), `every word of ${shot} can be read`).toEqual([]);
            await page.screenshot({ path: `${PICTURES}/${shot}.png`, fullPage: true });
          });
        }
      }
    }
    expect.soft(errors, "errors on the pages").toEqual([]);
  });
}
