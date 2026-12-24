import { connection } from "next/server";
import { DatabaseDownPage } from "@/components/database-down";
import { RoutineBoard, type BoardRoutine } from "@/components/routine-board";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoRoutines } from "@/lib/demo-data";
import { demoSets } from "@/lib/demo-sets";
import { formatWhen, loadDisplayZone } from "@/lib/display-time";
import { dayIn, drawnExercises, setsOf } from "@/lib/drawn-workouts";
import { ifNoTable } from "@/lib/missing-table";
import type { KeptExercise } from "@/lib/workout-sets";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface RoutinesData {
  state: "ok" | "no-database" | "down";
  today: string;
  sent: BoardRoutine[];
}

const LIMIT = 100;

interface SentRow {
  hevy_routine_id: string;
  title: string | null;
  status: string;
  garmin_workout_id: string | null;
  synced_at: string | null;
}
interface DayRow {
  hevy_routine_id: string;
  schedule_id: string;
  scheduled_date: string | null;
}
interface DoneRow {
  routine_id: string;
  exercises: KeptExercise[] | null;
}

async function loadRoutines(): Promise<RoutinesData> {
  if (demoMode()) {
    return {
      state: "ok",
      today: dayIn(new Date(), undefined),
      sent: demoRoutines().rows.map((r) => {
        const exercises = demoSets(r.title);
        return { id: r.hevy_routine_id, title: r.title, status: r.status, garminId: r.garmin_workout_id, sent: formatWhen(r.synced_at, undefined), entries: r.schedules, sets: setsOf({ exercises }), exercises: exercises.length };
      }),
    };
  }

  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return { state: "no-database", today: dayIn(new Date(), undefined), sent: [] };
  }

  try {
    const [rows, days, timeZone, done] = await Promise.all([
      sql`
        SELECT hevy_routine_id, title, COALESCE(status, 'success') AS status, garmin_workout_id, synced_at
        FROM synced_routines
        ORDER BY synced_at DESC NULLS LAST
        LIMIT ${LIMIT}
      `.catch(ifNoTable([] as SentRow[])) as Promise<SentRow[]>,
      sql`
        SELECT hevy_routine_id, schedule_id, scheduled_date::text AS scheduled_date
        FROM routine_schedules
        ORDER BY scheduled_date ASC
      `.catch(ifNoTable([] as DayRow[])) as Promise<DayRow[]>,
      loadDisplayZone(sql),
      // The sets of the last workout that was done with a routine, until Hevy's own plan is read.
      sql`
        SELECT DISTINCT ON (routine_id) routine_id, exercises
        FROM hevy_workouts
        WHERE routine_id IS NOT NULL AND deleted_in_hevy_at IS NULL
        ORDER BY routine_id, start_time DESC NULLS LAST
      `.catch(ifNoTable([] as DoneRow[])) as Promise<DoneRow[]>,
    ]);
    const drawn = new Map(done.map((d) => [d.routine_id, drawnExercises(d.exercises)]));
    return {
      state: "ok",
      today: dayIn(new Date(), timeZone),
      sent: rows.map((r) => {
        const exercises = drawn.get(r.hevy_routine_id) ?? [];
        return {
          id: r.hevy_routine_id,
          title: r.title ?? "",
          status: r.status,
          garminId: r.garmin_workout_id ?? null,
          sent: r.synced_at ? formatWhen(r.synced_at, timeZone) : null,
          entries: days.filter((d) => d.hevy_routine_id === r.hevy_routine_id).map((d) => ({ scheduleId: String(d.schedule_id), date: d.scheduled_date ?? "" })),
          sets: setsOf({ exercises }),
          exercises: exercises.length || null,
        };
      }),
    };
  } catch (error) {
    console.error("[loadRoutines] the database did not answer:", (error as Error)?.message ?? error);
    return { state: "down", today: dayIn(new Date(), undefined), sent: [] };
  }
}

export default async function RoutinesPage() {
  if (!demoMode()) await connection();
  const { state, today, sent } = await loadRoutines();
  if (state === "down") return <DatabaseDownPage title="Routines" />;
  return <RoutineBoard sent={sent} today={today} configured={state === "ok"} />;
}
