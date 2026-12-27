import { mkdirSync } from "node:fs";
import { test, expect, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { SCHEMA_STATEMENTS } from "../../lib/schema";
import { DB_PASSWORD, DB_URL, PICTURES } from "./shared";

/**
 * Times on the pages that render on the server, and the sync log on a phone,
 * in a real browser against real rows (#881).
 *
 * One sync is seeded at 15:30 UTC on Dec 23, 2026. Three zones are in play and
 * each shows that instant differently:
 *
 *   the server's zone, UTC                               Dec 23, 03:30 PM
 *   the browser's zone, America/Anchorage                Dec 23, 06:30 AM
 *   the zone saved in the profile, Pacific/Kiritimati    Dec 24, 05:30 AM
 *
 * With no zone saved a page shows the server's time, as it always did. With a
 * zone saved, each page shows the saved zone's time in every place it shows that
 * sync (#882). The counts are exact, so a place that still uses the server's zone
 * leaves its page one short.
 *
 * At phone width the sync log stays inside its box and no date takes more than
 * two lines (#883).
 *
 * The page's own calls to /api are refused. Nothing here reaches a service
 * outside this machine, and no banner moves the layout between two runs.
 *
 * The two tests do not lean on each other. Each one sets the zone it needs, so
 * the second still runs, and still takes its pictures, when the first fails.
 *
 * The database is the one TEST_DATABASE_URL names. The rows added here are
 * removed at the end and the saved profile is put back as it was. A database
 * that already holds a Hevy or a Garmin connection, or newer sync rows, fails
 * the counts. That is meant: this wants a database kept for tests.
 */

const SYNC = "2026-12-23T15:30:00Z";
const SAVED_ZONE = "Pacific/Kiritimati";

/** The seeded sync as each zone shows it, with the year, without it, and as the weekday and the day alone. */
const SERVER = { short: "Dec 23, 03:30 PM", full: "Dec 23, 2026, 03:30 PM", day: "Dec 23, 2026", week: "Wed 23 Dec" };
const BROWSER = { short: "Dec 23, 06:30 AM", full: "Dec 23, 2026, 06:30 AM" };
const SAVED = { short: "Dec 24, 05:30 AM", full: "Dec 24, 2026, 05:30 AM", day: "Dec 24, 2026", week: "Thu 24 Dec" };

/** How often each page shows the seeded sync, and in which form. */
const PLACES: ReadonlyArray<{ path: string; form: "short" | "full" | "day" | "week"; times: number; where: string; open?: string }> = [
  { path: "/dashboard", form: "week", times: 1, where: "the newest mountain" },
  { path: "/workouts", form: "week", times: 2, where: "the newest tower and its row" },
  { path: "/workouts/e2e-881-push", form: "week", times: 1, where: "the day of the workout" },
  { path: "/workouts/e2e-881-push", form: "full", times: 1, where: "when it was sent" },
  { path: "/routines", form: "full", times: 1, where: "when the routine was sent", open: "Choose a day for Upper body" },
  { path: "/settings", form: "short", times: 1, where: "the newest old sync" },
  { path: "/settings", form: "full", times: 2, where: "the Hevy and the Garmin connection" },
  { path: "/setup", form: "day", times: 2, where: "the Hevy and the Garmin connection" },
];

const WORKOUTS = ["e2e-881-push", "e2e-881-pull"];
const ROUTINES = ["e2e-881-upper"];

let sql: ReturnType<typeof postgres>;
/** The rows this run added, so the end removes those and no others. */
const added = { syncLog: [] as string[], workouts: [] as string[], routines: [] as string[], platforms: [] as string[] };
/** The profile as it was: `null` when there was no row. */
let profileBefore: { value: string } | null = null;

test.beforeAll(async () => {
  mkdirSync(PICTURES, { recursive: true });
  sql = postgres(DB_URL, { max: 1, prepare: false, onnotice: () => {} });
  for (const statement of SCHEMA_STATEMENTS) await sql.unsafe(statement);

  const profile = await sql<{ value: string }[]>`SELECT value::text AS value FROM app_cache WHERE key = 'user_profile'`;
  profileBefore = profile[0] ?? null;

  // Seven runs, oldest first, so the seeded sync is the newest row. The counts are wide ones.
  const log = await sql<{ id: string }[]>`
    INSERT INTO sync_log (time, synced, skipped, failed, trigger) VALUES
      ('2026-12-10T08:15:00Z', 1, 0, 0, 'cron'), ('2026-12-12T19:40:00Z', 3, 0, 0, 'manual'),
      ('2026-12-14T06:05:00Z', 1, 1, 0, 'cron'), ('2026-12-16T21:45:00Z', 2, 0, 1, 'auto'),
      ('2026-12-18T12:00:00Z', 1, 0, 0, 'cron'), ('2026-12-20T23:55:00Z', 12, 3, 0, 'manual'),
      (${SYNC}::timestamptz, 2, 0, 0, 'cron')
    RETURNING id::text AS id`;
  added.syncLog = log.map((r) => r.id);

  const workouts = await sql<{ hevy_id: string }[]>`
    INSERT INTO synced_workouts (hevy_id, garmin_activity_id, title, synced_at, calories, avg_hr, status) VALUES
      (${WORKOUTS[0]}, '18000000001', 'Push day', ${SYNC}::timestamptz, 412, 118, 'success'),
      (${WORKOUTS[1]}, '18000000002', 'Pull day', '2026-12-21T07:10:00Z', 387, 122, 'success')
    ON CONFLICT (hevy_id) DO NOTHING RETURNING hevy_id`;
  added.workouts = workouts.map((r) => r.hevy_id);

  const routines = await sql<{ hevy_routine_id: string }[]>`
    INSERT INTO synced_routines (hevy_routine_id, garmin_workout_id, title, synced_at, status) VALUES
      (${ROUTINES[0]}, '900001', 'Upper body', ${SYNC}::timestamptz, 'success')
    ON CONFLICT (hevy_routine_id) DO NOTHING RETURNING hevy_routine_id`;
  added.routines = routines.map((r) => r.hevy_routine_id);

  // Placeholders, never a real key or token. They only make the two connections read as connected.
  const platforms = await sql<{ platform: string }[]>`
    INSERT INTO platform_credentials (platform, auth_type, credentials, connected_at, expires_at, status) VALUES
      ('hevy', 'api_key', '{"api_key": "placeholder"}', ${SYNC}::timestamptz, NULL, 'active'),
      ('garmin_tokens', 'oauth', '{"di_token": "placeholder"}', ${SYNC}::timestamptz, '2027-03-23T15:30:00Z', 'active')
    ON CONFLICT (platform) DO NOTHING RETURNING platform`;
  added.platforms = platforms.map((r) => r.platform);
});

test.afterAll(async () => {
  if (!sql) return;
  if (added.syncLog.length) await sql`DELETE FROM sync_log WHERE id::text = ANY(${added.syncLog})`;
  if (added.workouts.length) await sql`DELETE FROM synced_workouts WHERE hevy_id = ANY(${added.workouts})`;
  if (added.routines.length) await sql`DELETE FROM synced_routines WHERE hevy_routine_id = ANY(${added.routines})`;
  if (added.platforms.length) await sql`DELETE FROM platform_credentials WHERE platform = ANY(${added.platforms})`;
  if (profileBefore) {
    await sql`
      INSERT INTO app_cache (key, value, updated_at) VALUES ('user_profile', ${profileBefore.value}::jsonb, NOW())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  } else {
    await sql`DELETE FROM app_cache WHERE key = 'user_profile'`;
  }
  await sql.end();
});

/** Sign in through the app's own route. The cookie it sets is the browser's from then on. */
async function signIn(page: Page): Promise<void> {
  await page.route("**/api/**", (route) => route.abort());
  const res = await page.request.post("/api/login", { data: { password: DB_PASSWORD } });
  expect(res.status(), "sign in").toBe(200);
}

/** Save the zone the way the Settings page does. */
async function saveZone(page: Page): Promise<void> {
  const res = await page.request.post("/api/settings", { data: { user_profile: { timezone: SAVED_ZONE } } });
  expect(res.status(), `save ${SAVED_ZONE} through /api/settings`).toBe(200);
}

/** A page's text with every run of white space, the narrow no-break space included, as one space. */
async function textOf(page: Page, path: string, open?: string): Promise<string> {
  const res = await page.goto(path);
  expect(res?.status(), `${path} status`).toBe(200);
  await expect(page.locator("h1").first()).toBeVisible();
  if (open) {
    // Until React is there a press does nothing, so it is pressed again.
    await expect(async () => {
      await page.getByRole("button", { name: open }).click({ timeout: 1_000 });
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
  }
  return (await page.locator("body").innerText()).replace(/\s+/g, " ");
}

const count = (text: string, piece: string): number => text.split(piece).length - 1;

/** What React logs when the browser's first render differs from the server's. */
function watchHydration(page: Page): string[] {
  const seen: string[] = [];
  const keep = (text: string) => {
    if (/hydrat|Minified React error #(418|423|425)/i.test(text)) seen.push(text.slice(0, 200));
  };
  page.on("console", (message) => {
    if (message.type() === "error") keep(message.text());
  });
  page.on("pageerror", (error) => keep(error.message));
  return seen;
}

test("the server pages show times in the saved zone, and the server's zone when none is saved", async ({ page }) => {
  const hydration = watchHydration(page);
  await signIn(page);

  await sql`DELETE FROM app_cache WHERE key = 'user_profile'`;
  for (const place of PLACES) {
    const text = await textOf(page, place.path, place.open);
    const wanted = place.form === "day" ? `Connected ${SERVER.day}.` : SERVER[place.form];
    expect.soft(count(text, wanted), `no zone saved: ${place.path} shows "${wanted}" for ${place.where}`).toBe(place.times);
  }

  await saveZone(page);
  for (const place of PLACES) {
    const text = await textOf(page, place.path, place.open);
    const wanted = place.form === "day" ? `Connected ${SAVED.day}.` : SAVED[place.form];
    expect.soft(count(text, wanted), `zone saved: ${place.path} shows "${wanted}" for ${place.where}`).toBe(place.times);
    const stale = place.form === "day" ? [`Connected ${SERVER.day}.`] : [SERVER.short, SERVER.full, SERVER.week, BROWSER.short, BROWSER.full];
    for (const piece of stale) {
      expect.soft(count(text, piece), `zone saved: ${place.path} still shows "${piece}"`).toBe(0);
    }
  }

  expect.soft(hydration, "the browser's first render matches the server's").toEqual([]);
});

/** The sync log's table and the box that may scroll it. */
function syncLog(page: Page): Locator {
  return page.locator("section", { has: page.getByRole("heading", { name: "Old syncs" }) }).locator("table");
}

type Fit = { tableWidth: number; boxWidth: number; scrollsSideways: boolean; outside: string[]; dateLines: number[] };

/** How the table sits in its box, and how many lines each date takes. */
async function fit(table: Locator): Promise<Fit> {
  return table.evaluate((t) => {
    let box: HTMLElement = t.parentElement as HTMLElement;
    for (let up: HTMLElement | null = box; up && up !== document.body; up = up.parentElement) {
      if (["auto", "scroll"].includes(getComputedStyle(up).overflowX)) {
        box = up;
        break;
      }
    }
    const edge = box.getBoundingClientRect().right;
    const lines = (cell: Element): number => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      const tops = Array.from(range.getClientRects())
        .filter((r) => r.width > 0)
        .map((r) => r.top)
        .sort((a, b) => a - b);
      // Boxes on one line share a top to within a few pixels.
      return tops.reduce((n, top, i) => (i === 0 || top - tops[i - 1] > 6 ? n + 1 : n), 0);
    };
    return {
      tableWidth: Math.round(t.getBoundingClientRect().width),
      boxWidth: box.clientWidth,
      scrollsSideways: box.scrollWidth > box.clientWidth,
      outside: Array.from(t.querySelectorAll("thead th"))
        .filter((th) => th.getBoundingClientRect().right > edge + 1)
        .map((th) => (th.textContent ?? "").trim()),
      dateLines: Array.from(t.querySelectorAll("tbody tr td:first-child")).map(lines),
    };
  });
}

test("the sync log fits a phone, and a date breaks only between the day and the hour", async ({ page }) => {
  await signIn(page);
  await saveZone(page);

  for (const [width, height] of [[390, 844], [360, 780]] as const) {
    await page.setViewportSize({ width, height });
    await textOf(page, "/settings");
    const table = syncLog(page);
    await table.scrollIntoViewIfNeeded();
    await table.locator("xpath=..").screenshot({ path: `${PICTURES}/sync-log-${width}.png` });
    if (width === 390) await page.screenshot({ path: `${PICTURES}/settings-${width}.png`, fullPage: true });

    const seen = await fit(table);
    expect.soft(seen.scrollsSideways, `${width} px: the sync log scrolls sideways (table ${seen.tableWidth}, box ${seen.boxWidth})`).toBe(false);
    expect.soft(seen.outside, `${width} px: columns outside the box`).toEqual([]);
    expect.soft(seen.dateLines.length, `${width} px: rows in the sync log`).toBe(7);
    expect.soft(Math.max(...seen.dateLines), `${width} px: lines of the tallest date (${seen.dateLines.join(", ")})`).toBeLessThanOrEqual(2);
    // The day and the hour are each one piece: neither may be cut in two.
    await expect.soft(table.locator("tbody tr").first().locator("td").first()).toHaveText(/Dec 24,\s+05:30\sAM/);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await textOf(page, "/settings");
  const table = syncLog(page);
  await table.scrollIntoViewIfNeeded();
  await table.locator("xpath=..").screenshot({ path: `${PICTURES}/sync-log-1440.png` });
  const wide = await fit(table);
  expect.soft(Math.max(...wide.dateLines), `1440 px: lines of the tallest date (${wide.dateLines.join(", ")})`).toBe(1);

  await textOf(page, "/workouts");
  await page.screenshot({ path: `${PICTURES}/workouts-1440.png`, fullPage: true });
});
