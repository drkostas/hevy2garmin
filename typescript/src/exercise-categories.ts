/**
 * Garmin's exercise categories by id, with names for people, for a list a user
 * picks a mapping's category from. The ids are the FIT profile's
 * `exercise_category` values; the names follow the Python dashboard's
 * `_get_cat_names()`, which named some by what they are in a gym ("Treadmill"
 * for `run_indoor`, "Yoga" for `pose`).
 *
 * Not the API names: `categoryToString` gives those, for the exercise-sets
 * payload.
 */
export const EXERCISE_CATEGORY_NAMES: Readonly<Record<number, string>> = {
  0: "Bench Press",
  1: "Calf Raise",
  2: "Cardio",
  3: "Carry",
  4: "Chop",
  5: "Core",
  6: "Crunch",
  7: "Curl",
  8: "Deadlift",
  9: "Flye",
  10: "Hip Raise",
  11: "Hip Stability",
  12: "Hip Swing",
  13: "Hyperextension",
  14: "Lateral Raise",
  15: "Leg Curl",
  16: "Leg Raise",
  17: "Lunge",
  18: "Olympic Lift",
  19: "Plank",
  20: "Plyo",
  21: "Pull Up",
  22: "Push Up",
  23: "Row",
  24: "Shoulder Press",
  25: "Shoulder Stability",
  26: "Shrug",
  27: "Sit Up",
  28: "Squat",
  29: "Total Body",
  30: "Triceps Extension",
  31: "Warm Up",
  32: "Run",
  33: "Cycling",
  36: "Yoga",
  38: "Battle Ropes",
  39: "Elliptical",
  41: "Indoor Bike",
  42: "Indoor Row",
  47: "Stair Machine",
  52: "Treadmill",
  65534: "Unknown",
};

/** The categories as `{ id, name }`, by id, for a select list. */
export const EXERCISE_CATEGORY_OPTIONS: ReadonlyArray<{ id: number; name: string }> = Object.entries(
  EXERCISE_CATEGORY_NAMES,
)
  .map(([id, name]) => ({ id: Number(id), name }))
  .sort((a, b) => a.id - b.id);

/** The name of a category id, or "Category N" for one without a name here. */
export function exerciseCategoryName(id: number): string {
  return EXERCISE_CATEGORY_NAMES[id] ?? `Category ${id}`;
}
