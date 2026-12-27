/** What the page with all workouts and the same screen of the phone app show. */
import type { WorkoutLine } from "@/components/workout-table";
import { split, type Column } from "./drawings";
import { getDb } from "../db";
import { demoMode } from "../demo";
import { demoCounts, demoDrawn, demoPlanned } from "../demo-data";
import { countWaiting, dayIn, loadPlanned, loadWorkouts, totalsOf, type DrawnWorkout, type PlannedWorkout } from "../drawn-workouts";
import { ifNoTable } from "../missing-table";
import { weightFromKg, weightToKg } from "../weight-units";
import { loadSetsState } from "../workout-sets";
import { columnOf, columnsOf, type Voice } from "./columns";
import { plateOf } from "./mountains";
import { loadVoice } from "./page-data";
import { bestText, liftedText, nameOf } from "./words";

export const LISTED = 100;

interface Counts {
  onGarmin: number;
  week: number;
  marked: number;
  skipped: number;
  pending: number;
  routines: number;
}

export interface WorkoutsData {
  dbDown?: boolean;
  dbConfigured: boolean;
  /** Newest first. */
  workouts: DrawnWorkout[];
  planned: PlannedWorkout[];
  counts: Counts;
  voice: Voice;
  /** The sets are not kept, so the waiting ones can only be asked from Hevy. */
  askHevy: boolean;
}

const EMPTY: WorkoutsData = {
  dbConfigured: false,
  workouts: [],
  planned: [],
  counts: { onGarmin: 0, week: 0, marked: 0, skipped: 0, pending: 0, routines: 0 },
  voice: { unit: "kg", timeZone: undefined },
  askHevy: false,
};

async function loadCounts(sql: ReturnType<typeof getDb>): Promise<Counts> {
  const [rows, pending, waiting, routines] = await Promise.all([
    sql`
      SELECT
        count(*) FILTER (WHERE COALESCE(status, 'success') = 'success')::int AS total,
        count(*) FILTER (
          WHERE COALESCE(status, 'success') = 'success'
            AND synced_at >= (now() - interval '7 days')
        )::int AS week,
        count(*) FILTER (WHERE status = 'manual')::int AS marked,
        count(*) FILTER (WHERE status = 'skipped')::int AS skipped
      FROM synced_workouts
    `.catch(ifNoTable([] as Array<{ total: number; week: number; marked: number; skipped: number }>)),
    sql`SELECT count(*)::int AS n FROM pending_uploads`.catch(ifNoTable([] as Array<{ n: number }>)),
    countWaiting(sql),
    sql`SELECT count(*)::int AS n FROM synced_routines`.catch(ifNoTable([] as Array<{ n: number }>)),
  ]);
  return {
    onGarmin: rows[0]?.total ?? 0,
    week: rows[0]?.week ?? 0,
    marked: rows[0]?.marked ?? 0,
    skipped: rows[0]?.skipped ?? 0,
    pending: (pending[0]?.n ?? 0) + waiting,
    routines: routines[0]?.n ?? 0,
  };
}

export async function loadAllWorkouts(): Promise<WorkoutsData> {
  if (demoMode()) return { ...EMPTY, dbConfigured: true, workouts: demoDrawn(), planned: demoPlanned().slice(0, 3), counts: demoCounts() };
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }
  try {
    const [workouts, counts, voice, state] = await Promise.all([loadWorkouts(sql, LISTED), loadCounts(sql), loadVoice(sql), loadSetsState(sql)]);
    return { dbConfigured: true, workouts, planned: await loadPlanned(sql, dayIn(new Date(), voice.timeZone), 3), counts, voice, askHevy: !state.enabled };
  } catch (error) {
    console.error("[loadAllWorkouts] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

export function lineOf(w: DrawnWorkout, voice: Voice): WorkoutLine {
  const { day, word, href } = columnOf(w, voice);
  const totals = totalsOf(w);
  return {
    id: w.id,
    href: href ?? "/workouts",
    name: nameOf(w),
    day,
    state: w.state,
    word,
    best: bestText(totals.best, voice.unit)?.value ?? null,
    lifted: totals.lifted ? liftedText(totals.lifted, voice.unit) : null,
    calories: w.calories ? w.calories.toLocaleString("en-US") : null,
    heart: w.heart,
    ours: w.kind === "terminal" && w.status === "success" && w.garminId !== null,
  };
}

/** The picture with the towers, and what one plate of it stands for. */
export function towersOf({ workouts, planned, voice }: WorkoutsData): { columns: Column[]; plate: number; under: string } {
  const columns = columnsOf(workouts.slice(0, 7), planned, voice);
  // A plate is a round number in the unit of the user, and the towers count in kilograms.
  const plate = plateOf(split(columns, 8).shown.map((c) => weightFromKg(c.lifted ?? 0, voice.unit)));
  const known = columns.some((c) => c.lifted !== null);
  return {
    columns,
    plate: weightToKg(plate, voice.unit),
    under: known
      ? `One plate is ${plate.toLocaleString("en-US")} ${voice.unit}${columns.some((c) => c.state === "next") ? ", and an empty tower is a workout that is still ahead" : ""}.`
      : "Each workout becomes a tower of plates here.",
  };
}

export const countFacts = (counts: Counts): Array<{ name: string; value: number }> => [
  { name: "On Garmin", value: counts.onGarmin },
  { name: "In the last 7 days", value: counts.week },
  { name: "Waiting", value: counts.pending },
  { name: "Added by you", value: counts.marked },
  { name: "Left out", value: counts.skipped },
  { name: "Routines on Garmin", value: counts.routines },
];
