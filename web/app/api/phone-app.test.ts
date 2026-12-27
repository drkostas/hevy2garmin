import path from "node:path";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The phone app has types of its own for what the server sends, and its pictures show example data made
 * after those types. When the two differ, every check of the app stays green and a real phone shows
 * "undefined" (#913). So the example data is compared here with what the server really sends.
 */
const db = vi.hoisted(() => ({ answer: (_query: string, _values: unknown[]): unknown[] => [] }));
vi.mock("@/lib/db", () => ({ getDb: () => async (parts: TemplateStringsArray, ...values: unknown[]) => db.answer(parts.join("?"), values) }));

import { GET } from "./phone/[screen]/route";

const kept = [
  { title: "Bench Press (Barbell)", sets: [{ type: "warmup", weight_kg: 60, reps: 8, duration_seconds: null, distance_meters: null }, { type: "normal", weight_kg: 80, reps: 8, duration_seconds: null, distance_meters: null }] },
];
const ROW = { hevy_id: "w1", title: "Push day", synced_at: "2026-03-20T12:00:00Z", resynced_at: null, calories: 412, avg_hr: 118, garmin_activity_id: "1", status: "success", start_time: "2026-03-20T11:00:00Z", exercises: kept };
const FAILED = { hevy_id: "w2", phase: "failed", last_error: "Garmin did not accept the file", garmin_activity_id: null, created_at: ROW.synced_at, payload: { title: "Leg day", exercises: kept } };

function full(query: string, values: unknown[]): unknown[] {
  /** All rows, or the one with the id that a page of one workout asks for. */
  const only = (row: { hevy_id: string }) => (values.some((v) => v === "w1" || v === "w2") && !values.includes(row.hevy_id) ? [] : [row]);
  if (query.includes("count(*)")) return [{ total: 128, week: 3, marked: 4, skipped: 2, n: 1 }];
  if (query.includes("FROM synced_workouts")) return only(ROW);
  if (query.includes("FROM pending_uploads")) return only(FAILED);
  if (query.includes("FROM custom_mappings")) return [{ hevy_name: "Sled Push", category: 32, subcategory: 5 }];
  if (query.includes("FROM hr_cache")) return [{ data: { samples: [100, 120, 110] } }];
  return [];
}

/** The names in an answer. The elements of a list count together, because one may leave a name out. */
function names(value: unknown): unknown {
  if (Array.isArray(value)) return value.length && typeof value[0] === "object" ? [names(Object.assign({}, ...value))] : ["values"];
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, names(v)]));
  return "a value";
}

const app = path.resolve(__dirname, "../../../universal");
// Read by their path, so the type check of web/ does not follow them into the app and its packages.
const { phone } = await import(path.join(app, "scripts/pictures-data.ts"));
const { DAY, NIGHT } = await import(path.join(app, "src/look/colours.ts"));

const ask = (screen: string) => GET(new NextRequest(`http://localhost/api/phone/${screen}`), { params: Promise.resolve({ screen: screen.split("?")[0] }) });

beforeEach(() => {
  db.answer = full;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe("the answers for the phone app", () => {
  it.each(["start", "workouts", "exercises", "settings", "workout?id=w1"])("have the names of the example data for %s", async (screen) => {
    const res = await ask(screen);
    expect(res.status).toBe(200);
    expect(names(phone[`/api/phone/${screen.split("?")[0]}`])).toEqual(names(await res.json()));
  });

  it("cover every screen of the example data", () => {
    expect(Object.keys(phone).sort()).toEqual(["exercises", "settings", "start", "workout", "workouts"].map((s) => `/api/phone/${s}`));
  });

  it("say what the website says", async () => {
    const start = await (await ask("start")).json();
    expect(start.title).toBe("Leg day did not reach Garmin");
    expect(start.columns.map((c: { name: string; state: string }) => [c.name, c.state])).toContainEqual(["Push day", "garmin"]);
    const one = await (await ask("workout?id=w1")).json();
    expect(one).toMatchObject({ title: "Push day", value: "80 kg", exercises: [{ sets: [{ text: "60 kg \u00d7 8", warmup: true }, { text: "80 kg \u00d7 8", warmup: false }] }] });
    const failed = await (await ask("workout?id=w2")).json();
    expect(failed).toMatchObject({ cloud: { kind: "thunder", lines: [expect.any(String), expect.any(String)] }, problem: { sentence: expect.any(String), wrote: "Garmin did not accept the file" } });
  });

  it("name the button that the app has too when nothing syncs by itself", async () => {
    const waits = { hevy_id: "w3", title: "Leg day", start_time: ROW.start_time, exercises: kept };
    const connected = { status: "active", connected_at: null, has_key: true, has_token: true };
    db.answer = (q) => (q.includes("FROM platform_credentials") ? [connected] : q.includes("count(*)") ? [{ n: 1 }] : q.includes("FROM hevy_workouts h") && !q.includes("scheduled_date") ? [waits] : []);
    expect((await (await ask("settings")).json()).under).toBe("Hevy and Garmin are connected. Press Sync now to send it.");
    const start = await (await ask("start")).json();
    expect(start.under).toMatch(/Press Sync now to send it\.$/);
    expect(start.sync).toEqual({ connected: true, waiting: 1 });
  });

  it("are 404 for a workout or a screen that does not exist", async () => {
    db.answer = () => [];
    expect((await ask("workout?id=nobody")).status).toBe(404);
    expect((await ask("constructor")).status).toBe(404);
  });

  it.each(["start", "workouts", "exercises", "settings", "workout?id=w1"])("are 503 for %s when the database does not answer", async (screen) => {
    db.answer = () => {
      throw Object.assign(new Error("quota"), { code: "XX000" });
    };
    const res = await ask(screen);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "The database is not answering. Try again later." });
  });

  it("come from the example workouts in the public demo", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    for (const screen of ["start", "workouts", "exercises", "settings"]) expect((await ask(screen)).status).toBe(200);
    expect((await (await ask("start")).json()).columns.length).toBeGreaterThan(3);
  });
});

describe("the colours of the phone app", () => {
  const css = readFileSync(path.resolve(__dirname, "../globals.css"), "utf8");
  const block = (text: string) => Object.fromEntries([...text.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
  const roots = [...css.matchAll(/:root \{([^}]*)\}/g)].map((m) => block(m[1]));

  it.each([
    ["day", DAY, 0],
    ["night", NIGHT, 1],
  ])("are the website's by %s", (_, colours, i) => {
    const web = { ...roots[0], ...roots[i as number] };
    expect(colours).toEqual(Object.fromEntries(Object.keys(colours as object).map((name) => [name, web[name]])));
  });
});
