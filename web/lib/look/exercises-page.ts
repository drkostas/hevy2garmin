/** What the page with the exercises and the same screen of the phone app show. */
import type { ExercisePeak } from "./drawings";
import { getDb } from "../db";
import { demoMode } from "../demo";
import { demoDrawn, demoMappings } from "../demo-data";
import { loadWorkouts, totalsOf, type DrawnWorkout } from "../drawn-workouts";
import { ifNoTable } from "../missing-table";
import type { Voice } from "./columns";
import { doneExercises } from "./exercises";
import { loadVoice } from "./page-data";
import { bestText } from "./words";

interface CustomMapping {
  hevy_name: string;
  category: number;
  subcategory: number;
}

export interface MappingsData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  custom: CustomMapping[];
  workouts: DrawnWorkout[];
  voice: Voice;
}

/** The workouts whose exercises the picture draws. */
const DRAWN = 60;
const EMPTY: MappingsData = { dbConfigured: false, custom: [], workouts: [], voice: { unit: "kg", timeZone: undefined } };

export async function loadMappings(): Promise<MappingsData> {
  if (demoMode()) return { ...EMPTY, dbConfigured: true, custom: demoMappings(), workouts: demoDrawn() };
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }
  try {
    const [rows, workouts, voice] = await Promise.all([
      sql`
        SELECT hevy_name, category, subcategory
        FROM custom_mappings
        ORDER BY hevy_name ASC
      `.catch(ifNoTable([] as CustomMapping[])) as Promise<CustomMapping[]>,
      loadWorkouts(sql, DRAWN),
      loadVoice(sql),
    ]);
    return { dbConfigured: true, custom: [...rows], workouts, voice };
  } catch (error) {
    console.error("[loadMappings] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

/** The eight exercises that are done most often, the heaviest first. */
export function peaksOf({ workouts, custom, voice }: MappingsData): ExercisePeak[] {
  return doneExercises(workouts, custom)
    .slice(0, 8)
    .map(({ name, best, garmin }) => ({
      name,
      best,
      garmin,
      value: bestText(totalsOf({ exercises: [{ title: name, sets: [{ kg: best.kg, reps: best.reps, secs: best.secs, metres: null, warmup: false }] }] }).best, voice.unit)?.value ?? null,
    }))
    .sort((a, b) => (b.best.kg ?? 0) - (a.best.kg ?? 0) || (b.best.reps ?? 0) - (a.best.reps ?? 0));
}

export const exercisesUnder = (peaks: readonly ExercisePeak[]): string =>
  peaks.length > 0
    ? "Each mountain is the best set of one exercise. The words under it say what Garmin calls it."
    : "Garmin has its own names for exercises. This page says which name each one from Hevy gets.";
