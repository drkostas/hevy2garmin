import { describe, it, expect } from "vitest";
import { unmappedExercises, lookupExercise, UNKNOWN_CATEGORY, type CustomMappings } from "../src";

/**
 * The unmapped list, against the real tables: an exercise is listed when it
 * would reach Garmin as Unknown, and never when the user has mapped it.
 */
const wk = (exercises: Array<Record<string, unknown>>) => ({ exercises });
const UNKNOWN_A = "Zorbing Machine Press";
const UNKNOWN_B = "Quokka Hold";

describe("unmappedExercises", () => {
  it("the test names really are unknown, and the known ones known", () => {
    expect(lookupExercise(UNKNOWN_A).category).toBe(UNKNOWN_CATEGORY);
    expect(lookupExercise(UNKNOWN_B).category).toBe(UNKNOWN_CATEGORY);
    expect(lookupExercise("Bench Press (Barbell)").category).toBe(0);
  });

  it("counts only exercises that would be Unknown, most frequent first, then by name", () => {
    const workouts = [
      wk([{ title: "Bench Press (Barbell)" }, { title: UNKNOWN_B }]),
      wk([{ title: UNKNOWN_B }, { title: UNKNOWN_A }]),
      wk([{ title: "Squat (Barbell)" }]),
    ];
    expect(unmappedExercises(workouts)).toEqual([
      { name: UNKNOWN_B, count: 2 },
      { name: UNKNOWN_A, count: 1 },
    ]);
  });

  it("a name the table lacks but whose template id is known is not listed", () => {
    expect(unmappedExercises([wk([{ title: "Curl de bíceps", exercise_template_id: "3BC06AD3" }])])).toEqual([]);
  });

  it("a user-mapped name is never listed: exact, by case, or by its letters and digits", () => {
    const custom: CustomMappings = { [UNKNOWN_A]: [28, 0], "quokka-hold!": [19, 0] };
    const workouts = [wk([{ title: UNKNOWN_A }, { title: UNKNOWN_A.toUpperCase() }, { title: "Quokka Hold" }])];
    expect(unmappedExercises(workouts, custom)).toEqual([]);
  });

  it("a name mapped to Unknown on purpose is not listed either", () => {
    expect(unmappedExercises([wk([{ title: UNKNOWN_A }])], { [UNKNOWN_A]: [UNKNOWN_CATEGORY, 0] })).toEqual([]);
  });

  it("reads `name` when there is no title, and skips blanks, non-objects and missing lists", () => {
    const workouts = [wk([{ name: UNKNOWN_A }, { title: "  " }, {}]), { exercises: [null, "x"] }, { exercises: undefined }, {}];
    expect(unmappedExercises(workouts as never)).toEqual([{ name: UNKNOWN_A, count: 1 }]);
  });
});
