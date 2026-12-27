import { describe, expect, it } from "vitest";
import { oneDrawing } from "./drawings";
import type { DrawnSet } from "./mountains";

const set = (e: number, kg: number, more = false): DrawnSet => ({ e, kg, reps: 8, secs: null, more });

describe("a workout of the plan", () => {
  const fills = (behind?: DrawnSet[][]) => oneDrawing([set(0, 60), set(1, 20, true)], "plan", false, undefined, behind).shapes.map((s) => s.fill);

  it("has snow where the weight is the one of last time, and yellow where it is more", () => expect(fills()).toEqual(["m1", "snow", "m2", "hot"]));
  it("stands before the other workouts, which are pale", () => {
    expect(fills([[set(0, 100)], [set(0, 80)]])).toEqual(["far-1", "far-2", "m1", "snow", "m2", "hot"]);
    expect(fills([[]])).toEqual(fills());
  });
  it("breaks no number without a weight", () => {
    const bare: DrawnSet = { e: 0, kg: null, reps: null, secs: null };
    expect(JSON.stringify(oneDrawing([bare], "plan", true, undefined, [[bare]]))).not.toMatch(/NaN|null,|Infinity/);
  });
});
