/**
 * Which Hevy exercises have no Garmin exercise category, and how often they
 * appear. A port of the Python dashboard's `_get_unmapped_exercises()`.
 *
 * An exercise is unmapped when neither the user's own mappings nor the
 * built-in tables know it, so `lookupExercise` would put it on Garmin as
 * Unknown (65534). A name with a user mapping is never listed, whatever
 * category that mapping chose, and the user mappings are matched the way
 * `lookupExercise` matches them: by the exact name, then by the name reduced
 * to letters and digits. Case alone never makes a name unmapped either.
 */
import { lookupExercise, normalizeExerciseName, UNKNOWN_CATEGORY, type CustomMappings } from "./mapper";

export interface UnmappedExercise {
  name: string;
  /** How many times the exercise appears across the workouts. */
  count: number;
}

/** The part of a Hevy workout read here; the API's workouts carry more fields. */
export interface WorkoutExercises {
  exercises?: unknown;
}

/** Unmapped exercises across the workouts, most frequent first, then by name. */
export function unmappedExercises(
  workouts: Iterable<WorkoutExercises>,
  custom: CustomMappings = {},
): UnmappedExercise[] {
  const customKeys = new Set<string>();
  for (const name of Object.keys(custom)) {
    customKeys.add(name.trim().toLowerCase());
    const norm = normalizeExerciseName(name);
    if (norm) customKeys.add(`#${norm}`);
  }
  const hasCustom = (title: string) => {
    if (customKeys.has(title.toLowerCase())) return true;
    const norm = normalizeExerciseName(title);
    return norm !== "" && customKeys.has(`#${norm}`);
  };

  const counts = new Map<string, number>();
  for (const w of workouts) {
    const exercises = Array.isArray(w?.exercises) ? (w.exercises as Array<Record<string, unknown>>) : [];
    for (const e of exercises) {
      if (!e || typeof e !== "object") continue;
      const title = String((e.title as string) || (e.name as string) || "").trim();
      if (!title || hasCustom(title)) continue;
      const templateId = typeof e.exercise_template_id === "string" ? e.exercise_template_id : null;
      if (lookupExercise(title, templateId).category === UNKNOWN_CATEGORY) {
        counts.set(title, (counts.get(title) ?? 0) + 1);
      }
    }
  }
  return Array.from(counts, ([name, count]) => ({ name, count })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
}
