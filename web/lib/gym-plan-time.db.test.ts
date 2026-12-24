import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { GET, POST } from "@/app/api/plan/time/route";
import type { Sql } from "./pending-store";
import { SCHEMA_STATEMENTS } from "./schema";
import { keepWorkouts } from "./workout-sets";

/** The time of the next workout, asked and answered by another program. It works in a schema of its own. The person and the plan are invented. */
const url = process.env.TEST_DATABASE_URL, SCHEMA = "gym_plan_time_test";
const held = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("./db", () => ({ getDb: () => held.db }));

const lift = (name: string, title: string) => ({ name, title, sets: 3, reps: [8, 12], rest: 90, warmup: [] });
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const plan = { made: daysAgo(20), never: [], once: [], changes: [], workouts: [{ name: "Push", lifts: [lift("Bench Press", "Bench Press (Barbell)")] }, { name: "Pull", lifts: [lift("Lat Pulldown", "Lat Pulldown (Cable)")] }] };
const did = (id: string, at: string, title: string) => ({ id, title: "Invented", start_time: at, end_time: new Date(Date.parse(at) + 45 * 60_000).toISOString(), updated_at: at, exercises: [{ title, sets: [{ type: "normal", weight_kg: 40, reps: 10 }] }] });
const post = async (body: unknown) => { const r = await POST(new Request("http://localhost/api/plan/time", { method: "POST", body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
const get = async () => { const r = await GET(); return { status: r.status, ...(await r.json()) }; };

describe.skipIf(!url)("the time of the next workout", () => {
  let db: ReturnType<typeof postgres>;
  const put = (key: string, value: unknown) => db`INSERT INTO app_cache (key, value) VALUES (${key}, ${db.json(value as never)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  beforeAll(async () => {
    const admin = postgres(url!, { onnotice: () => {} });
    await admin.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await admin.end();
    db = postgres(url!, { prepare: false, onnotice: () => {}, connection: { search_path: SCHEMA } });
    held.db = db;
    for (const s of SCHEMA_STATEMENTS) await db.unsafe(s);
  });
  afterAll(async () => { await db.unsafe(`DROP SCHEMA ${SCHEMA} CASCADE`); await db.end(); });
  beforeEach(async () => {
    await db`DELETE FROM app_cache`; await db`DELETE FROM hevy_workouts`;
    await put("gym_plan", plan); await put("gym_hevy", { on: false });
    await put("workout_sets", { read_at: new Date().toISOString() }); // read a moment ago, so nothing asks Hevy
  });

  it("names the next workout, and keeps the newest of two answers", async () => {
    const first = await get();
    expect(first).toMatchObject({ status: 200, ok: true, name: "Push", minutes: null, hevy: "off" });
    expect(await post({ minutes: 30, turn: first.turn })).toEqual({ status: 200, ok: true });
    expect(await post({ minutes: 60, turn: first.turn })).toEqual({ status: 200, ok: true });
    expect(await get()).toMatchObject({ turn: first.turn, minutes: 60 });
    await post({ minutes: null, turn: first.turn });
    expect((await get()).minutes).toBeNull();
  });

  it("never asks Hevy to name the next workout, however old the kept log is", async () => {
    await put("workout_sets", { read_at: daysAgo(3) });
    const fetched = vi.spyOn(globalThis, "fetch");
    expect((await get()).name).toBe("Push");
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });

  it("refuses an answer about a workout that is done, and leaves the one after it alone", async () => {
    const before = await get();
    await post({ minutes: 30, turn: before.turn });
    await keepWorkouts(db as unknown as Sql, [did("a", daysAgo(1), "Bench Press (Barbell)")]);
    const after = await get();
    expect(after).toMatchObject({ name: "Pull", minutes: null });
    expect(after.turn).not.toBe(before.turn);
    expect((await post({ minutes: 60, turn: before.turn })).status).toBe(409);
    expect((await get()).minutes).toBeNull();
    expect((await post({ minutes: 60 })).status).toBe(200); // the page itself names no turn
    expect((await get()).minutes).toBe(60);
  });

  it("refuses what is no time, and says when there is no plan", async () => {
    for (const body of [{}, { minutes: 10 }, { minutes: 200 }, { minutes: "30" }, { minutes: 30, turn: 4 }]) expect((await post(body)).status).toBe(400);
    await db`DELETE FROM app_cache WHERE key = 'gym_plan'`;
    expect((await get()).status).toBe(404);
    expect((await post({ minutes: 30, turn: "0|," })).status).toBe(409);
  });
});
