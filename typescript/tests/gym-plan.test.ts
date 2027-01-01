import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { didSport, gymPlan, isReason, problemOf, untilText, type PlanHost, type PlanKey, type PlanLog } from "../src/gym-plan";
import { HevyClient } from "../src/hevy";
import type { HevyWorkout } from "../src/planner";

it("knows the three reasons and nothing else", () => {
  expect(["busy", "missing", "disliked", "toString", "", null].map(isReason)).toEqual([true, true, true, false, false, false]);
});

it("tells a refused key from no answer, and never repeats the error's own text", async () => {
  const answers = (status: number) => new HevyClient("invented-key", undefined, { fetchImpl: async () => new Response("{}", { status }), retryBackoffMs: 0 } as never).getWorkouts(1, 10).then(() => null, problemOf);
  expect([await answers(401), await answers(403), await answers(404)]).toEqual(["refused", "refused", "silent"]);
  for (const e of [new Error("fetch failed"), new TypeError("invented-key is an invalid header value"), "401"]) expect(problemOf(e)).toBe("silent");
});

it("knows the sports for the legs, and one form of a time", () => {
  expect(["running", "treadmill_running", "kiteboarding_v2", "yoga", "strength_training"].map(didSport)).toEqual(["ran", "ran", "went kitesurfing", undefined, undefined]);
  expect(untilText("2026-03-21T06:40:00Z", "Europe/Rome")).toBe("21 Mar at 07:40");
});

/** An app that keeps everything in memory, with a stand-in for Hevy. The person is invented. */
function app(over: Partial<PlanHost> = {}) {
  const store = new Map<PlanKey, unknown>(), hevy = new Map<string, any>(), log: HevyWorkout[] = [], asked: boolean[] = [];
  let ids = 0;
  const client = {
    createRoutine: vi.fn(async (b: any) => { const id = `r${++ids}`; hevy.set(id, b.routine); return { routine: [{ id }] } as any; }),
    updateRoutine: vi.fn(async (id: string, b: any) => { hevy.set(id, b.routine); return {} as any; }),
    getAllRoutines: vi.fn(async () => [...hevy].map(([id, r]) => ({ id, title: r.title, created_at: new Date().toISOString() })) as any[]),
    // Hevy knows every exercise that somebody asks for.
    getExerciseTemplates: vi.fn(async () => ({ exercise_templates: (store.get("plan") as any).workouts.flatMap((w: any) => w.lifts.map((l: any) => ({ title: l.title, id: `id of ${l.title}` }))), page_count: 1 })),
  };
  const host: PlanHost = {
    read: async (key) => structuredClone(store.get(key) ?? null),
    write: async (key, value) => { if (value === null) store.delete(key); else store.set(key, structuredClone(value)); },
    log: async (_made, now): Promise<PlanLog> => { asked.push(now); return { log, at: null, problem: null }; },
    sessions: async () => [], client: async () => client as never, ...over,
  };
  return { plan: gymPlan(host), store, hevy, client, log, asked };
}
const WISHES = { workouts: 3, minutes: 45 };

describe("the plan of one user", () => {
  // Planning takes seconds, so it runs once and each test begins with this plan.
  const first = app();
  let reason: string | null;
  const planned = (over?: Partial<PlanHost>) => { const a = app(over); a.store.set("plan", structuredClone({ ...(first.store.get("draft") as object), made: new Date().toISOString() })); return a; };
  beforeAll(async () => { reason = await first.plan.makeDraft(WISHES); }, 120_000);
  afterEach(() => vi.restoreAllMocks());

  it("shows a draft first, and the plan only after the user takes it", async () => {
    const { plan, store } = app();
    expect(await plan.load()).toBeNull();
    expect(await plan.takeDraft()).toBe(false);
    expect(reason).toBeNull();
    store.set("draft", structuredClone(first.store.get("draft")));
    expect([await plan.load(), (await plan.questions()).draft?.workouts.length, (await plan.questions()).hasPlan]).toEqual([null, 3, false]);
    expect(await plan.takeDraft()).toBe(true);
    const view = (await plan.load())!;
    expect([view.row.length, store.has("draft")]).toEqual([3, false]);
    // Each workout of the row brings its own exercises, and the shown one brings the same as the page does.
    expect(view.row.every((w) => w.lifts.length > 0)).toBe(true);
    expect(view.row[view.today.workout]!.lifts).toEqual(view.today.lifts);
  });

  it("writes nothing to Hevy until it is switched on, and then its own routines once", async () => {
    const { plan, hevy, client } = planned();
    expect(hevy.size).toBe(0);
    expect(await plan.setOn(true)).toBe(true);
    const n = hevy.size;
    expect([...hevy.values()].every((r) => / \d+ min$/.test(r.title))).toBe(true);
    expect((await plan.load())!.hevy!.ready).toHaveLength(n);
    await plan.push();
    expect([hevy.size, client.updateRoutine.mock.calls.length]).toEqual([n, 0]);
  });

  it("offers a replacement, takes only one of those, and never plans a disliked exercise again", async () => {
    const { plan } = planned();
    const from = (await plan.load())!.today.lifts[0]!.name, [to] = await plan.replacements(0, from);
    expect(await plan.replace(0, from, "Not an exercise", "busy")).toBe(false);
    expect(await plan.replace(0, from, to!.name, "disliked")).toBe(true);
    const names = (await plan.load({ workout: 0, minutes: 90 }))!.today.lifts.map((l) => l.name);
    expect([names.includes(to!.name), names.includes(from)]).toEqual([true, false]);
    expect(await plan.replacements(99, from)).toEqual([]);
  });

  it("asks for new workouts after one was logged, and never throws into a sync", async () => {
    const { plan, asked, store } = planned();
    await plan.afterWorkout();
    expect(asked).toEqual([]); // nothing is switched on
    await plan.setOn(true);
    asked.length = 0; await plan.afterWorkout();
    expect(asked).toEqual([true]);
    const broken = app({ read: async () => { throw new Error("no database"); } });
    await expect(broken.plan.afterWorkout()).resolves.toBeUndefined();
    expect(store.has("hevy")).toBe(true);
  });

  it("writes to Hevy only while the app holds its own lock", async () => {
    let inside = 0;
    const seen: number[] = [], { plan, client } = planned({ alone: async (work) => { inside++; try { return await work(); } finally { inside--; } } });
    const make = client.createRoutine.getMockImplementation()!;
    client.createRoutine.mockImplementation(async (b) => { seen.push(inside); return make(b); });
    await Promise.all([plan.setOn(true), plan.push()]);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([1]));
  });

  it("says that the runs could not be read, and ignores a sport that is not for the legs", async () => {
    const now = Date.now(), yoga = { sport: "yoga", start: new Date(now - 7_200_000).toISOString(), end: new Date(now - 3_600_000).toISOString() };
    const none = planned({ sessions: async () => null }), calm = planned({ sessions: async () => [yoga] });
    expect([(await none.plan.load())!.noSports, (await calm.plan.load())!.noSports, (await calm.plan.load())!.moved]).toEqual([true, false, null]);
  });
});
