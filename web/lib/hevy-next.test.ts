import { expect, it, vi } from "vitest";
import { HevyHttpError } from "hevy2garmin";
import type { Today } from "hevy2garmin/planner";
import { sendNext, toHevy, turnOf, type NextState } from "./hevy-next";

const lift = (o: Partial<Today["lifts"][number]> = {}) => ({ name: "Bench", title: "Bench Press (Barbell)", sets: 2, reps: [8, 12] as [number, number], rest: 120, warmup: [], kg: 50, next: false, change: "up" as const, warmupSets: [{ kg: 30, reps: 8 }], ...o });
const day = (...lifts: ReturnType<typeof lift>[]): Today => ({ workout: 0, name: "Invented", minutes: 44, planned: 44, leftOut: [], lifts });
const ids = new Map([["Bench Press (Barbell)", "AAAA1111"]]);
const body = toHevy(day(lift()), ids);
const client = () => ({ createRoutine: vi.fn(async () => ({ routine: [{ id: "r1" }] }) as never), updateRoutine: vi.fn(async () => ({}) as never), getAllRoutines: vi.fn(async () => [] as { id: string; title: string }[]) });
const save = async () => {};

it("writes the warm-up, the sets, the repetitions and the rest in Hevy's shape", () => {
  expect(body.routine.exercises[0]).toEqual({ exercise_template_id: "AAAA1111", superset_id: null, rest_seconds: 120, notes: "More weight than last time.", sets: [
    { type: "warmup", weight_kg: 30, reps: 8 }, { type: "normal", weight_kg: 50, rep_range: { start: 8, end: 12 } }, { type: "normal", weight_kg: 50, rep_range: { start: 8, end: 12 } }] });
});

it("writes no weight that it does not know", () => {
  const [above, open] = toHevy(day(lift({ next: true }), lift({ kg: undefined, change: undefined, warmupSets: [] })), ids).routine.exercises;
  expect([above!.sets[1]!.weight_kg, above!.notes, open!.sets[0]!.weight_kg]).toEqual([null, "Take the next weight above 50 kg.", null]);
  expect(() => toHevy(day(lift({ title: "Unknown" })), ids)).toThrow("Unknown");
});

it("says how many repetitions bring the next weight, when its step is big", () => {
  const [e] = toHevy(day(lift({ kg: 12, change: "same", until: 13 })), ids).routine.exercises;
  expect([e!.notes, e!.sets[1]!.weight_kg]).toEqual(["Do 13 or more in each set, then the weight goes up.", 12]);
});

it("does nothing while it is off, and never writes the same thing twice", async () => {
  const c = client();
  expect(await sendNext(c, { on: false }, body, save)).toEqual({ on: false });
  expect(c.createRoutine).not.toHaveBeenCalled();
  const first = await sendNext(c, { on: true }, body, save);
  expect(first).toMatchObject({ on: true, id: "r1" });
  expect(await sendNext(c, first, body, save)).toBe(first);
  await sendNext(c, first, toHevy(day(lift({ kg: 52.5 })), ids), save);
  expect(c.createRoutine).toHaveBeenCalledTimes(1);
  expect(c.updateRoutine).toHaveBeenCalledTimes(1);
  expect(c.updateRoutine).toHaveBeenCalledWith("r1", expect.anything());
});

it("does not bring back a routine that the user deleted", async () => {
  const c = client();
  c.updateRoutine.mockRejectedValue(new HevyHttpError(404, "gone"));
  const gone = await sendNext(c, { on: true, id: "r1", sent: "old" }, body, save);
  expect(gone).toMatchObject({ on: true, gone: true });
  await sendNext(c, gone, body, save);
  expect(c.createRoutine).not.toHaveBeenCalled();
});

it("finds its own routine again when the answer to the create was lost", async () => {
  const c = client(), saved: NextState[] = [];
  c.createRoutine.mockRejectedValueOnce(new Error("connection lost"));
  await expect(sendNext(c, { on: true }, body, async (s) => saved.push(s))).rejects.toThrow("connection lost");
  expect(saved).toEqual([{ on: true, creating: true }]);
  c.getAllRoutines.mockResolvedValue([{ id: "other", title: "Legs" }, { id: "r9", title: "My gym plan" }]);
  expect((await sendNext(c, saved[0]!, body, save)).id).toBe("r9");
  expect(c.createRoutine).toHaveBeenCalledTimes(1);
});

it("names a new turn after each logged workout", () => {
  expect(turnOf({ next: 1, last: ["2026-03-01", null] })).not.toBe(turnOf({ next: 1, last: ["2026-03-08", null] }));
});
