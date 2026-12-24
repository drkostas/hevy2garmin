/**
 * The gym plan: a saved routine, the Hevy log it reads its weights from, and what the plan page shows.
 *
 * The planning itself is in `hevy2garmin/planner`. This file only stores and loads, and `hevy-next` writes the
 * one routine in Hevy. The values live in app_cache: `gym_plan` holds the plan, `gym_log` the workouts,
 * `gym_hevy` the routine in Hevy and `hevy_exercises` Hevy's ids of the exercises.
 */
import { HevyAuthError, HevyClient } from "hevy2garmin";
import { progress, replaceLift, replacements, swapReasons, today, type HevyWorkout, type Lift, type Routine, type SwapReason, type Today } from "hevy2garmin/planner";
import { getDb } from "./db";
import { sendNext, toHevy, turnOf, type NextState } from "./hevy-next";
import { resolveHevyKey } from "./hevy-sync";

const hevy = (key: string) => new HevyClient(key, undefined, { callDelayMs: 150 });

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
    const fresh = await refreshLog(hevy(key), old);
    await write(sql, "gym_log", fresh);
    failed = null;
    return { log: fresh.workouts, at: fresh.at, problem: null };
  } catch (err) {
    // The plan is still useful in a gym without a connection to Hevy, so the page shows it and says how old the log is.
    failed = { at: Date.now(), problem: problemOf(err) };
    return { log: old?.workouts ?? [], at: old?.at ?? null, problem: failed.problem };
  }
}

export interface PlanView {
  today: Today; next: number; row: { name: string; last: string | null }[]; logAt: string | null; problem: Problem | null;
  /** The minutes that the user chose for the next workout. */
  minutes: number | null;
  /** The routine in Hevy: `ready` when it holds the next workout, and `off` when this is not switched on. */
  hevy: "off" | "ready" | "waiting" | "failed" | "gone";
}

const chosen = (state: NextState | null, turn: string) => (state?.time?.turn === turn ? state.time.minutes : undefined);

export async function loadPlan(options: { minutes?: number; workout?: number } = {}): Promise<PlanView | null> {
  const sql = getDb(), [routine, state] = await Promise.all([read<Routine>(sql, "gym_plan"), read<NextState>(sql, "gym_hevy")]);
  if (!routine) return null;
  const { log, at, problem } = await loadLog(sql), p = progress(routine, log), mine = chosen(state, turnOf(p));
  const workout = options.workout !== undefined && routine.workouts[options.workout] ? options.workout : p.next;
  const minutes = workout === p.next ? mine : options.minutes;
  return {
    today: today(routine, log, { now: new Date().toISOString(), minutes, workout }), next: p.next, row: routine.workouts.map((w, i) => ({ name: w.name, last: p.last[i] ?? null })), logAt: at, problem,
    minutes: mine ?? null, hevy: !state?.on ? "off" : state.gone ? "gone" : state.failed ? "failed" : state.id ? "ready" : "waiting",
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

/** Saves the time for the next workout, or goes back to the planned time with null, and brings Hevy up to date. */
export async function savePlanTime(minutes: number | null): Promise<boolean> {
  await inTurn(async () => {
    const sql = getDb(), [routine, state] = await Promise.all([read<Routine>(sql, "gym_plan"), read<NextState>(sql, "gym_hevy")]);
    if (!routine) return;
    const time = minutes === null ? undefined : { turn: turnOf(progress(routine, (await loadLog(sql)).log)), minutes };
    await write(sql, "gym_hevy", { ...(state ?? { on: false }), time });
  });
  return pushNext();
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
