/** The exercises somebody does, and the name Garmin gives to each one. */
import { lookupExercise } from "hevy2garmin";
import type { DrawnWorkout } from "../drawn-workouts";
import { categoryName } from "../garmin-categories";
import type { DrawnSet } from "./mountains";

export const UNKNOWN_CATEGORY = 65534;

export interface DoneExercise {
  name: string;
  /** Its heaviest set, or the one with the most repetitions or seconds when it has no weight. */
  best: DrawnSet;
  workouts: number;
  /** The name of its group on Garmin, or null when Garmin has none. */
  garmin: string | null;
}

export interface OwnName {
  hevy_name: string;
  category: number;
}

const strength = (s: DrawnSet): [number, number] => (s.kg ? [2, s.kg] : s.reps ? [1, s.reps] : [0, s.secs ?? 0]);
const stronger = (a: DrawnSet, b: DrawnSet): boolean => {
  const [ka, va] = strength(a);
  const [kb, vb] = strength(b);
  return ka !== kb ? ka > kb : va > vb;
};

/** The group on Garmin, the user's own choice first. */
export function garminGroup(name: string, own: readonly OwnName[]): string | null {
  const mine = own.find((m) => m.hevy_name.trim().toLowerCase() === name.trim().toLowerCase());
  const category = mine ? Number(mine.category) : lookupExercise(name, null).category;
  return category === UNKNOWN_CATEGORY ? null : categoryName(category);
}

/**
 * The exercises of these workouts with the best set of each, the ones done most often first and the
 * heavier one first when two are done equally often.
 */
export function doneExercises(workouts: ReadonlyArray<Pick<DrawnWorkout, "exercises">>, own: readonly OwnName[]): DoneExercise[] {
  const all = new Map<string, { best: DrawnSet; workouts: number }>();
  for (const w of workouts) {
    const here = new Set<string>();
    for (const x of w.exercises) {
      const name = x.title.trim();
      if (!name) continue;
      for (const { kg, reps, secs } of x.sets) {
        const set: DrawnSet = { e: 0, kg, reps, secs };
        const known = all.get(name);
        if (!known) all.set(name, { best: set, workouts: 0 });
        else if (stronger(set, known.best)) known.best = set;
      }
      here.add(name);
    }
    for (const name of here) {
      const known = all.get(name);
      if (known) known.workouts += 1;
    }
  }
  return [...all.entries()]
    .map(([name, v]) => ({ name, ...v, garmin: garminGroup(name, own) }))
    .sort((a, b) => b.workouts - a.workouts || (stronger(a.best, b.best) ? -1 : 1));
}
