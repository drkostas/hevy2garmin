import { beforeEach, expect, it, vi } from "vitest";
import { HevyClient } from "hevy2garmin";
import { isReason, problemOf, readNew } from "./gym-plan";
import { readWorkoutsStep } from "./workout-sets";

vi.mock("./workout-sets", () => ({ loadSetsState: vi.fn(), readWorkoutsStep: vi.fn() }));
const step = vi.mocked(readWorkoutsStep);
beforeEach(() => step.mockReset());

it("reads a long history step by step until Hevy has nothing older", async () => {
  step.mockResolvedValueOnce({ saved: 50, complete: false }).mockResolvedValueOnce({ saved: 50, complete: false }).mockResolvedValue({ saved: 3, complete: true });
  expect(await readNew({} as never, {} as never)).toBe(true);
  expect(step).toHaveBeenCalledTimes(3);
});

it("stops after a while in a very long history, and says that it is not at the end", async () => {
  step.mockResolvedValue({ saved: 50, complete: false });
  expect(await readNew({} as never, {} as never)).toBe(false);
  expect(step).toHaveBeenCalledTimes(8);
});

it("knows the three reasons and nothing else", () => {
  expect(["busy", "missing", "disliked", "toString", "", null].map(isReason)).toEqual([true, true, true, false, false, false]);
});

it("tells a refused key from no answer, and never repeats the error's own text", async () => {
  const answers = (status: number) => new HevyClient("invented-key", undefined, { fetchImpl: async () => new Response("{}", { status }), retryBackoffMs: 0 } as never).getWorkouts(1, 10).then(() => null, problemOf);
  expect([await answers(401), await answers(403), await answers(404)]).toEqual(["refused", "refused", "silent"]);
  for (const e of [new Error("fetch failed"), new TypeError("invented-key is an invalid header value"), "401"]) expect(problemOf(e)).toBe("silent");
});
