/**
 * The gym plan: a saved routine, the workouts it reads its weights from, and what the plan page shows.
 *
 * The planning itself is in `hevy2garmin/planner`. This file only stores and loads, and `hevy-next` writes the
 * one routine in Hevy. The workouts come from `hevy_workouts` (lib/workout-sets.ts). The other values live in
 * app_cache: `gym_plan` holds the plan, `gym_hevy` the routine in Hevy and `hevy_exercises` Hevy's ids of the exercises.
 */
import { HevyAuthError, HevyClient } from "hevy2garmin";
import { progress, replaceLift, replacements, swapReasons, today, type HevyWorkout, type Lift, type Routine, type SwapReason, type Today } from "hevy2garmin/planner";
import { getDb } from "./db";
import { sendNext, toHevy, turnOf, type NextState } from "./hevy-next";
import { resolveHevyKey } from "./hevy-sync";
import { loadSetsState, readWorkoutsStep, type WorkoutReader } from "./workout-sets";

const hevy = (key: string) => new HevyClient(key, undefined, { callDelayMs: 150 });

type Sql = ReturnType<typeof getDb>;

/** The weights come from the last 180 days, and the days above that cover a holiday. */
const KEEP_DAYS = 240;
/** A page that is opened again within this time does not ask Hevy again. */
const FRESH_MS = 5 * 60_000;
/** After an error the page waits this long before it asks again. */
const RETRY_MS = 60_000;
/** One call reads at most this many steps of a long history, which is 400 workouts. The next call goes on from there. */
const STEPS = 8;
const DAY = 86_400_000;

const read = async <T>(sql: Sql, key: string): Promise<T | null> => ((await sql`SELECT value FROM app_cache WHERE key = ${key} LIMIT 1`)[0]?.value as T | undefined) ?? null;
const write = (sql: Sql, key: string, value: unknown) => sql`
  INSERT INTO app_cache (key, value, updated_at) VALUES (${key}, ${sql.json(value)}, NOW())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
`;

/** The recent workouts that Hevy still has, the oldest first. */
export async function recentWorkouts(sql: Sql, now = new Date()): Promise<HevyWorkout[]> {
  const rows = await sql`
    SELECT start_time, end_time, exercises FROM hevy_workouts
    WHERE start_time >= ${new Date(now.getTime() - KEEP_DAYS * DAY).toISOString()}::timestamptz AND end_time IS NOT NULL AND deleted_in_hevy_at IS NULL
    ORDER BY start_time`;
  return rows.map((r) => ({ ...r, start_time: new Date(r.start_time).toISOString(), end_time: new Date(r.end_time).toISOString() }));
}

/** Reads what is new in Hevy. Gives false when a long history is not read to its end yet. */
export async function readNew(sql: Sql, client: WorkoutReader): Promise<boolean> {
  for (let i = 0; i < STEPS; i++) if ((await readWorkoutsStep(sql, client)).complete) return true;
  return false;
}

/** Only these words reach the page. The error's own text stays out, because it can hold a part of the request. */
export type Problem = "refused" | "silent" | "reading" | "off";
export const problemOf = (err: unknown): "refused" | "silent" => (err instanceof HevyAuthError ? "refused" : "silent");
let failed: { at: number; problem: Problem } | null = null;

async function loadLog(sql: Sql): Promise<{ log: HevyWorkout[]; at: string | null; problem: Problem | null }> {
  const kept = async (problem: Problem | null) => ({ log: await recentWorkouts(sql), at: (await loadSetsState(sql)).readAt?.toISOString() ?? null, problem });
  const { enabled, readAt } = await loadSetsState(sql);
  if (!enabled) return kept("off");
  if (readAt && Date.now() - readAt.getTime() < FRESH_MS) return kept(null);
  if (failed && Date.now() - failed.at < RETRY_MS) return kept(failed.problem);
  let problem: Problem | null;
  try {
    const key = await resolveHevyKey();
    if (!key) throw new Error("Hevy is not connected.");
    problem = (await readNew(sql, hevy(key))) ? null : "reading";
    failed = null;
  } catch (err) {
    // The plan is still useful in a gym without a connection to Hevy, so the page shows it and says how old the log is.
    problem = problemOf(err);
    failed = { at: Date.now(), problem };
  }
  return kept(problem);
}

export interface PlanView {
  today: Today; next: number; row: { name: string; last: string | null }[]; logAt: string | null; problem: Problem | null;
  /** The minutes that the user chose for the next workout. */
  minutes: number | null;
  /** The routine in Hevy: `ready` when it holds the next workout, and `off` when this is not switched on. */
  hevy: "off" | "ready" | "waiting" | "failed" | "gone";
}

const hevyOf = (state: NextState | null): PlanView["hevy"] => (!state?.on ? "off" : state.gone ? "gone" : state.failed ? "failed" : state.id ? "ready" : "waiting");
const chosen = (state: NextState | null, turn: string) => (state?.time?.turn === turn ? state.time.minutes : undefined);

export async function loadPlan(options: { minutes?: number; workout?: number } = {}): Promise<PlanView | null> {
  const sql = getDb(), [routine, state] = await Promise.all([read<Routine>(sql, "gym_plan"), read<NextState>(sql, "gym_hevy")]);
  if (!routine) return null;
  const { log, at, problem } = await loadLog(sql), p = progress(routine, log), mine = chosen(state, turnOf(p));
  const workout = options.workout !== undefined && routine.workouts[options.workout] ? options.workout : p.next;
  const minutes = workout === p.next ? mine : options.minutes;
  return {
    today: today(routine, log, { now: new Date().toISOString(), minutes, workout }), next: p.next, row: routine.workouts.map((w, i) => ({ name: w.name, last: p.last[i] ?? null })), logAt: at, problem,
    minutes: mine ?? null, hevy: hevyOf(state),
  };
}

/** Hevy's ids of the exercises. They are read again only when a title is not among them. */
async function exerciseIds(sql: Sql, client: HevyClient, titles: string[]): Promise<Map<string, string>> {
  const known = await read<Record<string, string>>(sql, "hevy_exercises");
  if (known && titles.every((t) => Object.hasOwn(known, t))) return new Map(Object.entries(known));
  const all: Record<string, string> = {};
  for (let page = 1; ; page++) {
    const { exercise_templates = [], page_count } = await client.getExerciseTemplates(page);
    for (const e of exercise_templates) all[e.title] = e.id;
    if (!exercise_templates.length || page >= (page_count ?? 1)) break;
  }
  await write(sql, "hevy_exercises", all);
  return new Map(Object.entries(all));
}

let queue: Promise<unknown> = Promise.resolve();
/** Changes of the routine in Hevy run one after the other, so that two of them never create two routines. */
const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const run = queue.then(work, work); queue = run.catch(() => null); return run; };

/** Puts the next workout into Hevy when it differs from what is there. Gives false when that did not work. */
export const pushNext = (): Promise<boolean> => inTurn(async () => {
  const sql = getDb(), state = await read<NextState>(sql, "gym_hevy");
  if (!state?.on || state.gone) return true;
  let latest = state;
  const save = (s: NextState) => { latest = s; return write(sql, "gym_hevy", s); };
  try {
    const [routine, key] = await Promise.all([read<Routine>(sql, "gym_plan"), resolveHevyKey()]);
    if (!routine || !key) return false;
    const { log, problem } = await loadLog(sql);
    if (problem) return false; // an old log can name a workout that is already done
    const p = progress(routine, log), day = today(routine, log, { now: new Date().toISOString(), minutes: chosen(state, turnOf(p)), workout: p.next });
    const client = hevy(key), body = toHevy(day, await exerciseIds(sql, client, day.lifts.map((l) => l.title)));
    const done = await sendNext(client, state, body, save);
    if (done !== state || state.failed) await save({ ...done, failed: undefined });
    return true;
  } catch (err) {
    console.error(`The next workout is not in Hevy: ${problemOf(err)}`);
    await save({ ...latest, failed: true }).catch(() => null);
    return false;
  }
});

/** What another program needs to ask the user about the time of the next workout, and to see that an answer arrived. */
export interface NextTime { turn: string; name: string; minutes: number | null; hevy: PlanView["hevy"] }

export async function nextTime(): Promise<NextTime | null> {
  const sql = getDb(), routine = await read<Routine>(sql, "gym_plan");
  if (!routine) return null;
  // Another program can ask this every few minutes, so it reads what is kept here and never asks Hevy.
  const p = progress(routine, await recentWorkouts(sql)), state = await read<NextState>(sql, "gym_hevy");
  return { turn: turnOf(p), name: routine.workouts[p.next]!.name, minutes: chosen(state, turnOf(p)) ?? null, hevy: hevyOf(state) };
}

/**
 * Saves the time for the next workout, or goes back to the planned time with null, and brings Hevy up to date.
 * With `turn` it saves only when that workout is still the next one, so a late answer never changes the workout after it.
 */
export async function savePlanTime(minutes: number | null, turn?: string): Promise<"saved" | "waiting" | "over"> {
  const over = await inTurn(async () => {
    const sql = getDb(), routine = await read<Routine>(sql, "gym_plan");
    if (!routine) return true;
    const now = turnOf(progress(routine, (await loadLog(sql)).log));
    if (turn !== undefined && turn !== now) return true;
    const state = await read<NextState>(sql, "gym_hevy");
    await write(sql, "gym_hevy", { ...(state ?? { on: false }), time: minutes === null ? undefined : { turn: now, minutes } });
    return false;
  });
  if (over) return "over";
  return (await pushNext()) ? "saved" : "waiting";
}

/** Creates the routine again after the user deleted it in Hevy and changed their mind. */
export async function restoreNext(): Promise<boolean> {
  await inTurn(async () => {
    const sql = getDb(), state = await read<NextState>(sql, "gym_hevy");
    if (state?.gone) await write(sql, "gym_hevy", { on: true, time: state.time });
  });
  return pushNext();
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
  await pushNext(); // when Hevy does not answer, the plan is still saved and the page says so
  return true;
}
