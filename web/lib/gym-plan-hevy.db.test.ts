import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { HevyClient, HevyHttpError } from "hevy2garmin";
import { loadPlan, loadQuestions, makeDraft, pushAfterWorkout, pushNext, restoreNext, saveLighter, setNext, takeDraft } from "./gym-plan";
import type { Sql } from "./pending-store";
import { SCHEMA_STATEMENTS } from "./schema";
import { keepWorkouts } from "./workout-sets";

/** The routines in Hevy, from the plan and the kept workouts. Hevy is a stand-in here. It works in a schema of its own. The person and the plan are invented. */
const url = process.env.TEST_DATABASE_URL, SCHEMA = "gym_plan_hevy_test";
const held = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("./db", () => ({ getDb: () => held.db }));
vi.mock("./hevy-sync", () => ({ resolveHevyKey: async () => "invented-key" }));
const sports = vi.hoisted(() => ({ now: [] as { sport: string; start: string; end: string }[] | null }));
vi.mock("./garmin-sports", () => ({ garminSessions: async () => sports.now }));

const lift = (name: string, title: string) => ({ name, title, sets: 3, reps: [8, 12], rest: 90, warmup: [] });
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const plan = { made: daysAgo(20), never: [], once: [], changes: [], workouts: [{ name: "Push", group: "Upper", lifts: [lift("Bench Press", "Bench Press (Barbell)")] }, { name: "Squat day", group: "Legs", lifts: [lift("Squat", "Squat (Barbell)")] }, { name: "Pull", group: "Upper", lifts: [lift("Lat Pulldown", "Lat Pulldown (Cable)")] }] };
const did = (id: string, at: string, title: string) => ({ id, title: "Invented", start_time: at, end_time: new Date(Date.parse(at) + 45 * 60_000).toISOString(), updated_at: at, exercises: [{ title, sets: [{ type: "normal", weight_kg: 40, reps: 10 }] }] });
const TITLES = ["Upper 30 min", "Upper 45 min", "Upper 60 min", "Legs 30 min", "Legs 45 min", "Legs 60 min"];

describe.skipIf(!url)("the routines in Hevy", () => {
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
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => { await db.unsafe(`DROP SCHEMA ${SCHEMA} CASCADE`); await db.end(); });
  beforeEach(async () => {
    sports.now = [];
    await db`DELETE FROM app_cache`; await db`DELETE FROM hevy_workouts`;
    await put("gym_plan", plan); await put("gym_hevy", { on: false });
    await put("workout_sets", { read_at: new Date().toISOString() }); // read a moment ago, so nothing asks Hevy
  });

  /** What Hevy holds, by the routine's id. */
  let inHevy: Map<string, { title: string; notes: string }>, writes: number;
  beforeEach(async () => {
    inHevy = new Map(); writes = 0;
    await put("hevy_exercises", { "Bench Press (Barbell)": "A", "Lat Pulldown (Cable)": "B", "Squat (Barbell)": "C" });
    await put("gym_hevy", { on: true });
    vi.spyOn(HevyClient.prototype, "createRoutine").mockImplementation(async (b) => { writes++; const id = `r${writes}`; inHevy.set(id, (b as { routine: { title: string; notes: string } }).routine); return { routine: [{ id }] } as never; });
    vi.spyOn(HevyClient.prototype, "updateRoutine").mockImplementation(async (id, b) => { writes++; if (!inHevy.has(id)) throw new HevyHttpError(404, "gone"); inHevy.set(id, (b as { routine: { title: string; notes: string } }).routine); return {} as never; });
  });
  const holds = (title: string) => [...inHevy.values()].find((r) => r.title === title)!.notes.split(",")[0];

  it("makes six, and writes nothing when nothing changed", async () => {
    expect(await pushNext()).toBe(true);
    expect([...inHevy.values()].map((r) => r.title).reverse()).toEqual(TITLES);
    expect([holds("Upper 45 min"), holds("Legs 45 min")]).toEqual(["Push", "Squat day"]);
    await pushNext();
    expect(writes).toBe(6);
    expect((await loadPlan())!.hevy).toEqual({ ready: TITLES, gone: [], old: [], failed: false });
  });

  it("changes nothing before the user takes a new plan, and names the routines of the last one until they are deleted", async () => {
    await pushNext();
    const answers = { workouts: 2, minutes: 60, never: ["Squat (Barbell)"] };
    expect(await makeDraft({ workouts: 9, minutes: 60 })).toBe("A routine has 2 to 6 workouts.");
    expect(await makeDraft(answers)).toBeNull();
    expect((await loadPlan())!.today.name).toBe("Push");
    const q = await loadQuestions();
    expect([q.hasPlan, q.wishes, q.draft!.workouts.length]).toEqual([true, answers, 2]);
    expect(JSON.stringify(q.draft!.workouts)).not.toContain("Squat (Barbell)");

    await put("hevy_exercises", Object.fromEntries([...new Set(q.draft!.workouts.flatMap((w) => w.lifts.map((l) => l.title)))].map((t) => [t, `id of ${t}`])));
    let kept: string[] | null = null; // the ids that Hevy still has, when the user deleted some
    vi.spyOn(HevyClient.prototype, "getAllRoutines").mockImplementation(async () => (kept ?? [...inHevy.keys()]).map((id) => ({ id })) as never);
    expect(await takeDraft()).toBe(true);
    const v = (await loadPlan())!;
    expect(v.today.name).toBe(q.draft!.workouts[0]!.name);
    expect([v.lengths, v.hevy!.ready.length % 3, v.hevy!.old.toSorted()]).toEqual([[45, 60, 75], 0, TITLES.toSorted()]);
    expect(await takeDraft()).toBe(false);

    kept = [...inHevy].filter(([, r]) => !TITLES.includes(r.title)).map(([id]) => id);
    await pushNext();
    expect((await loadPlan())!.hevy!.old).toEqual([]);
  }, 120_000);

  it("writes nothing to Hevy until the user switches it on", async () => {
    await db`DELETE FROM app_cache WHERE key = 'gym_hevy'`;
    await pushNext();
    expect([writes, (await loadPlan())!.hevy]).toEqual([0, null]);
    expect(await setNext(true)).toBe(true);
    expect([writes, (await loadPlan())!.hevy!.ready]).toEqual([6, TITLES]);
    await setNext(false);
    expect([writes, (await loadPlan())!.hevy]).toEqual([6, null]);
  });

  it("gives the other upper workout after an upper one, and leaves the legs alone", async () => {
    await pushNext();
    await keepWorkouts(db as unknown as Sql, [did("a", daysAgo(1), "Bench Press (Barbell)")]);
    await pushNext();
    expect([holds("Upper 30 min"), holds("Legs 30 min"), inHevy.size]).toEqual(["Pull", "Squat day", 6]);
    await keepWorkouts(db as unknown as Sql, [did("b", daysAgo(0.5), "Lat Pulldown (Cable)")]); // upper again, though legs were next
    await pushNext();
    expect([holds("Upper 60 min"), holds("Legs 60 min"), inHevy.size]).toEqual(["Push", "Squat day", 6]);
    expect((await loadPlan())!.today.name).toBe("Squat day");
  });

  it("leaves a deleted one deleted, keeps the others up to date, and puts it back only when asked", async () => {
    await pushNext();
    const id = [...inHevy].find(([, r]) => r.title === "Upper 60 min")![0];
    inHevy.delete(id);
    await keepWorkouts(db as unknown as Sql, [did("a", daysAgo(1), "Bench Press (Barbell)")]);
    expect(await pushNext()).toBe(true);
    expect([inHevy.size, holds("Upper 30 min")]).toEqual([5, "Pull"]);
    expect((await loadPlan())!.hevy!.gone).toEqual(["Upper 60 min"]);
    await restoreNext();
    expect([inHevy.size, (await loadPlan())!.hevy!.gone]).toEqual([6, []]);
  });

  it("gives a lighter week after five weeks without a break, and the user can train as usual", async () => {
    await put("gym_plan", { ...plan, made: daysAgo(3), rules: { pace: { fixedMinutes: 8 } } });
    const weeks = Array.from({ length: 19 }, (_, i) => did(`w${i}`, daysAgo(37 - 2 * i), "Bench Press (Barbell)")); // the last one was yesterday
    await keepWorkouts(db as unknown as Sql, weeks);
    await pushNext();
    const { lighter, lifts } = (await loadPlan())!.today;
    expect([lighter?.skipped, lifts[0]!.sets, [...inHevy.values()].every((r) => r.notes.includes("Lighter week"))]).toEqual([false, 2, true]);
    expect(await saveLighter(daysAgo(200), false)).toBe(false);
    expect(await saveLighter(lighter!.from, false)).toBe(true);
    expect([(await loadPlan())!.today.lighter?.skipped, (await loadPlan())!.today.lifts[0]!.sets, [...inHevy.values()].some((r) => r.notes.includes("Lighter week"))]).toEqual([true, 4, false]); // a day with time left gets a fourth set
    expect(await saveLighter(lighter!.from, true)).toBe(true);
    expect((await loadPlan())!.today.lifts[0]!.sets).toBe(2);
  });

  it("goes on where it stopped after Hevy failed in the middle, without a second routine", async () => {
    const create = vi.mocked(HevyClient.prototype.createRoutine), good = create.getMockImplementation()!;
    create.mockImplementation(async (b) => { if (inHevy.size === 2) throw new HevyHttpError(500, "down"); return good(b); });
    vi.spyOn(HevyClient.prototype, "getAllRoutines").mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await pushNext()).toBe(false);
    expect((await loadPlan())!.hevy).toMatchObject({ ready: ["Legs 45 min", "Legs 60 min"], failed: true });
    create.mockImplementation(good);
    expect(await pushNext()).toBe(true);
    expect([inHevy.size, (await loadPlan())!.hevy!.failed]).toEqual([6, false]);
  });

  it("asks Hevy at once for a workout that Hevy has just reported", async () => {
    await pushNext();
    const start = new Date(Date.now() - 3_600_000).toISOString(), workout = { id: "new", title: "Push", start_time: start, end_time: new Date().toISOString(), updated_at: start, created_at: start, exercises: [{ title: "Bench Press (Barbell)", sets: [{ type: "normal", weight_kg: 60, reps: 10 }] }] };
    const get = vi.spyOn(HevyClient.prototype, "getWorkoutEventsSince").mockResolvedValue({ events: [{ type: "updated", workout }], truncated: false } as never);
    await pushNext();
    expect([get.mock.calls.length, holds("Upper 45 min")]).toEqual([0, "Push"]);
    await pushAfterWorkout();
    expect(holds("Upper 45 min")).toBe("Pull");
  });

  it("lets the legs wait after a run, on the page and in the note, and only there", async () => {
    await keepWorkouts(db as unknown as Sql, [did("w1", daysAgo(3), "Bench Press (Barbell)")]);
    expect((await loadPlan())!).toMatchObject({ next: 1, moved: null, noSports: false }); // the squat day
    const start = new Date(Date.now() - 4 * 3_600_000).toISOString(), end = new Date(Date.parse(start) + 40 * 60_000).toISOString();
    sports.now = [{ sport: "trail_running", start, end }];
    expect((await loadPlan())!).toMatchObject({ next: 2, today: { name: "Pull" }, moved: { legs: 1, did: "ran", minutes: 40, at: start, until: new Date(Date.parse(end) + 86_400_000).toISOString() } });
    expect((await loadPlan({ workout: 1 }))!.today.name).toBe("Squat day"); // the user can still choose it
    await pushNext();
    const notes = (t: string) => [...inHevy.values()].find((r) => r.title === t)!.notes;
    expect(notes("Legs 45 min")).toMatch(/^You ran, so do another workout before this one until \d+ \w+ at \d\d:\d\d\. Squat day, about/);
    expect(notes("Upper 45 min")).toMatch(/^Pull, about/);
    sports.now = null; // the weights still go to Hevy, and the page says what it does not know
    expect(await pushNext()).toBe(true);
    expect(notes("Legs 45 min")).toMatch(/^Squat day, about/);
    expect((await loadPlan())!).toMatchObject({ next: 1, moved: null, noSports: true });
  });
});
