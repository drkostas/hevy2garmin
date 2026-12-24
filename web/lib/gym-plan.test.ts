import { expect, it, vi } from "vitest";
import { HevyClient } from "hevy2garmin";
import { isReason, problemOf, refreshLog, type GymLog } from "./gym-plan";

const now = new Date("2026-03-20T10:00:00Z");
const workout = (id: string, date: string, reps = 10) => ({ id, title: "Invented", start_time: `${date}T18:00:00Z`, end_time: `${date}T18:45:00Z`, exercises: [{ title: "Bench Press (Barbell)", notes: "private", sets: [{ type: "normal", weight_kg: 50, reps, rpe: 8 }] }] });
const client = (o: { pages?: ReturnType<typeof workout>[][]; events?: unknown[]; truncated?: boolean }) => ({
  getWorkouts: vi.fn(async (page = 1) => ({ workouts: o.pages?.[page - 1] ?? [], page_count: o.pages?.length ?? 0 })),
  getWorkoutEventsSince: vi.fn(async () => ({ events: (o.events ?? []) as never[], truncated: o.truncated ?? false })),
});
const ids = (l: GymLog) => l.workouts.map((w) => w.id);

it("reads the recent workouts the first time, and stops at the old ones", async () => {
  const c = client({ pages: [[workout("b", "2026-03-18"), workout("a", "2026-03-10")], [workout("old", "2025-01-10")], [workout("older", "2024-01-10")]] });
  const log = await refreshLog(c, null, now);
  expect(ids(log)).toEqual(["a", "b"]);
  expect(c.getWorkouts).toHaveBeenCalledTimes(2);
  expect(log.at).toBe(now.toISOString());
  expect(JSON.stringify(log)).not.toContain("private"); // only what the planner reads is stored
});

it("asks only for the changes later, and the newest change wins", async () => {
  const old = await refreshLog(client({ pages: [[workout("a", "2026-03-10"), workout("gone", "2026-03-09")]] }), null, new Date("2026-03-11T10:00:00Z"));
  const c = client({ events: [{ type: "updated", workout: workout("a", "2026-03-10", 12) }, { type: "deleted", id: "gone" }, { type: "updated", workout: workout("a", "2026-03-10", 11) }, { type: "updated", workout: workout("new", "2026-03-19") }] });
  const log = await refreshLog(c, old, now);
  expect(ids(log)).toEqual(["a", "new"]);
  expect(log.workouts[0]!.exercises[0]!.sets[0]!.reps).toBe(12);
  expect(c.getWorkoutEventsSince).toHaveBeenCalledWith(old.at, { maxPages: 5 });
  expect(c.getWorkouts).not.toHaveBeenCalled();
});

it("reads everything again when Hevy has more changes than were read", async () => {
  const c = client({ truncated: true, pages: [[workout("a", "2026-03-10")]] });
  expect(ids(await refreshLog(c, { at: "2026-03-01T00:00:00Z", workouts: [] }, now))).toEqual(["a"]);
});

it("knows the three reasons and nothing else", () => {
  expect(["busy", "missing", "disliked", "toString", "", null].map(isReason)).toEqual([true, true, true, false, false, false]);
});

it("tells a refused key from no answer, and never repeats the error's own text", async () => {
  const answers = (status: number) => new HevyClient("invented-key", undefined, { fetchImpl: async () => new Response("{}", { status }), retryBackoffMs: 0 } as never).getWorkouts(1, 10).then(() => null, problemOf);
  expect([await answers(401), await answers(403), await answers(404)]).toEqual(["refused", "refused", "silent"]);
  for (const e of [new Error("fetch failed"), new TypeError("invented-key is an invalid header value"), "401"]) expect(problemOf(e)).toBe("silent");
});
