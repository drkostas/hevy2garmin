import { describe, expect, it } from "vitest";
import { doneExercises, garminGroup } from "./exercises";

const sets = (...kg: Array<number | null>) => kg.map((v) => ({ kg: v, reps: 8, secs: null, metres: null, warmup: false }));

describe("the exercises somebody does", () => {
  const all = doneExercises(
    [
      { exercises: [{ title: "Bench Press (Barbell)", sets: sets(60, 80) }, { title: "Pull Up", sets: sets(null) }] },
      { exercises: [{ title: "Bench Press (Barbell)", sets: sets(75) }, { title: "Bench Press (Barbell)", sets: sets(70) }] },
      { exercises: [{ title: "Moon Hopping", sets: sets(20) }, { title: " ", sets: sets(10) }] },
    ],
    [{ hevy_name: "moon hopping", category: 65534 }],
  );

  it("the one done in most workouts comes first, and twice in one workout counts once", () => {
    expect(all.map((x) => [x.name, x.workouts])).toEqual([["Bench Press (Barbell)", 2], ["Moon Hopping", 1], ["Pull Up", 1]]);
  });
  it("each has its best set of all workouts", () => expect(all.map((x) => x.best.kg ?? x.best.reps)).toEqual([80, 20, 8]));
  it("each has the group it gets on Garmin, or none", () => {
    expect(all[0].garmin).toMatch(/bench press/i);
    expect(all[1].garmin).toBeNull();
  });
  it("the name that the user chose wins", () => {
    const own = garminGroup("Bench Press (Barbell)", [{ hevy_name: "Bench Press (Barbell)", category: 28 }]);
    expect(own).not.toBe(garminGroup("Bench Press (Barbell)", []));
  });
});
