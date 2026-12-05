import { describe, it, expect } from "vitest";
import { routineToGarminWorkout, ROUTINE_DESC_MARKER, type HevyRoutine } from "../../src/routines/builder";
import { fitExerciseStrings } from "../../src/exercise-strings";

type Step = Record<string, unknown>;

const routine = {
  id: "r1",
  title: "Push Day",
  notes: "chest + tris",
  exercises: [
    {
      title: "Bench Press (Barbell)",
      rest_seconds: 90,
      sets: [
        { type: "warmup", reps: 10, weight_kg: 40 },
        { type: "normal", reps: 5, weight_kg: 80 },
        { type: "normal", reps: 5, weight_kg: 80 },
      ],
    },
  ],
};

function topSteps(r: HevyRoutine, opts = {}): Step[] {
  const w = routineToGarminWorkout(r, opts);
  return (w.workoutSegments as Array<{ workoutSteps: Step[] }>)[0].workoutSteps;
}

const key = (s: Step) => (s.stepType as { stepTypeKey: string }).stepTypeKey;

/** Every step's stepOrder in document order, children included. */
function allOrders(steps: Step[]): number[] {
  return steps.flatMap((s) => [s.stepOrder as number, ...allOrders((s.workoutSteps as Step[]) ?? [])]);
}

describe("routineToGarminWorkout", () => {
  it("builds a strength workout; the warmup stays its own step and identical working sets become a repeat block", () => {
    const w = routineToGarminWorkout(routine);
    expect(w.workoutName).toBe("Push Day");
    expect((w.sportType as { sportTypeKey: string }).sportTypeKey).toBe("strength_training");
    const steps = topSteps(routine);
    // warmup, rest, repeat(2 × [interval, rest]).
    expect(steps.map(key)).toEqual(["warmup", "rest", "repeat"]);
    const group = steps[2];
    expect(group).toMatchObject({
      type: "RepeatGroupDTO",
      numberOfIterations: 2,
      endConditionValue: 2,
      endCondition: { conditionTypeKey: "iterations" },
      // the last set of the exercise has no rest after it, as before
      skipLastRestStep: true,
      smartRepeat: false,
    });
    const children = group.workoutSteps as Step[];
    expect(children.map(key)).toEqual(["interval", "rest"]);
    expect(children.every((c) => c.childStepId === group.childStepId)).toBe(true);
    // working set: weight in kg, reps end-condition
    expect(children[0]).toMatchObject({ weightValue: 80, endConditionValue: 5 });
    expect((children[0].weightUnit as { unitKey: string }).unitKey).toBe("kilogram");
    expect(children[1]).toMatchObject({ endConditionValue: 90 });
  });

  it("keeps the provenance marker in the description and converts to pounds when asked", () => {
    const w = routineToGarminWorkout(routine, { weightUnit: "pound" });
    expect(String(w.description)).toContain(ROUTINE_DESC_MARKER);
    const set = (topSteps(routine, { weightUnit: "pound" })[2].workoutSteps as Step[])[0];
    // 80 kg → ~176.37 lb
    expect(set.weightValue).toBeCloseTo(176.37, 1);
    expect((set.weightUnit as { unitKey: string }).unitKey).toBe("pound");
  });

  it("no rest_seconds → no rest steps, inside or outside the block", () => {
    const noRest = { ...routine, exercises: [{ ...routine.exercises[0], rest_seconds: null }] };
    const steps = topSteps(noRest);
    expect(steps.map(key)).toEqual(["warmup", "repeat"]);
    expect((steps[1].workoutSteps as Step[]).map(key)).toEqual(["interval"]);
    expect(steps[1].skipLastRestStep).toBe(false);
  });

  it("three identical sets are one block of three, as in the routine from #727", () => {
    const r: HevyRoutine = {
      title: "Fortalecimento",
      exercises: [{ title: "Bulgarian Split Squat (Dumbbell)", rest_seconds: 90, sets: [1, 2, 3].map(() => ({ type: "normal", reps: 8, weight_kg: 16 })) }],
    };
    const steps = topSteps(r);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 3, skipLastRestStep: true });
    expect((steps[0].workoutSteps as Step[])[0]).toMatchObject({ endConditionValue: 8, weightValue: 16 });
  });

  it("sets that differ stay separate steps with a rest between each", () => {
    const r: HevyRoutine = {
      exercises: [{ title: "Squat (Barbell)", rest_seconds: 120, sets: [
        { type: "normal", reps: 5, weight_kg: 100 },
        { type: "normal", reps: 5, weight_kg: 105 },
        { type: "normal", reps: 3, weight_kg: 105 },
      ] }],
    };
    expect(topSteps(r).map(key)).toEqual(["interval", "rest", "interval", "rest", "interval"]);
  });

  it("an exercise with variable reps keeps each set, not a repeat block (#800)", () => {
    const r: HevyRoutine = {
      exercises: [{ title: "Lat Pulldown (Cable)", rest_seconds: 90, sets: [
        { type: "normal", reps: 10, weight_kg: 50 },
        { type: "normal", reps: 8, weight_kg: 50 },
        { type: "normal", reps: 8, weight_kg: 50 },
      ] }],
    };
    const steps = topSteps(r);
    // 10, 8, 8 is not a uniform exercise, so the trailing 8s must not collapse
    // into a repeat block. Three flat sets, a rest between each.
    expect(steps.map(key)).toEqual(["interval", "rest", "interval", "rest", "interval"]);
    expect(steps.some((s) => s.type === "RepeatGroupDTO")).toBe(false);
    expect(steps.filter((s) => key(s) === "interval").map((s) => s.endConditionValue)).toEqual([10, 8, 8]);
  });

  it("an exercise with varied working sets stays flat, even where some sets repeat (#800)", () => {
    const r: HevyRoutine = {
      exercises: [{ title: "Deadlift (Barbell)", rest_seconds: 60, sets: [
        { type: "normal", reps: 5, weight_kg: 100 },
        { type: "normal", reps: 5, weight_kg: 100 },
        { type: "normal", reps: 3, weight_kg: 120 },
        { type: "normal", reps: 3, weight_kg: 120 },
      ] }],
    };
    const steps = topSteps(r);
    // The working sets are not all identical, so each is its own step with a rest
    // between, and the last set of the workout has none after it (#800).
    expect(steps.map(key)).toEqual(["interval", "rest", "interval", "rest", "interval", "rest", "interval"]);
    expect(steps.some((s) => s.type === "RepeatGroupDTO")).toBe(false);
    expect(steps.filter((s) => key(s) === "interval").map((s) => s.endConditionValue)).toEqual([5, 5, 3, 3]);
  });

  it("numbers every step once, in order, across exercises, and gives each block its own childStepId", () => {
    const r: HevyRoutine = {
      exercises: [
        routine.exercises[0],
        { title: "Plank", rest_seconds: 30, sets: [{ type: "normal", duration_seconds: 60 }, { type: "normal", duration_seconds: 60 }] },
      ],
    };
    const steps = topSteps(r);
    const orders = allOrders(steps);
    expect(orders).toEqual(orders.map((_, i) => i + 1));
    const groups = steps.filter((s) => s.type === "RepeatGroupDTO");
    expect(groups.map((g) => g.childStepId)).toEqual([1, 2]);
    // only the block that ends the workout skips its last rest (#730)
    expect(groups.map((g) => g.skipLastRestStep)).toEqual([false, true]);
    // timed sets group too, and end on time
    expect((groups[1].workoutSteps as Step[])[0]).toMatchObject({ endCondition: { conditionTypeKey: "time" }, endConditionValue: 60 });
  });

  it("keeps the rest after an exercise's last set when another exercise follows (#730)", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Pull Up", rest_seconds: 90, sets: [{ type: "normal", reps: 10 }] },
        { title: "Lat Pulldown (Cable)", rest_seconds: 60, sets: [1, 2].map(() => ({ type: "normal", reps: 10, weight_kg: 50 })) },
        { title: "Hip Abduction (Machine)", rest_seconds: 45, sets: [1, 2].map(() => ({ type: "normal", reps: 12, weight_kg: 40 })) },
        { title: "Cable Core Press", rest_seconds: 45, sets: [1, 2, 3].map(() => ({ type: "normal", reps: 10, weight_kg: 5 })) },
      ],
    };
    const steps = topSteps(r);
    expect(steps.map(key)).toEqual(["interval", "rest", "repeat", "repeat", "repeat"]);
    expect(steps[1]).toMatchObject({ endConditionValue: 90 });
    expect(steps.filter((s) => s.type === "RepeatGroupDTO").map((g) => g.skipLastRestStep)).toEqual([false, false, true]);
  });

  it("an exercise with no sets does not count as the last one", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Squat (Barbell)", rest_seconds: 120, sets: [1, 2].map(() => ({ type: "normal", reps: 5, weight_kg: 100 })) },
        { title: "Stretching", rest_seconds: 30, sets: [] },
      ],
    };
    expect(topSteps(r)[0]).toMatchObject({ type: "RepeatGroupDTO", skipLastRestStep: true });
  });

  it("a single set is a plain step with no rest after it", () => {
    const r: HevyRoutine = { exercises: [{ title: "Pull Up", rest_seconds: 90, sets: [{ type: "normal", reps: 10 }] }] };
    expect(topSteps(r).map(key)).toEqual(["interval"]);
  });

  it("a uniform superset becomes one repeat block holding both exercises and the rest (#806)", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Bench Press (Barbell)", rest_seconds: 90, superset_id: 1, sets: [1, 2, 3].map(() => ({ type: "normal", reps: 10, weight_kg: 60 })) },
        { title: "Bent Over Row (Barbell)", rest_seconds: 90, superset_id: 1, sets: [1, 2, 3].map(() => ({ type: "normal", reps: 12, weight_kg: 50 })) },
      ],
    };
    const steps = topSteps(r);
    // The whole superset is one "3 rounds" block, as Garmin's own editor builds it.
    expect(steps.map(key)).toEqual(["repeat"]);
    const group = steps[0];
    expect(group).toMatchObject({
      type: "RepeatGroupDTO",
      numberOfIterations: 3,
      endConditionValue: 3,
      endCondition: { conditionTypeKey: "iterations" },
      // the workout ends on this block, so its last round has no rest after it (#730)
      skipLastRestStep: true,
      smartRepeat: false,
    });
    const children = group.workoutSteps as Step[];
    // one step per member, then the shared rest, all tagged with the block's id
    expect(children.map(key)).toEqual(["interval", "interval", "rest"]);
    expect(children.every((c) => c.childStepId === group.childStepId)).toBe(true);
    // each member keeps its own reps and weight
    expect(children[0]).toMatchObject({ endConditionValue: 10, weightValue: 60 });
    expect(children[1]).toMatchObject({ endConditionValue: 12, weightValue: 50 });
    expect(children[2]).toMatchObject({ endConditionValue: 90 });
    // every step numbered once, in order, the block first then its children
    const orders = allOrders(steps);
    expect(orders).toEqual(orders.map((_, i) => i + 1));
  });

  it("a uniform superset keeps its rest when another exercise follows (#806/#730)", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Incline Bench Press (Dumbbell)", rest_seconds: 75, superset_id: 4, sets: [1, 2].map(() => ({ type: "normal", reps: 10, weight_kg: 24 })) },
        { title: "Chest Fly (Cable)", rest_seconds: 75, superset_id: 4, sets: [1, 2].map(() => ({ type: "normal", reps: 15, weight_kg: 12 })) },
        { title: "Pull Up", rest_seconds: 90, sets: [{ type: "normal", reps: 8 }] },
      ],
    };
    const steps = topSteps(r);
    // A 2-round block, then a flat Pull Up set after it.
    expect(steps.map(key)).toEqual(["repeat", "interval"]);
    const group = steps[0];
    expect(group).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 2, skipLastRestStep: false });
    const children = group.workoutSteps as Step[];
    expect(children.map(key)).toEqual(["interval", "interval", "rest"]);
    // the block's rest stays because the Pull Up comes after it
    expect(children[2]).toMatchObject({ endConditionValue: 75 });
  });

  it("a superset with a varied member stays interleaved, not a block (#806)", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Bench Press (Barbell)", rest_seconds: 90, superset_id: 1, sets: [
          { type: "normal", reps: 10, weight_kg: 60 },
          { type: "normal", reps: 8, weight_kg: 60 },
          { type: "normal", reps: 8, weight_kg: 60 },
        ] },
        { title: "Bent Over Row (Barbell)", rest_seconds: 90, superset_id: 1, sets: [1, 2, 3].map(() => ({ type: "normal", reps: 12, weight_kg: 50 })) },
      ],
    };
    const steps = topSteps(r);
    // Bench is 10/8/8, so the superset is not uniform and must stay interleaved.
    expect(steps.some((s) => s.type === "RepeatGroupDTO")).toBe(false);
    expect(steps.filter((s) => key(s) === "interval").map((s) => s.endConditionValue)).toEqual([10, 12, 8, 12, 8, 12]);
  });

  it("a superset with a warmup set stays interleaved, not a block (#806)", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Bench Press (Barbell)", rest_seconds: 90, superset_id: 1, sets: [
          { type: "warmup", reps: 10, weight_kg: 40 },
          { type: "normal", reps: 8, weight_kg: 60 },
        ] },
        { title: "Bent Over Row (Barbell)", rest_seconds: 90, superset_id: 1, sets: [1, 2].map(() => ({ type: "normal", reps: 12, weight_kg: 50 })) },
      ],
    };
    const steps = topSteps(r);
    // A warmup makes the member non-uniform, so the superset stays flat.
    expect(steps.some((s) => s.type === "RepeatGroupDTO")).toBe(false);
    expect(steps[0]).toMatchObject({ stepType: { stepTypeKey: "warmup" } });
  });

  it("a one-round superset stays flat, with no repeat block (#806)", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Bench Press (Barbell)", rest_seconds: 90, superset_id: 1, sets: [{ type: "normal", reps: 10, weight_kg: 60 }] },
        { title: "Bent Over Row (Barbell)", rest_seconds: 90, superset_id: 1, sets: [{ type: "normal", reps: 12, weight_kg: 50 }] },
      ],
    };
    const steps = topSteps(r);
    // One round each, so there is nothing to repeat; just the two sets.
    expect(steps.map(key)).toEqual(["interval", "interval"]);
    expect(steps.some((s) => s.type === "RepeatGroupDTO")).toBe(false);
  });

  it("a superset with uneven set counts interleaves and keeps the rest before the next exercise (#801)", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Incline Bench Press (Dumbbell)", rest_seconds: 60, superset_id: 7, sets: [1, 2].map(() => ({ type: "normal", reps: 10, weight_kg: 20 })) },
        { title: "Chest Fly (Cable)", rest_seconds: 60, superset_id: 7, sets: [1, 2, 3].map(() => ({ type: "normal", reps: 15, weight_kg: 15 })) },
        { title: "Pull Up", rest_seconds: 90, sets: [{ type: "normal", reps: 8 }] },
      ],
    };
    const steps = topSteps(r);
    // Rounds 1 and 2 have both exercises; round 3 has only the longer one. A rest
    // follows every round, the one after the group included, because the Pull Up follows.
    expect(steps.map(key)).toEqual(["interval", "interval", "rest", "interval", "interval", "rest", "interval", "rest", "interval"]);
    expect(steps.some((s) => s.type === "RepeatGroupDTO")).toBe(false);
    expect(steps.filter((s) => key(s) === "interval").map((s) => s.endConditionValue)).toEqual([10, 15, 10, 15, 15, 8]);
    // Every superset rest is the last member's rest (60); the final Pull Up set has none.
    expect(steps.filter((s) => key(s) === "rest").map((s) => s.endConditionValue)).toEqual([60, 60, 60]);
  });

  it("a lone exercise that carries a superset_id is treated as an ordinary exercise (#801)", () => {
    const r: HevyRoutine = {
      exercises: [{ title: "Squat (Barbell)", rest_seconds: 90, superset_id: 3, sets: [1, 2, 3].map(() => ({ type: "normal", reps: 5, weight_kg: 100 })) }],
    };
    // One member, uniform sets, so still one clean repeat block, not the superset path.
    const steps = topSteps(r);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 3, skipLastRestStep: true });
  });
});

describe("the user's own exercise mappings (#829)", () => {
  const routine: HevyRoutine = { exercises: [{ title: "My Odd Press", sets: [{ type: "normal", reps: 5, weight_kg: 50 }] }] };

  it("name the exercise when the built-in table does not know it", () => {
    const [category, name] = fitExerciseStrings(0, 1);
    expect(category).not.toBeNull();
    expect(topSteps(routine, { customMappings: { "My Odd Press": [0, 1] } })[0]).toMatchObject({ category, exerciseName: name });
  });

  it("leave an unknown exercise as a named step without them", () => {
    const step = topSteps(routine)[0];
    expect(step.exerciseName).toBeUndefined();
    expect(step.stepName).toBe("My Odd Press");
  });
});

describe("rep ranges (#831)", () => {
  // Hevy sends a set planned as a range with `reps` empty and `rep_range: {start, end}`.
  const ranged = (start: number | null, end: number | null, extra: Record<string, unknown> = {}) => ({
    type: "normal",
    reps: null,
    rep_range: { start, end },
    weight_kg: 60,
    ...extra,
  });
  const one = (set: Record<string, unknown>): Step =>
    topSteps({ exercises: [{ title: "Bench Press (Barbell)", sets: [set] }] })[0];

  it("a set with only a range ends on reps, targets the top of the range, and says the range in its notes", () => {
    expect(one(ranged(8, 12))).toMatchObject({
      endCondition: { conditionTypeKey: "reps" },
      endConditionValue: 12,
      description: "8 to 12 reps",
      weightValue: 60,
    });
  });

  it("a range with only a start, or with the same start and end, targets that number with no notes", () => {
    const startOnly = one(ranged(10, null));
    expect(startOnly).toMatchObject({ endCondition: { conditionTypeKey: "reps" }, endConditionValue: 10 });
    expect(startOnly.description).toBeUndefined();
    const same = one(ranged(6, 6));
    expect(same).toMatchObject({ endConditionValue: 6 });
    expect(same.description).toBeUndefined();
  });

  it("a range with only an end targets the end", () => {
    expect(one(ranged(null, 15))).toMatchObject({ endCondition: { conditionTypeKey: "reps" }, endConditionValue: 15 });
  });

  it("a set with both reps and a range uses the reps and adds no notes", () => {
    const step = one(ranged(8, 12, { reps: 9 }));
    expect(step).toMatchObject({ endConditionValue: 9 });
    expect(step.description).toBeUndefined();
  });

  it("sets with the same reps are one block even when their ranges differ, since Garmin shows them the same", () => {
    const steps = topSteps({ exercises: [{ title: "Squat (Barbell)", rest_seconds: 90, sets: [ranged(8, 12, { reps: 9 }), ranged(6, 10, { reps: 9 })] }] });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 2 });
  });

  it("a range wins over a duration, and an empty range changes nothing", () => {
    expect(one(ranged(8, 12, { duration_seconds: 45 }))).toMatchObject({ endCondition: { conditionTypeKey: "reps" }, endConditionValue: 12 });
    expect(one({ type: "normal", reps: null, rep_range: null, duration_seconds: 45 })).toMatchObject({
      endCondition: { conditionTypeKey: "time" },
      endConditionValue: 45,
    });
    expect(one({ type: "normal", reps: null, rep_range: { start: null, end: null } })).toMatchObject({
      endCondition: { conditionTypeKey: "lap.button" },
    });
  });

  it("a warmup with a range gets the target too", () => {
    expect(one(ranged(8, 12, { type: "warmup" }))).toMatchObject({
      stepType: { stepTypeKey: "warmup" },
      endConditionValue: 12,
      description: "8 to 12 reps",
    });
  });

  it("identical ranged sets are one repeat block, and sets with different ranges are not grouped", () => {
    const same = topSteps({ exercises: [{ title: "Squat (Barbell)", rest_seconds: 90, sets: [ranged(8, 12), ranged(8, 12), ranged(8, 12)] }] });
    expect(same).toHaveLength(1);
    expect(same[0]).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 3 });
    expect((same[0].workoutSteps as Step[])[0]).toMatchObject({ endConditionValue: 12, description: "8 to 12 reps" });

    const differ = topSteps({ exercises: [{ title: "Squat (Barbell)", rest_seconds: 90, sets: [ranged(8, 12), ranged(10, 12)] }] });
    expect(differ.some((s) => s.type === "RepeatGroupDTO")).toBe(false);
    expect(differ.filter((s) => key(s) === "interval").map((s) => s.description)).toEqual(["8 to 12 reps", "10 to 12 reps"]);
  });

  it("a uniform superset of ranged sets is one block with each member's range", () => {
    const steps = topSteps({
      exercises: [
        { title: "Bench Press (Barbell)", superset_id: 1, sets: [ranged(8, 12), ranged(8, 12)] },
        { title: "Bent Over Row (Barbell)", superset_id: 1, rest_seconds: 60, sets: [ranged(10, 15), ranged(10, 15)] },
      ],
    });
    expect(steps).toHaveLength(1);
    const children = steps[0].workoutSteps as Step[];
    expect(children.filter((s) => key(s) === "interval").map((s) => [s.endConditionValue, s.description])).toEqual([
      [12, "8 to 12 reps"],
      [15, "10 to 15 reps"],
    ]);
  });
});
