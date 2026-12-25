/**
 * The workouts as the pages draw them (#917).
 *
 * `synced_workouts` says what is on Garmin, `pending_uploads` what is on its way or went wrong,
 * `hevy_workouts` holds the sets, and `routine_schedules` the days that are still ahead. This puts
 * the four together, so every page draws the same workout the same way.
 */
import type { DrawnSet } from "./look/mountains";
import { ifNoTable } from "./missing-table";
import type { Sql } from "./pending-store";
import { parseStartDate } from "./sync-window";
import { keptWorkout, type KeptExercise } from "./workout-sets";

/**
 * garmin   it is on Garmin, and its mountains have snow
 * waits    it is in Hevy, and a sync will bring it, or is bringing it now
 * failed   an upload went wrong and somebody has to decide
 * left     the user left it out
 * next     a routine in Garmin's calendar
 */
export type DrawnState = "garmin" | "waits" | "failed" | "left" | "next";

export interface DrawnExercise {
  title: string;
  sets: Array<{ kg: number | null; reps: number | null; secs: number | null; metres: number | null; warmup: boolean }>;
}

export interface DrawnWorkout {
  id: string;
  title: string;
  /** When the workout began. Without its sets nobody knows, and then it is when it was synced. */
  when: string | null;
  state: DrawnState;
  /** Empty when the sets were never kept. */
  exercises: DrawnExercise[];
  syncedAt: string | null;
  resyncedAt: string | null;
  calories: number | null;
  heart: number | null;
  garminId: string | null;
  /** What went wrong, in the words of the sync. */
  problem: string | null;
  /** The row the actions work on: `pending` is in `pending_uploads`, `terminal` in `synced_workouts`. */
  kind: "terminal" | "pending" | "none";
  /** The status or the phase as the database has it. */
  status: string;
}

type Time = string | Date | null | undefined;
const iso = (v: Time): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function drawnExercises(kept: readonly KeptExercise[] | null | undefined): DrawnExercise[] {
  if (!Array.isArray(kept)) return [];
  return (kept as readonly KeptExercise[])
    .map((e) => ({
      title: e.title,
      sets: (e.sets ?? []).map((s) => ({
        kg: num(s.weight_kg),
        reps: num(s.reps),
        secs: num(s.duration_seconds),
        metres: num(s.distance_meters),
        warmup: s.type === "warmup",
      })),
    }))
    .filter((e) => e.sets.length > 0);
}

export function setsOf(w: Pick<DrawnWorkout, "exercises">): DrawnSet[] {
  return w.exercises.flatMap((x, e) => x.sets.map(({ kg, reps, secs }) => ({ e, kg, reps, secs })));
}

export interface Totals {
  sets: number;
  /** The heaviest set. Without any weight it is the most repetitions, and without those the longest time. */
  best: { kind: "kg" | "reps" | "secs"; value: number } | null;
  /** Weight times repetitions, for all sets that have both. Null when none has. */
  lifted: number | null;
}

export function totalsOf(w: Pick<DrawnWorkout, "exercises">): Totals {
  const sets = setsOf(w);
  const most = (pick: (s: DrawnSet) => number | null) => Math.max(0, ...sets.map((s) => pick(s) ?? 0));
  const [kg, reps, secs] = [most((s) => s.kg), most((s) => s.reps), most((s) => s.secs)];
  const lifted = sets.reduce((sum, s) => sum + (s.kg ?? 0) * (s.reps ?? 0), 0);
  return {
    sets: sets.length,
    best: kg ? { kind: "kg", value: kg } : reps ? { kind: "reps", value: reps } : secs ? { kind: "secs", value: secs } : null,
    lifted: lifted > 0 ? lifted : null,
  };
}

const TERMINAL: Record<string, DrawnState> = { success: "garmin", manual: "garmin", skipped: "left", failed: "failed" };
/** Phases of a pending upload that wait for the user. In every other phase the sync goes on by itself. */
const STUCK = new Set(["failed", "needs_review"]);

/** One workout by its Hevy id, or the newest ones. */
interface Which {
  limit: number;
  id?: string;
}

interface TerminalRow {
  hevy_id: string;
  title: string | null;
  synced_at: Time;
  resynced_at: Time;
  calories: unknown;
  avg_hr: unknown;
  garmin_activity_id: string | null;
  status: string;
  start_time: Time;
  exercises: KeptExercise[] | null;
}

async function terminal(sql: Sql, { limit, id }: Which): Promise<DrawnWorkout[]> {
  const rows = (await sql`
    SELECT s.hevy_id, COALESCE(s.title, h.title) AS title, s.synced_at, s.resynced_at, s.calories, s.avg_hr,
           s.garmin_activity_id, COALESCE(s.status, 'success') AS status, h.start_time, h.exercises
    FROM synced_workouts s LEFT JOIN hevy_workouts h ON h.hevy_id = s.hevy_id
    WHERE ${id ?? null}::text IS NULL OR s.hevy_id = ${id ?? null}::text
    ORDER BY COALESCE(h.start_time, s.synced_at) DESC NULLS LAST
    LIMIT ${limit}
  `.catch(ifNoTable([] as TerminalRow[]))) as TerminalRow[];
  return rows.map((r) => ({
    id: r.hevy_id,
    title: r.title ?? "",
    when: iso(r.start_time) ?? iso(r.synced_at),
    state: TERMINAL[r.status] ?? "garmin",
    exercises: drawnExercises(r.exercises),
    syncedAt: iso(r.synced_at),
    resyncedAt: iso(r.resynced_at),
    calories: num(r.calories) || null,
    heart: num(r.avg_hr) || null,
    garminId: r.garmin_activity_id ?? null,
    problem: null,
    kind: "terminal",
    status: r.status,
  }));
}

interface PendingRow {
  hevy_id: string;
  phase: string | null;
  last_error: string | null;
  garmin_activity_id: string | null;
  created_at: Time;
  payload: Record<string, unknown> | null;
}

async function pending(sql: Sql, { limit, id }: Which): Promise<DrawnWorkout[]> {
  const rows = (await sql`
    SELECT hevy_id, phase, last_error, garmin_activity_id, created_at, payload
    FROM pending_uploads
    WHERE ${id ?? null}::text IS NULL OR hevy_id = ${id ?? null}::text
    ORDER BY created_at DESC
    LIMIT ${limit}
  `.catch(ifNoTable([] as PendingRow[]))) as PendingRow[];
  return rows.map((r) => {
    // The payload is the whole Hevy workout, so its sets are there also when nothing was kept.
    const kept = r.payload && typeof r.payload === "object" ? keptWorkout({ ...r.payload, id: r.hevy_id }) : null;
    const phase = r.phase ?? "pending";
    return {
      id: r.hevy_id,
      title: kept?.title ?? "",
      when: kept?.start_time ?? iso(r.created_at),
      state: STUCK.has(phase) ? "failed" : "waits",
      exercises: drawnExercises(kept?.exercises),
      syncedAt: null,
      resyncedAt: null,
      calories: null,
      heart: null,
      garminId: r.garmin_activity_id ?? null,
      problem: r.last_error,
      kind: "pending",
      status: phase,
    };
  });
}

interface KeptRow {
  hevy_id: string;
  title: string | null;
  start_time: Time;
  exercises: KeptExercise[] | null;
}

/** The first day the user wants on Garmin, from the settings. */
async function syncFrom(sql: Sql): Promise<string | null> {
  const rows = (await sql`SELECT value FROM app_cache WHERE key = 'sync_window' LIMIT 1`.catch(
    ifNoTable([] as Array<{ value: unknown }>),
  )) as Array<{ value: unknown }>;
  const value = rows[0]?.value;
  return parseStartDate(value && typeof value === "object" ? (value as { start_date?: unknown }).start_date : null)?.toISOString() ?? null;
}

/** Workouts that were read from Hevy and are neither on Garmin nor on their way, from the user's start date on. */
async function waiting(sql: Sql, { limit, id }: Which): Promise<DrawnWorkout[]> {
  const from = await syncFrom(sql);
  const rows = (await sql`
    SELECT h.hevy_id, h.title, h.start_time, h.exercises
    FROM hevy_workouts h
    WHERE h.deleted_in_hevy_at IS NULL
      AND (${id ?? null}::text IS NULL OR h.hevy_id = ${id ?? null}::text)
      AND (${from}::timestamptz IS NULL OR h.start_time IS NULL OR h.start_time >= ${from}::timestamptz)
      AND NOT EXISTS (SELECT 1 FROM synced_workouts s WHERE s.hevy_id = h.hevy_id)
      AND NOT EXISTS (SELECT 1 FROM pending_uploads p WHERE p.hevy_id = h.hevy_id)
    ORDER BY h.start_time DESC NULLS LAST
    LIMIT ${limit}
  `.catch(ifNoTable([] as KeptRow[]))) as KeptRow[];
  return rows.map((r) => ({
    id: r.hevy_id,
    title: r.title ?? "",
    when: iso(r.start_time),
    state: "waits",
    exercises: drawnExercises(r.exercises),
    syncedAt: null,
    resyncedAt: null,
    calories: null,
    heart: null,
    garminId: null,
    problem: null,
    kind: "none",
    status: "waits",
  }));
}

export interface PlannedWorkout extends DrawnWorkout {
  /** The day in Garmin's calendar, as YYYY-MM-DD. */
  day: string;
}

interface PlannedRow {
  hevy_routine_id: string;
  schedule_id: string;
  scheduled_date: string;
  title: string | null;
  exercises: KeptExercise[] | null;
}

/** The day `at` falls on in `timeZone`, as YYYY-MM-DD. */
export function dayIn(at: Date, timeZone: string | undefined): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/**
 * The routines that stand in Garmin's calendar from `today` on. A routine has no sets here, so the
 * last workout that was started from it says how it looks.
 */
export async function loadPlanned(sql: Sql, today: string, limit: number): Promise<PlannedWorkout[]> {
  const rows = (await sql`
    SELECT c.hevy_routine_id, c.schedule_id, c.scheduled_date::text AS scheduled_date, r.title,
           (SELECT h.exercises FROM hevy_workouts h
             WHERE h.routine_id = c.hevy_routine_id AND h.deleted_in_hevy_at IS NULL
             ORDER BY h.start_time DESC NULLS LAST LIMIT 1) AS exercises
    FROM routine_schedules c LEFT JOIN synced_routines r ON r.hevy_routine_id = c.hevy_routine_id
    WHERE c.scheduled_date::text >= ${today}
    ORDER BY c.scheduled_date ASC
    LIMIT ${limit}
  `.catch(ifNoTable([] as PlannedRow[]))) as PlannedRow[];
  return rows.map((r) => ({
    id: `${r.hevy_routine_id}-${r.schedule_id}`,
    title: r.title ?? "",
    day: r.scheduled_date.slice(0, 10),
    when: `${r.scheduled_date.slice(0, 10)}T12:00:00.000Z`,
    state: "next",
    exercises: drawnExercises(r.exercises),
    syncedAt: null,
    resyncedAt: null,
    calories: null,
    heart: null,
    garminId: null,
    problem: null,
    kind: "none",
    status: "next",
  }));
}

const newestFirst = (a: DrawnWorkout, b: DrawnWorkout): number => (b.when ?? "").localeCompare(a.when ?? "");

/**
 * The newest workouts, whatever their state, newest first. One that is on its way or went wrong is
 * always among them, however old it is, because somebody may have to decide about it.
 */
export async function loadWorkouts(sql: Sql, limit: number): Promise<DrawnWorkout[]> {
  const [moving, done, waits] = await Promise.all([
    pending(sql, { limit: Math.max(limit, 100) }),
    terminal(sql, { limit }),
    waiting(sql, { limit }),
  ]);
  // A workout that is being uploaded again is in both tables, and what happens now is what counts.
  const ids = new Set(moving.map((w) => w.id));
  const rest = [...waits, ...done.filter((w) => !ids.has(w.id))].sort(newestFirst).slice(0, limit);
  return [...moving, ...rest].sort(newestFirst);
}

/** How many workouts wait in Hevy, which can be more than a page draws. */
export async function countWaiting(sql: Sql): Promise<number> {
  const from = await syncFrom(sql);
  const rows = (await sql`
    SELECT count(*)::int AS n FROM hevy_workouts h
    WHERE h.deleted_in_hevy_at IS NULL
      AND (${from}::timestamptz IS NULL OR h.start_time IS NULL OR h.start_time >= ${from}::timestamptz)
      AND NOT EXISTS (SELECT 1 FROM synced_workouts s WHERE s.hevy_id = h.hevy_id)
      AND NOT EXISTS (SELECT 1 FROM pending_uploads p WHERE p.hevy_id = h.hevy_id)
  `.catch(ifNoTable([] as Array<{ n: number }>))) as Array<{ n: number }>;
  return Number(rows[0]?.n ?? 0);
}

export async function loadWorkout(sql: Sql, id: string): Promise<DrawnWorkout | null> {
  const which = { limit: 1, id };
  const [moving, done, waits] = await Promise.all([pending(sql, which), terminal(sql, which), waiting(sql, which)]);
  return moving[0] ?? done[0] ?? waits[0] ?? null;
}
