import { describe, it, expect } from "vitest";
import { Profile } from "@garmin/fitsdk";
import { EXERCISE_CATEGORY_NAMES, EXERCISE_CATEGORY_OPTIONS, exerciseCategoryName, UNKNOWN_CATEGORY } from "../src";

describe("exercise category names", () => {
  it("every id is one of the FIT profile's exercise categories", () => {
    const fit = (Profile.types as Record<string, Record<string, string>>).exerciseCategory;
    for (const id of Object.keys(EXERCISE_CATEGORY_NAMES)) expect(fit[id], `category ${id}`).toBeDefined();
  });

  it("the options list every name once, by id, ending in Unknown", () => {
    expect(EXERCISE_CATEGORY_OPTIONS).toHaveLength(Object.keys(EXERCISE_CATEGORY_NAMES).length);
    const ids = EXERCISE_CATEGORY_OPTIONS.map((o) => o.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(EXERCISE_CATEGORY_OPTIONS.at(-1)).toEqual({ id: UNKNOWN_CATEGORY, name: "Unknown" });
  });

  it("names an id, and falls back for one without a name", () => {
    expect(exerciseCategoryName(28)).toBe("Squat");
    expect(exerciseCategoryName(52)).toBe("Treadmill");
    expect(exerciseCategoryName(45)).toBe("Category 45");
  });
});
