import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import postgres from "postgres";
import type { Sql } from "./pending-store";
import { SCHEMA_STATEMENTS } from "./schema";
import {
  PAGES_PER_STEP,
  SETS_KEY,
  forgetWorkoutSets,
  keepWorkoutSetsAgain,
  keepWorkouts,
  loadKeptSets,
  loadSetsState,
  readWorkoutsStep,
  rememberList,
  type WorkoutReader,
} from "./workout-sets";

/**
 * The kept sets against a real Postgres (#918), because what is under test is the SQL: the upsert
 * from a list of rows, what a deleted workout leaves behind, and that a delete stays a delete.
 *
 * Runs only when TEST_DATABASE_URL names a database it may write to. "Delete them" empties the
 * whole table, so it refuses a database that already holds kept sets.
 */
const url = process.env.TEST_DATABASE_URL;

/** Workout number `n`, one a day, the highest number the newest. */
const workout = (n: number, over: Record<string, unknown> = {}) => ({
  id: `t918-${n}`,
  title: `Day ${n}`,
  start_time: new Date(Date.UTC(2026, 0, 1 + n, 17)).toISOString(),
  end_time: new Date(Date.UTC(2026, 0, 1 + n, 18)).toISOString(),
  updated_at: "2026-06-01T00:00:00Z",
  routine_id: "routine-a",
  description: "felt tired",
  exercises: [
    {
      title: "Bench Press (Barbell)",
      notes: "left shoulder",
      exercise_template_id: "79D0BB3A",
      superset_id: null,
      sets: [
        { index: 0, type: "warmup", weight_kg: 40, reps: 10, rpe: null },
        { index: 1, type: "normal", weight_kg: 82.5, reps: 5, rpe: 8.5 },
      ],
    },
    { title: "Plank", exercise_template_id: "C6C9B8A0", sets: [{ index: 0, type: "normal", duration_seconds: 60 }] },
  ],
  ...over,
});

/** Hevy with `workouts` newest first, and `events` for a read of what changed. */
function hevy(workouts: object[], events: Array<{ type: string; [k: string]: unknown }> = [], truncated = false) {
  const calls: string[] = [];
  const reader: WorkoutReader = {
    async getWorkouts(page, size) {
      calls.push(`page ${page}`);
      return { workouts: workouts.slice((page - 1) * size, page * size), page_count: Math.ceil(workouts.length / size) };
    },
    async getWorkoutEventsSince(since) {
      calls.push(`since ${since}`);
      return { events, truncated };
    },
  };
  return { reader, calls };
}

describe.skipIf(!url)("hevy_workouts against Postgres (#918)", () => {
  let db: ReturnType<typeof postgres>;
  let sql: Sql;
  let stateBefore: string | null = null;

  const rows = () => db`SELECT * FROM hevy_workouts ORDER BY start_time`;
  const ids = async () => (await rows()).map((r) => r.hevy_id as string);

  beforeAll(async () => {
    db = postgres(url!, { prepare: false, onnotice: () => {} });
    sql = db as unknown as Sql;
    for (const s of SCHEMA_STATEMENTS) await db.unsafe(s);
    const [{ n }] = await db`SELECT count(*)::int AS n FROM hevy_workouts`;
    if (n > 0) throw new Error("This test empties hevy_workouts, and this database already keeps sets there.");
    const state = await db`SELECT value::text AS value FROM app_cache WHERE key = ${SETS_KEY}`;
    stateBefore = state[0]?.value ?? null;
  });

  beforeEach(async () => {
    await db`DELETE FROM hevy_workouts`;
    await db`DELETE FROM app_cache WHERE key = ${SETS_KEY}`;
    await db`DELETE FROM synced_workouts WHERE hevy_id LIKE 't918-%'`;
  });

  afterAll(async () => {
    if (!db) return;
    await db`DELETE FROM hevy_workouts WHERE hevy_id LIKE 't918-%'`;
    await db`DELETE FROM synced_workouts WHERE hevy_id LIKE 't918-%'`;
    await db`DELETE FROM app_cache WHERE key = ${SETS_KEY}`;
    if (stateBefore !== null) await db`INSERT INTO app_cache (key, value) VALUES (${SETS_KEY}, ${stateBefore}::text::jsonb)`;
    await db.end();
  });

  it("keeps the times and the sets, and neither the notes nor the description", async () => {
    expect(await keepWorkouts(sql, [workout(1)])).toBe(1);
    const [row] = await rows();
    expect(row.title).toBe("Day 1");
    expect(new Date(row.end_time).toISOString()).toBe("2026-01-02T18:00:00.000Z");
    expect(row.routine_id).toBe("routine-a");
    expect(row.exercises[0].sets[1]).toEqual({
      type: "normal", weight_kg: 82.5, reps: 5, distance_meters: null, duration_seconds: null, rpe: 8.5,
    });
    // What Hevy does not know stays unknown. A plank has no weight, which is not a weight of 0.
    expect(row.exercises[1].sets[0]).toMatchObject({ weight_kg: null, reps: null, duration_seconds: 60 });
    expect(JSON.stringify(row)).not.toMatch(/tired|shoulder/);
  });

  it("writes a workout again only when Hevy changed it", async () => {
    await keepWorkouts(sql, [workout(1), workout(2)]);
    expect(await keepWorkouts(sql, [workout(1), workout(2)])).toBe(0);
    expect(await keepWorkouts(sql, [workout(1), workout(2, { title: "Edited", updated_at: "2026-06-02T00:00:00Z" })])).toBe(1);
    expect((await rows()).map((r) => r.title)).toEqual(["Day 1", "Edited"]);
  });

  it("takes a list that names one workout twice, and one of several hundred", async () => {
    expect(await keepWorkouts(sql, [workout(1), workout(1)])).toBe(1);
    const many = Array.from({ length: 250 }, (_, i) => workout(i + 1));
    expect(await keepWorkouts(sql, many)).toBe(249);
    expect(await rows()).toHaveLength(250);
  });

  it("drops a workout that is gone from Hevy, unless it reached Garmin or lies outside what was read", async () => {
    await keepWorkouts(sql, [1, 2, 3, 4, 5].map((n) => workout(n)));
    await db`INSERT INTO synced_workouts (hevy_id, title) VALUES ('t918-4', 'Day 4')`;
    const readSince = new Date(Date.now() + 1000);
    // Hevy answered with 3 and 5: 4 and nothing else is gone from that range, and 1 and 2 are older.
    await rememberList(sql, [workout(5), workout(3)], { readSince, wholeHistory: false });
    expect(await ids()).toEqual(["t918-1", "t918-2", "t918-3", "t918-4", "t918-5"]);
    expect((await rows())[3].deleted_in_hevy_at).not.toBeNull();
    await rememberList(sql, [workout(5), workout(2)], { readSince, wholeHistory: false });
    expect(await ids()).toEqual(["t918-1", "t918-2", "t918-4", "t918-5"]);
    expect((await loadSetsState(sql)).readAt).toBeNull();
  });

  it("does not drop a workout that was kept while the list was being read", async () => {
    const readSince = new Date(Date.now() - 60_000);
    await keepWorkouts(sql, [workout(1), workout(9)]);
    await rememberList(sql, [workout(1)], { readSince, wholeHistory: true });
    expect(await ids()).toEqual(["t918-1", "t918-9"]);
    expect((await loadSetsState(sql)).readAt).toEqual(readSince);
  });

  it("reads a long history in steps and goes on where the last one stopped", async () => {
    const all = Array.from({ length: 73 }, (_, i) => workout(73 - i));
    const { reader, calls } = hevy(all);
    const began = new Date("2026-12-01T10:00:00Z");
    expect(await readWorkoutsStep(sql, reader, began)).toEqual({ saved: PAGES_PER_STEP * 10, complete: false });
    expect(await readWorkoutsStep(sql, reader, new Date("2026-12-01T10:05:00Z"))).toEqual({ saved: 23, complete: true });
    expect(calls).toEqual(["page 1", "page 2", "page 3", "page 4", "page 5", "page 6", "page 7", "page 8"]);
    // Read up to when the first page was asked for: a change during the reading is still to come.
    expect((await loadSetsState(sql)).readAt).toEqual(began);
    expect(await loadKeptSets(sql)).toEqual({ enabled: true, complete: true, count: 73 });
  });

  it("then asks only for what changed: new, edited and deleted workouts", async () => {
    await readWorkoutsStep(sql, hevy([workout(3), workout(2), workout(1)]).reader, new Date("2026-12-01T10:00:00Z"));
    await db`INSERT INTO synced_workouts (hevy_id, title) VALUES ('t918-1', 'Day 1')`;
    const { reader, calls } = hevy([], [
      { type: "updated", workout: workout(4) },
      { type: "deleted", id: "t918-3", deleted_at: "2026-12-02T08:00:00Z" },
      { type: "updated", workout: workout(3, { updated_at: "2026-12-02T07:00:00Z" }) },
      { type: "deleted", id: "t918-1", deleted_at: "2026-12-02T06:00:00Z" },
      { type: "updated", workout: workout(2, { title: "Edited", updated_at: "2026-12-02T05:00:00Z" }) },
    ]);
    const now = new Date("2026-12-02T09:00:00Z");
    expect(await readWorkoutsStep(sql, reader, now)).toEqual({ saved: 2, complete: true });
    expect(calls).toEqual(["since 2026-12-01T09:55:00.000Z"]);
    const left = await rows();
    expect(left.map((r) => [r.hevy_id, r.title, r.deleted_in_hevy_at !== null])).toEqual([
      ["t918-1", "Day 1", true], ["t918-2", "Edited", false], ["t918-4", "Day 4", false],
    ]);
    expect((await loadSetsState(sql)).readAt).toEqual(now);
  });

  it("reads everything again when more changed than one step may ask for", async () => {
    await readWorkoutsStep(sql, hevy([workout(1)]).reader);
    expect(await readWorkoutsStep(sql, hevy([], [], true).reader)).toEqual({ saved: 0, complete: false });
    const { reader, calls } = hevy([workout(2), workout(1)]);
    expect(await readWorkoutsStep(sql, reader)).toEqual({ saved: 1, complete: true });
    expect(calls).toEqual(["page 1"]);
  });

  it("stays empty after a delete, also for a sync that was already running, until it is turned on", async () => {
    await readWorkoutsStep(sql, hevy([workout(1), workout(2)]).reader);
    expect(await forgetWorkoutSets(sql)).toBe(2);
    expect(await keepWorkouts(sql, [workout(3)])).toBe(0);
    await rememberList(sql, [workout(3)], { readSince: new Date(), wholeHistory: true });
    const { reader, calls } = hevy([workout(3)]);
    await readWorkoutsStep(sql, reader);
    expect(calls).toEqual([]);
    expect(await loadKeptSets(sql)).toEqual({ enabled: false, complete: false, count: 0 });

    await keepWorkoutSetsAgain(sql);
    expect(await readWorkoutsStep(sql, reader)).toEqual({ saved: 1, complete: true });
  });

  it("does not write when the delete comes between the first look and the write", async () => {
    // The first question a write asks is whether sets are kept. Here the delete happens right after it.
    let asked = false;
    const late = Object.assign(
      async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const answer = await (db as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>)(strings, ...values);
        if (!asked && strings[0].includes("SELECT value FROM app_cache")) {
          asked = true;
          await forgetWorkoutSets(sql);
        }
        return answer;
      },
      { json: (v: unknown) => db.json(v as never) },
    ) as unknown as Sql;
    expect(await keepWorkouts(late, [workout(1)])).toBe(0);
    expect(asked).toBe(true);
    expect(await rows()).toHaveLength(0);
  });
});
