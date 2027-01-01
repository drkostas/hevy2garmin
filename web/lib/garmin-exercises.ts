/**
 * The names of Garmin's exercises, read from the profile in Garmin's own package (@garmin/fitsdk).
 *
 * For the server only. The package is large, and its licence does not allow its content in a public
 * repository, so no list made from it is kept here. The browser asks /api/garmin-exercises for the
 * names when the search field is used.
 */
import { Profile } from "@garmin/fitsdk";
import { CATEGORY_NAMES, CATEGORY_OPTIONS, garminExercise } from "./garmin-categories";
import type { GarminExercise } from "./garmin-search";

const types = (Profile as unknown as { types: Record<string, Record<string, string> | undefined> }).types;

/** "deadBug" is "Dead Bug", and "45DegreePlank" is "45 Degree Plank". */
export function wordsOf(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z])([0-9])/g, "$1 $2")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/** Every group that has exercises, with the name of each number. */
const groups: Record<string, { group: string; names: Record<string, string> } | undefined> = Object.fromEntries(
  Object.entries(types.exerciseCategory ?? {}).flatMap(([id, key]) => {
    const names = Object.entries(types[`${key}ExerciseName`] ?? {});
    return names.length ? [[id, { group: wordsOf(key), names: Object.fromEntries(names.map(([number, name]) => [number, wordsOf(name)])) }]] : [];
  }),
);

/** The group by the name this website already gives it, or by Garmin's. */
const groupName = (category: number | string, fromList: string) => CATEGORY_NAMES[String(category)] ?? fromList;

export const GARMIN_EXERCISES: readonly GarminExercise[] = Object.entries(groups).flatMap(([id, g]) =>
  Object.entries(g!.names).map(([number, name]) => ({ category: Number(id), subcategory: Number(number), name, group: groupName(id, g!.group) })),
);

/** "Dead Bug, Hip Stability" for a pair that Garmin's list has, and the group and the number as before for any other. */
export function exerciseLabel(category: number, subcategory: number): string {
  const g = groups[String(category)];
  const name = g?.names[String(subcategory)];
  return g && name ? `${name}, ${groupName(category, g.group)}` : garminExercise(category, subcategory);
}

/** The groups for the group field: the ones the website knows, and the others that have exercises. */
export const GROUP_OPTIONS: { id: number; name: string }[] = [
  ...CATEGORY_OPTIONS,
  ...Object.entries(groups)
    .filter(([id]) => !CATEGORY_NAMES[id])
    .map(([id, g]) => ({ id: Number(id), name: g!.group })),
].sort((a, b) => a.id - b.id);
