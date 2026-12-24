/**
 * The exercises and sets of each workout, kept in `hevy_workouts` (#918).
 *
 * `synced_workouts` says that a workout is on Garmin and nothing about what was lifted, so a page
 * that draws a workout had to ask Hevy again, ten workouts at a time with a pause after each
 * request. This keeps a copy when the app reads the workouts from Hevy anyway.
 *
 * Kept are the title, the times, the routine it was started from, and for each exercise its name
 * and sets, under the names Hevy gives them. What Hevy does not know is null here, never 0. A workout's notes, description and photos are left out on purpose: no page needs
 * them, and they are the personal part.
 *
 * Everything here is local. Nothing calls Garmin or changes Hevy.
 */
import { toUtcDate } from "hevy2garmin";
import { saveConfigKey } from "./config";
import { ifNoTable } from "./missing-table";
import type { Sql } from "./pending-store";

export interface KeptSet {
  type: string | null;
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  rpe: number | null;
}

export interface KeptExercise {
  title: string;
  exercise_template_id: string | null;
  superset_id: number | null;
  sets: KeptSet[];
}

/** A row as it is written. Times are ISO strings, or null when Hevy's own could not be read. */
export interface KeptWorkout {
  hevy_id: string;
  title: string | null;
  start_time: string | null;
  end_time: string | null;
  routine_id: string | null;
  exercises: KeptExercise[];
  /** Hevy's own text, compared for equality to see whether a workout was edited. */
  hevy_updated_at: string | null;
}

type Raw = Record<string, unknown>;

const list = (v: unknown): Raw[] =>
  Array.isArray(v) ? v.filter((x): x is Raw => typeof x === "object" && x !== null) : [];
const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const number = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function isoTime(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  const d = toUtcDate(v);
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}

/** The part of a Hevy workout that is kept, or null for one without an id. */
export function keptWorkout(raw: Raw): KeptWorkout | null {
  const id = raw.id == null ? "" : String(raw.id);
  if (!id) return null;
  return {
    hevy_id: id,
    title: text(raw.title),
    start_time: isoTime(raw.start_time),
    end_time: isoTime(raw.end_time),
    routine_id: text(raw.routine_id),
    hevy_updated_at: text(raw.updated_at),
    exercises: list(raw.exercises).map((e) => ({
      title: text(e.title) ?? "",
      exercise_template_id: text(e.exercise_template_id),
      superset_id: number(e.superset_id),
      sets: list(e.sets).map((s) => ({
        type: text(s.type),
        weight_kg: number(s.weight_kg),
        reps: number(s.reps),
        distance_meters: number(s.distance_meters),
        duration_seconds: number(s.duration_seconds),
        rpe: number(s.rpe),
      })),
    })),
  };
}

/** The `app_cache` row with whether sets are kept, and how far Hevy has been read. */
export const SETS_KEY = "workout_sets";

export interface SetsState {
  /** False once the user has deleted them, until they turn it on again. */
  enabled: boolean;
  /** Every change Hevy had up to this moment is in the table. Null until the whole history was read. */
  readAt: Date | null;
  /** While `readAt` is null: when the reading began, and the Hevy page the next step reads. */
  startedAt: Date | null;
  nextPage: number;
}

function savedDate(v: unknown): Date | null {
  const d = typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

export async function loadSetsState(sql: Sql): Promise<SetsState> {
  const rows = (await sql`SELECT value FROM app_cache WHERE key = ${SETS_KEY} LIMIT 1`.catch(
    ifNoTable([] as Array<{ value: unknown }>),
  )) as Array<{ value: unknown }>;
  const v = (rows[0]?.value ?? {}) as Record<string, unknown>;
  return {
    enabled: v.enabled !== false,
    readAt: savedDate(v.read_at),
    startedAt: savedDate(v.started_at),
    nextPage: typeof v.next_page === "number" && v.next_page > 1 ? Math.floor(v.next_page) : 1,
  };
}

/** Rows per statement: a history of thousands must not become one enormous parameter. */
const BATCH = 100;

/**
 * Keep the sets of `workouts`: write the ones that are new or that Hevy has changed since, and
 * leave the rest alone. Returns how many were written; nothing is written while the user has it
 * turned off.
 */
export async function keepWorkouts(sql: Sql, workouts: readonly object[]): Promise<number> {
  const rows = workouts.map((w) => keptWorkout(w as Raw)).filter((w): w is KeptWorkout => w !== null);
  if (rows.length === 0) return 0;
  if (!(await loadSetsState(sql)).enabled) return 0;

  const known = (await sql`
    SELECT hevy_id, hevy_updated_at FROM hevy_workouts WHERE hevy_id = ANY(${rows.map((r) => r.hevy_id)})
  `) as Array<{ hevy_id: string; hevy_updated_at: string | null }>;
  const version = new Map(known.map((k) => [k.hevy_id, k.hevy_updated_at]));
  const changed = [
    // One row per id: Postgres refuses to update the same row twice in one statement, and Hevy can
    // give a workout twice when one is added while the pages are being read.
    ...new Map(rows.map((r) => [r.hevy_id, r])).values(),
  ].filter((r) => !version.has(r.hevy_id) || version.get(r.hevy_id) !== r.hevy_updated_at);

  let written = 0;
  for (let i = 0; i < changed.length; i += BATCH) {
    // The setting is read again inside the statement, so a sync that was already running when the
    // user deleted the sets does not write them back.
    const saved = await sql`
      INSERT INTO hevy_workouts
        (hevy_id, title, start_time, end_time, routine_id, exercises, hevy_updated_at, saved_at)
      SELECT r.hevy_id, r.title, r.start_time::timestamptz, r.end_time::timestamptz, r.routine_id,
             r.exercises, r.hevy_updated_at, NOW()
      FROM jsonb_to_recordset(${sql.json(changed.slice(i, i + BATCH))}::jsonb) AS r(
        hevy_id text, title text, start_time text, end_time text, routine_id text, exercises jsonb,
        hevy_updated_at text)
      WHERE NOT EXISTS (
        SELECT 1 FROM app_cache WHERE key = ${SETS_KEY} AND value->>'enabled' = 'false')
      ON CONFLICT (hevy_id) DO UPDATE SET
        title = EXCLUDED.title, start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time,
        routine_id = EXCLUDED.routine_id, exercises = EXCLUDED.exercises,
        hevy_updated_at = EXCLUDED.hevy_updated_at, saved_at = NOW(), deleted_in_hevy_at = NULL
      RETURNING hevy_id
    `;
    written += saved.length;
  }
  return written;
}

/**
 * Take the workouts that were deleted in Hevy out.
 *
 * One that never reached Garmin loses its row, because it would otherwise wait for ever. One that
 * is on Garmin, marked, skipped or being sent is still shown by the app, so it keeps its sets and
 * gets `deleted_in_hevy_at`, for a reader that only wants what Hevy still has.
 */
export async function removeDeleted(sql: Sql, hevyIds: readonly string[]): Promise<void> {
  if (hevyIds.length === 0) return;
  await sql`
    DELETE FROM hevy_workouts h
    WHERE h.hevy_id = ANY(${[...hevyIds]})
      AND NOT EXISTS (SELECT 1 FROM synced_workouts s WHERE s.hevy_id = h.hevy_id)
      AND NOT EXISTS (SELECT 1 FROM pending_uploads p WHERE p.hevy_id = h.hevy_id)
  `;
  await sql`
    UPDATE hevy_workouts SET deleted_in_hevy_at = NOW()
    WHERE hevy_id = ANY(${[...hevyIds]}) AND deleted_in_hevy_at IS NULL
  `;
}

/**
 * The kept workouts that are missing from `workouts`, which is everything Hevy has from the oldest
 * one in it up to `readSince`. A row saved after the reading began is not reported: it can be a
 * workout that was finished while the pages were being read.
 */
async function missingFrom(sql: Sql, workouts: readonly object[], readSince: Date): Promise<string[]> {
  const rows = workouts.map((w) => keptWorkout(w as Raw)).filter((w): w is KeptWorkout => w !== null);
  const starts = rows.map((r) => r.start_time).filter((t): t is string => t !== null).sort();
  if (starts.length === 0) return [];
  const gone = (await sql`
    SELECT hevy_id FROM hevy_workouts
    WHERE start_time >= ${starts[0]}::timestamptz
      AND saved_at < ${readSince.toISOString()}::timestamptz
      AND deleted_in_hevy_at IS NULL
      AND NOT (hevy_id = ANY(${rows.map((r) => r.hevy_id)}))
  `) as Array<{ hevy_id: string }>;
  return gone.map((g) => g.hevy_id);
}

/**
 * What a read of the workout list does with it: keep the new and changed ones, take the deleted
 * ones out, and note the time when the list was the whole history. Never throws. The list was read
 * for a sync, and a copy that could not be written must not stop that sync.
 */
export async function rememberList(
  sql: Sql,
  workouts: readonly object[],
  { readSince, wholeHistory }: { readSince: Date; wholeHistory: boolean },
): Promise<void> {
  try {
    if (!(await loadSetsState(sql)).enabled) return;
    await keepWorkouts(sql, workouts);
    await removeDeleted(sql, await missingFrom(sql, workouts, readSince));
    if (wholeHistory) await saveConfigKey(sql, SETS_KEY, { read_at: readSince.toISOString() });
  } catch (err) {
    console.warn(`[sets] the workouts were read, their sets were not kept: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The two Hevy calls the reading needs, as `HevyClient` has them. */
export interface WorkoutReader {
  getWorkouts(page: number, pageSize: number): Promise<{ workouts?: unknown[]; page_count?: number }>;
  getWorkoutEventsSince(
    since: string,
    options: { maxPages: number },
  ): Promise<{ events: Array<{ type: string; workout?: object; [key: string]: unknown }>; truncated: boolean }>;
}

/** Hevy serves at most ten workouts a page, and the client pauses a second after each request. */
const PAGE_SIZE = 10;
/** Pages in one step, so that a step ends well inside the time a serverless request may take. */
export const PAGES_PER_STEP = 5;
/** Changes are asked for from a little earlier than the last time, for clocks that differ. */
const OVERLAP_MS = 5 * 60_000;

export interface ReadStep {
  saved: number;
  /** The whole history has been read, so there is no older workout to come. */
  complete: boolean;
}

/**
 * One step of reading what Hevy has.
 *
 * Until the whole history has been read once, a step reads the next pages of it. A workout added in
 * between moves the others to a later page, so a step can read some again and misses none. From
 * then on a step asks for what changed since the last time, which is one request on most days and
 * holds new, edited and deleted workouts alike.
 */
export async function readWorkoutsStep(sql: Sql, hevy: WorkoutReader, now = new Date()): Promise<ReadStep> {
  const state = await loadSetsState(sql);
  if (!state.enabled) return { saved: 0, complete: state.readAt !== null };

  if (state.readAt) {
    const since = new Date(state.readAt.getTime() - OVERLAP_MS).toISOString();
    const { events, truncated } = await hevy.getWorkoutEventsSince(since, { maxPages: PAGES_PER_STEP });
    // Newest first, and an id can be there more than once: only its newest event says what it is now.
    const newest = new Map<string, { type: string; workout?: object }>();
    for (const e of events) {
      const id = String((e.workout as Raw | undefined)?.id ?? e.id ?? "");
      if (id && !newest.has(id)) newest.set(id, e);
    }
    const saved = await keepWorkouts(
      sql,
      [...newest.values()].filter((e) => e.type === "updated" && e.workout).map((e) => e.workout as object),
    );
    await removeDeleted(sql, [...newest].filter(([, e]) => e.type === "deleted").map(([id]) => id));
    // More changed than one step may ask for, so the older changes were not seen. Read it all again.
    await saveConfigKey(sql, SETS_KEY, truncated ? { read_at: null, next_page: 1 } : { read_at: now.toISOString() });
    return { saved, complete: !truncated };
  }

  let page = state.nextPage;
  const startedAt = page > 1 && state.startedAt ? state.startedAt : now;
  let saved = 0;
  for (let i = 0; i < PAGES_PER_STEP; i++, page++) {
    const got = await hevy.getWorkouts(page, PAGE_SIZE);
    const batch = (got.workouts ?? []) as object[];
    saved += await keepWorkouts(sql, batch);
    if (batch.length === 0 || (got.page_count != null && page >= got.page_count)) {
      // Everything up to when the first page was read. What changed since is the next step's.
      await saveConfigKey(sql, SETS_KEY, { read_at: startedAt.toISOString(), next_page: 1 });
      return { saved, complete: true };
    }
  }
  await saveConfigKey(sql, SETS_KEY, { started_at: startedAt.toISOString(), next_page: page });
  return { saved, complete: false };
}

/**
 * Delete every kept set and stop keeping them. The setting goes first, so a sync that runs at the
 * same moment finds it off.
 */
export async function forgetWorkoutSets(sql: Sql): Promise<number> {
  await saveConfigKey(sql, SETS_KEY, { enabled: false, read_at: null, next_page: 1 });
  const rows = await sql`DELETE FROM hevy_workouts RETURNING hevy_id`;
  return rows.length;
}

/** Keep sets again. The whole history is read anew, because all of it was deleted. */
export async function keepWorkoutSetsAgain(sql: Sql): Promise<void> {
  await saveConfigKey(sql, SETS_KEY, { enabled: true, read_at: null, next_page: 1 });
}

/** What the settings page says about the kept sets. */
export interface KeptSets {
  enabled: boolean;
  /** Every workout Hevy has was read at least once. */
  complete: boolean;
  count: number;
}

export async function loadKeptSets(sql: Sql): Promise<KeptSets> {
  const [state, rows] = await Promise.all([
    loadSetsState(sql),
    sql`SELECT count(*)::int AS n FROM hevy_workouts`.catch(ifNoTable([] as Array<{ n: number }>)),
  ]);
  return { enabled: state.enabled, complete: state.readAt !== null, count: Number(rows[0]?.n ?? 0) };
}
