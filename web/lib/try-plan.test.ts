import { afterEach, describe, expect, it, vi } from "vitest";
import type { HevyWorkout } from "hevy2garmin/planner";
import { answersFrom, exercisesOf, halfYear, planFrom, swapped, swapsFor, tryView } from "./try-plan";

const NOW = Date.parse("2026-08-20T10:00:00Z"), DAY = 86_400_000;
const ex = (title: string, kg: number, reps = 10) => ({ title, sets: Array.from({ length: 3 }, () => ({ type: "normal", weight_kg: kg, reps })) });
const DAYS = [
  [ex("Bench Press (Barbell)", 80, 6), ex("Incline Bench Press (Dumbbell)", 26), ex("Lateral Raise (Dumbbell)", 10, 14), ex("Triceps Pushdown", 30, 12), ex("Chest Fly (Dumbbell)", 14, 12)],
  [ex("Squat (Barbell)", 100, 6), ex("Leg Press (Machine)", 150), ex("Seated Leg Curl (Machine)", 40, 12), ex("Seated Calf Raise", 40, 12), ex("Leg Extension (Machine)", 45, 12)],
  [ex("Lat Pulldown (Cable)", 60), ex("Seated Cable Row - Bar Grip", 55), ex("Bicep Curl (Dumbbell)", 14), ex("Face Pull", 20, 14), ex("Hammer Curl (Dumbbell)", 14)],
];
/** `n` workouts, one on every second day, the last one two days ago. */
const log = (n: number, minutes: number, days: HevyWorkout["exercises"][] = DAYS): HevyWorkout[] =>
  Array.from({ length: n }, (_, i) => {
    const start = NOW - (n - i) * 2 * DAY;
    return { start_time: new Date(start).toISOString(), end_time: new Date(start + minutes * 60_000).toISOString(), exercises: days[i % days.length]! };
  });
const now = new Date(NOW).toISOString();
const wishes = { workouts: 3, minutes: 45, more: [], never: [], steps: {} };

// These tests look for the best week with the real planner, which takes seconds on a busy machine.
describe("the plan from a visitor's log", { timeout: 60_000 }, () => {
  // Without the limit, 75 minutes with 15 sets gave workouts of one exercise, and 90 minutes gave no plan at all.
  it.each([35, 60, 75, 90, 120])("has real workouts when the visitor trains for %i minutes", async (minutes) => {
    const plan = await planFrom(wishes, log(60, minutes), now);
    if (typeof plan === "string") throw new Error(plan);
    for (const day of tryView(plan, log(60, minutes), now).days[45]!) expect(day.lifts.length).toBeGreaterThanOrEqual(3);
  });
  it("works for somebody new, and leaves the weights to them", async () => {
    const plan = await planFrom(wishes, [], now);
    if (typeof plan === "string") throw new Error(plan);
    const lifts = tryView(plan, [], now).days[45]!.flatMap((d) => d.lifts);
    expect(lifts.length).toBeGreaterThan(8);
    expect(lifts.every((l) => l.kg === undefined)).toBe(true);
  });
  it("works for exercises that the planner does not know, and for sets without weight or repetitions", async () => {
    const odd: HevyWorkout["exercises"][] = [[ex("My own strange lift", 20), { title: "Running", sets: [{ type: "normal", weight_kg: null, reps: null }] }]];
    expect(typeof (await planFrom(wishes, log(10, 60, odd), now))).toBe("object");
  });
  it("takes the weights and the exercises of the log, in every length", async () => {
    const mine = log(60, 60), plan = await planFrom(wishes, mine, now);
    if (typeof plan === "string") throw new Error(plan);
    const view = tryView(plan, mine, now), own = new Set(DAYS.flat().map((e) => e.title));
    expect(view.lengths).toEqual([30, 45, 60]);
    expect(Object.keys(view.days).map(Number)).toEqual([30, 45, 60]);
    const lifts = view.days[45]!.flatMap((d) => d.lifts);
    expect(lifts.filter((l) => own.has(l.title)).length).toBeGreaterThan(lifts.length / 2);
    expect(lifts.some((l) => l.kg && l.last)).toBe(true);
  });
  it("replaces an exercise only by one that the planner offers", async () => {
    const mine = log(30, 60), plan = await planFrom(wishes, mine, now);
    if (typeof plan === "string") throw new Error(plan);
    const from = plan.workouts[0]!.lifts[0]!.name, [to] = swapsFor(plan, mine, 0, from);
    const after = swapped(plan, mine, 0, from, to!.name, "missing", now)!;
    const names = after.workouts[0]!.lifts.map((l) => l.name);
    expect(names).toContain(to!.name);
    expect(names).not.toContain(from);
    expect(after.wishes).toEqual(plan.wishes);
    expect(swapped(plan, mine, 0, from, "Anything else", "missing", now)).toBeNull();
    expect(swapsFor(plan, mine, 9, from)).toEqual([]);
  });
});

describe("the answers that stand there first", () => {
  it("fit the log", () => {
    expect(answersFrom(log(60, 62), NOW)).toMatchObject({ workouts: 3, minutes: 60 });
    expect(answersFrom(log(4, 40), NOW)).toMatchObject({ workouts: 3, minutes: 45 });
    expect(answersFrom([], NOW)).toMatchObject({ workouts: 3, minutes: 45 });
  });
  it("offer the most frequent exercises first", () => {
    expect(exercisesOf(log(4, 60)).slice(0, 5).sort()).toEqual(DAYS[0]!.map((e) => e.title).sort());
  });
});

describe("the half year in Hevy", () => {
  afterEach(() => vi.unstubAllGlobals());
  const hevy = (pages: number, status = 200) => {
    const asked: number[] = [];
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const page = Number(new URL(String(url)).searchParams.get("page"));
      asked.push(page);
      // Ten workouts a page, one on every third day, the newest first, with words that nobody needs here.
      const workouts = Array.from({ length: 10 }, (_, i) => ({ ...log(1, 60)[0]!, start_time: new Date(NOW - ((page - 1) * 10 + i + 1) * 3 * DAY).toISOString(), title: "A private name", description: "A private note" }));
      return Response.json({ page, page_count: pages, workouts }, { status });
    });
    return asked;
  };

  it("stops at workouts that are too old, and keeps no names and notes", async () => {
    const asked = hevy(80), all = await halfYear("t", NOW);
    if (all === "ended") throw new Error("ended");
    expect(Math.max(...asked)).toBeLessThanOrEqual(9);
    expect(all).toHaveLength(60);
    expect(all[0]!.start_time < all[59]!.start_time).toBe(true);
    expect(JSON.stringify(all)).not.toContain("private");
  });
  it("reads one page when there is no more", async () => {
    expect(hevy(1).length).toBe(0);
    expect(await halfYear("t", NOW)).toHaveLength(10);
  });
  it("says when Hevy no longer takes the sign-in", async () => {
    hevy(1, 401);
    expect(await halfYear("t", NOW)).toBe("ended");
  });
});
