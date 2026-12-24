import { mkdirSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { SCHEMA_STATEMENTS } from "../../lib/schema";
import { DB_PASSWORD, DB_URL, PICTURES } from "./shared";

/**
 * Every page by day and by night, on a wide screen and on a phone, with workouts that are hard to
 * draw (#921): one that failed, one on its way, one that waits, one without any weight, one with a
 * long name, one with many exercises and one whose sets nobody kept.
 *
 * A page passes when it answers, shows its title, logs no error, and nothing on it is wider than the
 * screen. How it looks is for a person, so each page is saved as a picture, and CI keeps them.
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
  { id: "e2e-look-long", title: LONG, at: day(-5), exercises: [lift("Deadlift (Barbell)", 60, 120, 140, 150)] },
  { id: "e2e-look-failed", title: "Leg day", at: day(-3), exercises: [lift("Squat (Barbell)", 50, 100, 110), lift("Leg Press", 80, 160, 180)] },
  { id: "e2e-look-moving", title: "Pull day", at: day(-1), exercises: [lift("Barbell Row", 40, 60, 70), lift("Biceps Curl", 8, 14, 16)] },
  { id: "e2e-look-waits", title: "Evening run and core", at: day(0, 1), exercises: [{ title: "Running", sets: [{ type: "normal", distance_meters: 5200, duration_seconds: 1710 }] }] },
];
const ROUTINES = ["Push", "Pull", "Legs", LONG, "Core"].map((title, i) => ({ id: `e2e-look-r${i}`, title }));
const IDS = WORKOUTS.map((w) => w.id);
const ROUTINE_IDS = ROUTINES.map((r) => r.id);

const PAGES: Array<{ name: string; path: string; phoneOnly?: boolean; act?: (page: Page) => Promise<void> }> = [
  { name: "start", path: "/dashboard" },
  { name: "menu", path: "/dashboard", phoneOnly: true, act: (page) => press(page, "Open the menu", "Menu") },
  { name: "workouts", path: "/workouts" },
  { name: "workout", path: "/workouts/e2e-look-push" },
  { name: "workout-without-weights", path: "/workouts/e2e-look-body" },
  { name: "workout-many", path: "/workouts/e2e-look-many" },
  { name: "workout-long-name", path: "/workouts/e2e-look-long" },
  { name: "workout-without-sets", path: "/workouts/e2e-look-plain" },
  { name: "workout-failed", path: "/workouts/e2e-look-failed" },
  { name: "workout-on-its-way", path: "/workouts/e2e-look-moving" },
  { name: "workout-waits", path: "/workouts/e2e-look-waits" },
  { name: "routines", path: "/routines" },
  { name: "routine-open", path: "/routines", act: (page) => press(page, "Change Push", "Push") },
  { name: "exercises", path: "/mappings" },
  { name: "settings", path: "/settings" },
  { name: "connect", path: "/setup" },
];

/** Press a button that opens a box. Until React is there a press does nothing, so it is pressed again. */
async function press(page: Page, button: string, dialog: string): Promise<void> {
  await expect(async () => {
    await page.getByRole("button", { name: button, exact: true }).click({ timeout: 1_000 });
    await expect(page.getByRole("dialog", { name: dialog, exact: true })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

let sql: ReturnType<typeof postgres>;
let configBefore: Array<{ key: string; value: string }> = [];
let platforms: string[] = [];
const KEYS = ["user_profile", "auto_sync", "sync_window", "display_units"];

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

/** The words of what sticks out at the right of the screen. A box that scrolls by itself may hold more. */
const tooWide = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: Element | null): boolean => {
      for (let up = el; up && up !== document.body; up = up.parentElement) {
        if (["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(up).overflowX)) return true;
      }
      return false;
    };
    const out = Array.from(document.querySelectorAll("body *"))
      .filter((el) => !(el instanceof SVGElement) && (el.textContent ?? "").trim() && el.children.length === 0)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && (r.right > width + 1 || r.left < -1) && !scrolls(el.parentElement);
      })
      .map((el) => (el.textContent ?? "").trim().slice(0, 40));
    return document.documentElement.scrollWidth > width ? [`the page is ${document.documentElement.scrollWidth} px wide`, ...out] : out;
  });

const SCREENS = [
  { size: "wide", width: 1440, height: 900 },
  { size: "phone", width: 390, height: 844 },
] as const;

for (const { size, width, height } of SCREENS) {
  for (const light of ["day", "night"] as const) {
    test(`every page on a ${size} screen by ${light}`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
      page.on("console", (m) => {
        // The refused calls to /api are meant.
        if (m.type() === "error" && !/Failed to load resource|ERR_FAILED/.test(m.text())) errors.push(m.text().slice(0, 200));
      });
      await page.emulateMedia({ colorScheme: light === "day" ? "light" : "dark", reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      await page.route("**/api/**", (route) => route.abort());

      const save = (name: string, fullPage = true) => page.screenshot({ path: `${PICTURES}/${name}-${size}-${light}.png`, fullPage });
      await page.goto("/login");
      await expect(page.locator("h1").first()).toBeVisible();
      expect.soft(await tooWide(page), "login").toEqual([]);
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
          await save(p.name, !p.act);
        });
      }
      expect.soft(errors, "errors on the pages").toEqual([]);
    });
  }
}
