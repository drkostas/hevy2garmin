/**
 * The gym plan: a saved routine, the Hevy log it reads its weights from, and what the plan page shows.
 *
 * The planning itself is in `hevy2garmin/planner`. This file only stores and loads. It reads from Hevy and
 * never writes to it. Both values live in app_cache: `gym_plan` holds the routine and `gym_log` the workouts.
 */
import { HevyAuthError, HevyClient } from "hevy2garmin";
import { progress, replaceLift, replacements, swapReasons, today, type HevyWorkout, type Lift, type Routine, type SwapReason, type Today } from "hevy2garmin/planner";
import { getDb } from "./db";
import { resolveHevyKey } from "./hevy-sync";

type Sql = ReturnType<typeof getDb>;
export type LoggedWorkout = HevyWorkout & { id: string };
export interface GymLog { /** Everything that Hevy had at this moment is in the log. */ at: string; workouts: LoggedWorkout[] }

/** The weights come from the last 180 days, and the days above that cover a holiday. */
const KEEP_DAYS = 240;
/** A page that is opened again within this time does not ask Hevy again. */
const FRESH_MS = 5 * 60_000;
/** After an error the page waits this long before it asks again. */
const RETRY_MS = 60_000;
const DAY = 86_400_000;

const read = async <T>(sql: Sql, key: string): Promise<T | null> => ((await sql`SELECT value FROM app_cache WHERE key = ${key} LIMIT 1`)[0]?.value as T | undefined) ?? null;
const write = (sql: Sql, key: string, value: unknown) => sql`
  INSERT INTO app_cache (key, value, updated_at) VALUES (${key}, ${sql.json(value)}, NOW())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const keep = (w: any): LoggedWorkout => ({
  id: String(w.id), start_time: w.start_time, end_time: w.end_time,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  exercises: (w.exercises ?? []).map((e: any) => ({ title: e.title, sets: (e.sets ?? []).map((s: any) => ({ type: s.type, weight_kg: s.weight_kg ?? null, reps: s.reps ?? null })) })),
});

type LogClient = Pick<HevyClient, "getWorkouts" | "getWorkoutEventsSince">;

/** The log with everything new from Hevy. The first call reads all recent workouts, and later calls only the changes. */
export async function refreshLog(client: LogClient, old: GymLog | null, now = new Date()): Promise<GymLog> {
  const at = now.toISOString(), oldest = now.getTime() - KEEP_DAYS * DAY;
  const recent = (all: LoggedWorkout[]) => all.filter((w) => Date.parse(w.start_time) >= oldest).sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));
  if (old) {
    const { events, truncated } = await client.getWorkoutEventsSince(old.at, { maxPages: 5 });
    if (!truncated) {
      const all = new Map(old.workouts.map((w) => [w.id, w]));
      for (const e of [...events].reverse()) { // Hevy gives the newest first, and the newest has to win
        if (e.type === "deleted") all.delete(String(e.id ?? e.workout?.id));
        else if (e.workout?.id) all.set(String(e.workout.id), keep(e.workout));
      }
      return { at, workouts: recent([...all.values()]) };
    }
  }
  const all: LoggedWorkout[] = [];
  for (let page = 1; ; page++) {
    const { workouts = [], page_count } = await client.getWorkouts(page, 10);
    all.push(...workouts.map(keep));
    if (!workouts.length || (page_count != null && page >= page_count) || workouts.every((w) => Date.parse(w.start_time) < oldest)) break;
  }
  return { at, workouts: recent(all) };
}

/** Only these words reach the page. The error's own text stays out, because it can hold a part of the request. */
export type Problem = "refused" | "silent";
export const problemOf = (err: unknown): Problem => (err instanceof HevyAuthError ? "refused" : "silent");
let failed: { at: number; problem: Problem } | null = null;

async function loadLog(sql: Sql): Promise<{ log: LoggedWorkout[]; at: string | null; problem: Problem | null }> {
  const old = await read<GymLog>(sql, "gym_log");
  if (old && Date.now() - Date.parse(old.at) < FRESH_MS) return { log: old.workouts, at: old.at, problem: null };
  if (failed && Date.now() - failed.at < RETRY_MS) return { log: old?.workouts ?? [], at: old?.at ?? null, problem: failed.problem };
  try {
    const key = await resolveHevyKey();
    if (!key) throw new Error("Hevy is not connected.");
    const fresh = await refreshLog(new HevyClient(key, undefined, { callDelayMs: 150 }), old);
    await write(sql, "gym_log", fresh);
    failed = null;
    return { log: fresh.workouts, at: fresh.at, problem: null };
  } catch (err) {
    // The plan is still useful in a gym without a connection to Hevy, so the page shows it and says how old the log is.
    failed = { at: Date.now(), problem: problemOf(err) };
    return { log: old?.workouts ?? [], at: old?.at ?? null, problem: failed.problem };
  }
}

export interface PlanView { today: Today; next: number; row: { name: string; last: string | null }[]; logAt: string | null; problem: Problem | null }

export async function loadPlan(options: { minutes?: number; workout?: number } = {}): Promise<PlanView | null> {
  const sql = getDb(), routine = await read<Routine>(sql, "gym_plan");
  if (!routine) return null;
  const { log, at, problem } = await loadLog(sql), p = progress(routine, log);
  const workout = options.workout !== undefined && routine.workouts[options.workout] ? options.workout : undefined;
  return { today: today(routine, log, { now: new Date().toISOString(), minutes: options.minutes, workout }), next: p.next, row: routine.workouts.map((w, i) => ({ name: w.name, last: p.last[i] ?? null })), logAt: at, problem };
}

export const isReason = (x: unknown): x is SwapReason => typeof x === "string" && Object.hasOwn(swapReasons, x);

export async function planReplacements(workout: number, from: string): Promise<Lift[]> {
  const sql = getDb(), routine = await read<Routine>(sql, "gym_plan");
  if (!routine?.workouts[workout]) return [];
  return replacements(routine, (await loadLog(sql)).log, workout, from);
}

/** Saves a replacement. The new exercise has to be one that the planner offers, so a request cannot put anything else into the plan. */
export async function savePlanReplacement(workout: number, from: string, to: string, reason: SwapReason): Promise<boolean> {
  const lift = (await planReplacements(workout, from)).find((l) => l.name === to);
  if (!lift) return false;
  const sql = getDb(), routine = (await read<Routine>(sql, "gym_plan"))!;
  await write(sql, "gym_plan", replaceLift(routine, workout, from, lift, reason, new Date().toISOString()));
  return true;
}
