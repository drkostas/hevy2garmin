import { expect, it, vi } from "vitest";
import { HevyHttpError } from "hevy2garmin";
import type { Today } from "hevy2garmin/planner";
import { lengthsOf, sendSlot, slotsOf, toHevy, type Plan, type SlotState } from "./hevy-next";

const lift = (o: Partial<Today["lifts"][number]> = {}) => ({ name: "Bench", title: "Bench Press (Barbell)", sets: 2, reps: [8, 12] as [number, number], rest: 120, warmup: [], kg: 50, next: false, change: "up" as const, warmupSets: [{ kg: 30, reps: 8 }], ...o });
const day = (...lifts: ReturnType<typeof lift>[]): Today => ({ workout: 0, name: "Invented", minutes: 44, planned: 44, leftOut: [], lifts });
const ids = new Map([["Bench Press (Barbell)", "AAAA1111"]]);
const body = toHevy("Legs 45 min", day(lift()), ids);
const client = () => ({ createRoutine: vi.fn(async () => ({ routine: [{ id: "r1" }] }) as never), updateRoutine: vi.fn(async () => ({}) as never), getAllRoutines: vi.fn(async () => [] as { id: string; title: string; created_at: string }[]) });
const save = async () => {};

it("writes the warm-up, the sets, the repetitions and the rest in Hevy's shape", () => {
  expect(body.routine.exercises[0]).toEqual({ exercise_template_id: "AAAA1111", superset_id: null, rest_seconds: 120, notes: "More weight than last time.", sets: [
    { type: "warmup", weight_kg: 30, reps: 8 }, { type: "normal", weight_kg: 50, rep_range: { start: 8, end: 12 } }, { type: "normal", weight_kg: 50, rep_range: { start: 8, end: 12 } }] });
});

it("writes no weight that it does not know", () => {
  const [above, open] = toHevy("Legs 45 min", day(lift({ next: true }), lift({ kg: undefined, change: undefined, warmupSets: [] })), ids).routine.exercises;
  expect([above!.sets[1]!.weight_kg, above!.notes, open!.sets[0]!.weight_kg]).toEqual([null, "Take the next weight above 50 kg.", null]);
  expect(() => toHevy("Legs 45 min", day(lift({ title: "Unknown" })), ids)).toThrow("Unknown");
});

it("writes the notes in the unit of the user, and the lengths around the usual minutes", () => {
  expect(toHevy("Legs 45 min", day(lift({ next: true, kg: 45.359237 })), ids, null, "lb").routine.exercises[0]!.notes).toBe("Take the next weight above 100 lb.");
  const plan = (minutes?: number) => ({ workouts: [], ...(minutes ? { wishes: { workouts: 3, minutes } } : {}) }) as unknown as Plan;
  expect([lengthsOf(plan()), lengthsOf(plan(30)), lengthsOf(plan(75))]).toEqual([[30, 45, 60], [20, 30, 45], [60, 75, 90]]);
});

it("says how many repetitions bring the next weight, when its step is big", () => {
  const [e] = toHevy("Legs 45 min", day(lift({ kg: 12, change: "same", until: 13 })), ids).routine.exercises;
  expect([e!.notes, e!.sets[1]!.weight_kg]).toEqual(["Do 13 or more in each set, then the weight goes up.", 12]);
});

it("says what the short day leaves out, and names the routine after its kind and its length", () => {
  const { title, notes } = toHevy("Legs 30 min", { ...day(lift()), leftOut: ["Leg Curl"] }, ids).routine;
  expect([title, notes]).toEqual(["Legs 30 min", "Invented, about 44 minutes. Left out for the time: Leg Curl. This routine changes after you do it."]);
});

it("says in a lighter week to stop early, and says nothing of it when the user trains as usual", () => {
  const week = { from: "2026-03-01T18:00:00.000Z", last: "2026-03-07T18:00:00.000Z", until: "2026-03-08T06:00:00.000Z", skipped: false };
  const write = (skipped: boolean) => toHevy("Legs 45 min", { ...day(lift({ reps: [8, 8], change: "same" })), lighter: { ...week, skipped } }, ids).routine;
  expect(write(false).notes).toBe("Invented, about 44 minutes. Lighter week, with fewer sets and the same weights. This routine changes after you do it.");
  expect(write(false).exercises[0]).toMatchObject({ notes: "Lighter week. Stop at 8, also when you can do more.", sets: [{}, { rep_range: { start: 8, end: 8 } }, {}] });
  expect([write(true).notes, write(true).exercises[0]!.notes]).toEqual(["Invented, about 44 minutes. This routine changes after you do it.", null]);
});

it("never writes the same thing twice", async () => {
  const c = client(), first = await sendSlot(c, {}, body, save);
  expect(first).toMatchObject({ id: "r1" });
  expect(await sendSlot(c, first, body, save)).toBe(first);
  await sendSlot(c, first, toHevy("Legs 45 min", day(lift({ kg: 52.5 })), ids), save);
  expect(c.createRoutine).toHaveBeenCalledTimes(1);
  expect(c.updateRoutine).toHaveBeenCalledTimes(1);
  expect(c.updateRoutine).toHaveBeenCalledWith("r1", expect.anything());
});

it("does not bring back a routine that the user deleted", async () => {
  const c = client();
  c.updateRoutine.mockRejectedValue(new HevyHttpError(404, "gone"));
  const gone = await sendSlot(c, { id: "r1", sent: "old" }, body, save);
  expect(gone).toEqual({ gone: true });
  await sendSlot(c, gone, body, save);
  expect(c.createRoutine).not.toHaveBeenCalled();
});

it("finds its own routine again when the answer to the create was lost, and never takes the user's own one", async () => {
  const c = client(), saved: SlotState[] = [];
  c.createRoutine.mockRejectedValueOnce(new Error("connection lost"));
  await expect(sendSlot(c, {}, body, async (s) => saved.push(s))).rejects.toThrow("connection lost");
  expect(saved).toEqual([{ creating: expect.any(String) }]);
  const own = { id: "own", title: "Legs 45 min", created_at: new Date(Date.now() - 300_000).toISOString() };
  c.getAllRoutines.mockResolvedValue([own, { id: "r9", title: "Legs 45 min", created_at: new Date().toISOString() }]);
  expect((await sendSlot(c, saved[0]!, body, save)).id).toBe("r9");
  expect(c.createRoutine).toHaveBeenCalledTimes(1);
  c.getAllRoutines.mockResolvedValue([own]);
  expect((await sendSlot(c, saved[0]!, body, save)).id).toBe("r1");
  expect(c.updateRoutine).not.toHaveBeenCalledWith("own", expect.anything());
});

const plan = (...groups: (string | undefined)[]) => ({ workouts: groups.map((group, i) => ({ name: `W${i}`, lifts: [], group })) }) as unknown as Plan;

it("offers each kind at three lengths, with the workout of that kind that was done longest ago", () => {
  const upperTwice = slotsOf(plan("Upper", "Legs", "Upper", "Legs"), { next: 1, last: ["2026-03-01", null, null, null] });
  expect(upperTwice.map((s) => `${s.title}: ${s.workout}`)).toEqual(["Upper 30 min: 2", "Upper 45 min: 2", "Upper 60 min: 2", "Legs 30 min: 1", "Legs 45 min: 1", "Legs 60 min: 1"]);
  expect(slotsOf(plan("Upper", "Legs", "Upper", "Legs"), { next: 1, last: ["2026-03-01", null, "2026-03-02", null] })[0]!.workout).toBe(0);
});

it("offers only the next workout when the plan names no kinds", () => {
  expect(slotsOf(plan(undefined, undefined), { next: 1, last: ["2026-03-01", null] })).toEqual([30, 45, 60].map((minutes) => ({ title: `My gym plan ${minutes} min`, workout: 1, minutes })));
});
