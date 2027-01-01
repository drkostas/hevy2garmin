import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/garmin-exercises/route";
import { exerciseLabel, GARMIN_EXERCISES, GROUP_OPTIONS, wordsOf } from "./garmin-exercises";

describe("the list of Garmin's exercises", () => {
  // A new version of @garmin/fitsdk that names its groups in another way would leave the search empty.
  it("is read from Garmin's package, with every group and a name for each number", () => {
    expect(new Set(GARMIN_EXERCISES.map((e) => e.category)).size).toBeGreaterThan(30);
    expect(GARMIN_EXERCISES.length).toBeGreaterThan(1500);
  });

  it("goes to the browser as the same list", async () => {
    expect(await GET().json()).toEqual(GARMIN_EXERCISES);
  });

  it("writes the package's keys as words", () => {
    expect(wordsOf("deadBug")).toBe("Dead Bug");
    expect(wordsOf("45DegreePlank")).toBe("45 Degree Plank");
    expect(wordsOf("3WayCalfRaise")).toBe("3 Way Calf Raise");
    expect(wordsOf("rowing1WithWeights")).toBe("Rowing 1 With Weights");
    expect(wordsOf("stretch90_90")).toBe("Stretch 90 90");
  });

  it("has each pair once, with whole numbers", () => {
    const pairs = GARMIN_EXERCISES.map((e) => `${e.category}:${e.subcategory}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(GARMIN_EXERCISES.every((e) => Number.isInteger(e.category) && Number.isInteger(e.subcategory) && e.subcategory >= 0 && e.name && e.group)).toBe(true);
  });

  it("names a known pair, and shows the group and the number for any other", () => {
    expect(exerciseLabel(11, 1)).toBe("Dead Bug, Hip Stability");
    expect(exerciseLabel(11, 900)).toBe("Hip Stability, number 900");
    expect(exerciseLabel(23, 65535)).toBe("Row");
    expect(exerciseLabel(900, 3)).toBe("Category 900, number 3");
  });

  it("offers every group of the list in the group field", () => {
    const offered = new Set(GROUP_OPTIONS.map((g) => g.id));
    expect(offered.size).toBe(GROUP_OPTIONS.length);
    expect(GARMIN_EXERCISES.filter((e) => !offered.has(e.category))).toEqual([]);
  });
});
