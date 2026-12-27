import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { countWaiting, loadPlanned, loadWorkout, loadWorkouts } from "./drawn-workouts";
import type { Sql } from "./pending-store";
import { SCHEMA_STATEMENTS } from "./schema";

/**
 * The workouts of the pages against a real Postgres (#917), because what is under test is how four
 * tables become one list: what is on Garmin, what is on its way, what waits and what is planned.
 *
 * Runs only when TEST_DATABASE_URL names a database it may write to, and removes the rows it wrote.
 */
const url = process.env.TEST_DATABASE_URL;

const exercises = (kg: number) => [{ title: "Squat (Barbell)", sets: [{ type: "warmup", weight_kg: 40, reps: 8 }, { type: "normal", weight_kg: kg, reps: 5 }] }];
const IDS = ["t917-done", "t917-again", "t917-failed", "t917-waits", "t917-gone", "t917-old", "t917-plain", "t917-left"];

describe.skipIf(!url)("the drawn workouts against Postgres (#917)", () => {
  let db: ReturnType<typeof postgres>;
  let sql: Sql;
  let windowBefore: string | null = null;

  const clean = async () => {
    await db`DELETE FROM synced_workouts WHERE hevy_id = ANY(${IDS})`;
    await db`DELETE FROM pending_uploads WHERE hevy_id = ANY(${IDS})`;
    await db`DELETE FROM hevy_workouts WHERE hevy_id = ANY(${IDS})`;
    await db`DELETE FROM routine_schedules WHERE hevy_routine_id = 't917-routine'`;
    await db`DELETE FROM synced_routines WHERE hevy_routine_id = 't917-routine'`;
    await db`DELETE FROM app_cache WHERE key = 'sync_window'`;
  };
  const keep = (id: string, day: string, kg: number, more: { routine?: string; gone?: boolean } = {}) => db`
    INSERT INTO hevy_workouts (hevy_id, title, start_time, exercises, routine_id, deleted_in_hevy_at)
    VALUES (${id}, ${`Kept ${id}`}, ${`${day}T17:00:00Z`}::timestamptz, ${JSON.stringify(exercises(kg))}::text::jsonb, ${more.routine ?? null}, ${more.gone ? "2026-06-20T00:00:00Z" : null}::timestamptz)`;
  const mine = async () => (await loadWorkouts(sql, 50)).filter((w) => IDS.includes(w.id));

  beforeAll(async () => {
    db = postgres(url!, { prepare: false, onnotice: () => {} });
    sql = db as unknown as Sql;
    for (const s of SCHEMA_STATEMENTS) await db.unsafe(s);
    windowBefore = (await db<{ value: string }[]>`SELECT value::text AS value FROM app_cache WHERE key = 'sync_window'`)[0]?.value ?? null;
  });
  beforeEach(clean);
  afterAll(async () => {
    if (!db) return;
    await clean();
    if (windowBefore) await db`INSERT INTO app_cache (key, value, updated_at) VALUES ('sync_window', ${windowBefore}::text::jsonb, NOW())`;
    await db.end();
  });

  it("one that is on Garmin has its sets, its own day and what the sync wrote down", async () => {
    await keep("t917-done", "2026-06-01", 100);
    await db`INSERT INTO synced_workouts (hevy_id, garmin_activity_id, title, synced_at, calories, avg_hr, status) VALUES ('t917-done', '77', 'Leg day', '2026-06-03T09:00:00Z', 410, 121, 'success')`;
    const [w] = await mine();
    expect(w).toMatchObject({ title: "Leg day", when: "2026-06-01T17:00:00.000Z", syncedAt: "2026-06-03T09:00:00.000Z", state: "garmin", kind: "terminal", garminId: "77", calories: 410, heart: 121 });
    expect(w.exercises[0].sets.map((s) => [s.kg, s.reps, s.warmup])).toEqual([[40, 8, true], [100, 5, false]]);
  });

  it("one without kept sets stands on the day it was sent, with nothing to draw", async () => {
    await db`INSERT INTO synced_workouts (hevy_id, title, synced_at) VALUES ('t917-plain', 'Before the sets were kept', '2026-06-03T09:00:00Z')`;
    expect(await loadWorkout(sql, "t917-plain")).toMatchObject({ when: "2026-06-03T09:00:00.000Z", state: "garmin", exercises: [], calories: null });
  });

  it("one that is being sent again counts once, and as what happens now", async () => {
    await keep("t917-again", "2026-06-05", 90);
    await db`INSERT INTO synced_workouts (hevy_id, title, synced_at, status) VALUES ('t917-again', 'Again', '2026-06-05T19:00:00Z', 'success')`;
    await db`INSERT INTO pending_uploads (hevy_id, phase, payload) VALUES ('t917-again', 'processing', ${JSON.stringify({ title: "Again", start_time: "2026-06-05T17:00:00Z", exercises: exercises(90) })}::text::jsonb)`;
    const all = await mine();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ state: "waits", kind: "pending", status: "processing" });
    expect(all[0].exercises).toHaveLength(1);
  });

  it("a failed one is always there, however old it is", async () => {
    await db`INSERT INTO pending_uploads (hevy_id, phase, last_error, created_at, payload) VALUES ('t917-failed', 'failed', 'HTTP 500', '2020-01-01T00:00:00Z', ${JSON.stringify({ title: "Old trouble" })}::text::jsonb)`;
    const all = await loadWorkouts(sql, 1);
    expect(all.find((w) => w.id === "t917-failed")).toMatchObject({ state: "failed", problem: "HTTP 500", title: "Old trouble" });
  });

  it("one that is only in Hevy waits, unless it was deleted there or is older than the first day the user wants", async () => {
    const before = await countWaiting(sql);
    await keep("t917-waits", "2026-06-10", 80);
    await keep("t917-gone", "2026-06-11", 80, { gone: true });
    await keep("t917-old", "2026-01-10", 80);
    expect((await mine()).map((w) => [w.id, w.state, w.kind])).toEqual([["t917-waits", "waits", "none"], ["t917-old", "waits", "none"]]);
    expect(await countWaiting(sql)).toBe(before + 2);

    await db`INSERT INTO app_cache (key, value, updated_at) VALUES ('sync_window', '{"start_date": "2026-06-01"}'::jsonb, NOW())`;
    expect((await mine()).map((w) => w.id)).toEqual(["t917-waits"]);
    expect(await loadWorkout(sql, "t917-old")).toBeNull();
  });

  it("one that was left out is left out", async () => {
    await keep("t917-left", "2026-06-12", 80);
    await db`INSERT INTO synced_workouts (hevy_id, title, synced_at, status) VALUES ('t917-left', 'Not this one', '2026-06-12T19:00:00Z', 'skipped')`;
    expect(await mine()).toMatchObject([{ id: "t917-left", state: "left" }]);
  });

  it("a planned one looks like the last workout of its routine, and a day that is over is not planned", async () => {
    await keep("t917-old", "2026-05-01", 60, { routine: "t917-routine" });
    await keep("t917-done", "2026-06-01", 100, { routine: "t917-routine" });
    await db`INSERT INTO synced_routines (hevy_routine_id, title, status) VALUES ('t917-routine', 'Legs', 'success')`;
    await db`INSERT INTO routine_schedules (hevy_routine_id, schedule_id, scheduled_date) VALUES ('t917-routine', '1', '2026-06-08'), ('t917-routine', '2', '2026-06-15'), ('t917-routine', '3', '2026-06-22')`;
    const plan = (await loadPlanned(sql, "2026-06-15", 10)).filter((w) => w.id.startsWith("t917-routine"));
    expect(plan.map((w) => [w.day, w.title, w.state])).toEqual([["2026-06-15", "Legs", "next"], ["2026-06-22", "Legs", "next"]]);
    expect(plan[0].exercises[0].sets[1].kg).toBe(100);
  });
});
