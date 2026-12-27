import { expect, it } from "vitest";
import { partsOf, wishesOf } from "./gym-wishes";
import { weightText } from "./weight-units";

const answers = { workouts: 4, minutes: 45, parts: ["Biceps", "Back"], never: ["Squat (Barbell)"], barbell: 5, dumbbell: null };

it("turns the answers into wishes, with the steps in kilograms", () => {
  expect(wishesOf(answers, "kg")).toEqual({ workouts: 4, minutes: 45, more: ["biceps", "lats", "upperBack"], never: ["Squat (Barbell)"], steps: { barbell: 5 } });
  expect(wishesOf(answers, "lb")!.steps!.barbell).toBeCloseTo(2.268, 3);
  expect(partsOf(wishesOf(answers, "kg")!.more)).toEqual(["Back", "Biceps"]);
});

it("takes only what the page offers", () => {
  for (const wrong of [{ workouts: 9 }, { minutes: 44 }, { minutes: "45" }, { parts: ["Neck"] }, { parts: ["Biceps", "Back", "Chest", "Core"] }, { never: "Squat" }, { never: [7] }, { never: ["x".repeat(121)] }, { barbell: 3 }])
    expect(wishesOf({ ...answers, ...wrong }, "kg"), JSON.stringify(wrong).slice(0, 60)).toBeNull();
  expect(wishesOf(null, "kg")).toBeNull();
});

it("writes a weight in the unit of the user", () => {
  expect([weightText(66, "kg"), weightText(23.75, "kg"), weightText(45.359237, "lb"), weightText(20, "lb")]).toEqual(["66 kg", "23.8 kg", "100 lb", "44.1 lb"]);
});
