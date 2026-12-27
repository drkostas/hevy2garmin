import { afterAll, beforeAll, expect, it, describe } from "vitest";
import postgres from "postgres";
import { recentWorkouts } from "./gym-plan";
import type { Sql } from "./pending-store";
import { SCHEMA_STATEMENTS } from "./schema";
import { keepWorkouts, removeDeleted } from "./workout-sets";

/** The planner's reading of the kept sets, against a real Postgres. It works in a schema of its own, so it can run beside the other database tests. */
const url = process.env.TEST_DATABASE_URL;
const SCHEMA = "gym_plan_test", now = new Date("2026-03-20T10:00:00Z");

const workout = (id: string, date: string, over: Record<string, unknown> = {}) => ({
  id, title: "Invented", start_time: `${date}T18:00:00+00:00`, end_time: `${date}T18:45:00+00:00`, updated_at: "2026-03-19T00:00:00Z",
  exercises: [{ title: "Bench Press (Barbell)", sets: [{ type: "warmup", weight_kg: 20, reps: 10 }, { type: "normal", weight_kg: 50, reps: 8 }, { type: "normal", reps: 7 }] }], ...over,
});

describe.skipIf(!url)("the planner reads hevy_workouts", () => {
  let db: ReturnType<typeof postgres>, sql: Sql;
  beforeAll(async () => {
    const admin = postgres(url!, { onnotice: () => {} });
    await admin.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await admin.end();
    db = postgres(url!, { prepare: false, onnotice: () => {}, connection: { search_path: SCHEMA } });
    sql = db as unknown as Sql;
    for (const s of SCHEMA_STATEMENTS) await db.unsafe(s);
  });
  afterAll(async () => { await db.unsafe(`DROP SCHEMA ${SCHEMA} CASCADE`); await db.end(); });

  it("gives the recent ones that Hevy still has, the oldest first, with everything the planner needs", async () => {
    await keepWorkouts(sql, [workout("new", "2026-03-18"), workout("old", "2026-03-10"), workout("gone", "2026-03-12"), workout("ancient", "2025-01-10"), workout("open", "2026-03-19", { end_time: null })]);
    await db`INSERT INTO synced_workouts (hevy_id) VALUES ('gone')`; // it is on Garmin, so its row stays after the delete in Hevy
    await removeDeleted(sql, ["gone"]);
    expect(await db`SELECT hevy_id FROM hevy_workouts WHERE deleted_in_hevy_at IS NOT NULL`).toHaveLength(1);

    const log = await recentWorkouts(sql, now);
    expect(log.map((w) => w.start_time)).toEqual(["2026-03-10T18:00:00.000Z", "2026-03-18T18:00:00.000Z"]);
    expect((await recentWorkouts(sql, now, "2025-02-01T00:00:00Z")).map((w) => w.start_time.slice(0, 10))).toEqual(["2025-01-10", "2026-03-10", "2026-03-18"]); // an old plan reads from before it was made
    expect(log[0]!.end_time).toBe("2026-03-10T18:45:00.000Z");
    expect(log[0]!.exercises[0]!.title).toBe("Bench Press (Barbell)");
    expect(log[0]!.exercises[0]!.sets).toMatchObject([{ type: "warmup", weight_kg: 20, reps: 10 }, { type: "normal", weight_kg: 50, reps: 8 }, { type: "normal", weight_kg: null, reps: 7 }]);
  });
});
