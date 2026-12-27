/**
 * The gym plan: a saved routine, the workouts it reads its weights from, and what the plan page shows.
 *
 * The planning itself is in `hevy2garmin/planner`. This file only stores and loads, and `hevy-next` writes the
 * routines in Hevy. The workouts come from `hevy_workouts` (lib/workout-sets.ts). The other values live in
 * app_cache: `gym_plan` holds the plan, `gym_draft` one that the user has not taken yet, `gym_hevy` the routines in Hevy and `hevy_exercises` Hevy's ids of the exercises.
 */
import { HevyAuthError, HevyClient } from "hevy2garmin";
import { isHard, legsLater, makeRoutine, progress, replaceLift, replacements, rulesWith, swapReasons, takeLighter, today, type HevyWorkout, type Lift, type SportSession, type SwapReason, type Today, type Wishes } from "hevy2garmin/planner";
import { getDb } from "./db";
import { garminSessions } from "./garmin-sports";
import { lengthsOf, sendSlot, slotsOf, toHevy, usualOf, type NextState, type Plan, type SlotState } from "./hevy-next";
import { resolveHevyKey } from "./hevy-sync";
import { loadDisplayZone } from "./display-time";
import { didSport, recentSessions, untilText } from "./sport-sessions";
import { loadWeightUnit } from "./weight-unit-settings";
import type { WeightUnit } from "./weight-units";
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

/**
 * The recent workouts that Hevy still has, the oldest first. `made` is when the plan was made. Everything from some
 * weeks before it is read, because the lighter weeks are counted from there and may not move when old days drop out.
 */
export async function recentWorkouts(sql: Sql, now = new Date(), made = now.toISOString()): Promise<HevyWorkout[]> {
  const since = new Date(Math.min(now.getTime(), Date.parse(made)) - KEEP_DAYS * DAY).toISOString();
  const rows = await sql`
    SELECT start_time, end_time, exercises FROM hevy_workouts
    WHERE start_time >= ${since}::timestamptz AND end_time IS NOT NULL AND deleted_in_hevy_at IS NULL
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

/** Asks Hevy when the last answer is older than `oldest` milliseconds. */
async function loadLog(sql: Sql, plan: { made: string }, oldest = FRESH_MS): Promise<{ log: HevyWorkout[]; at: string | null; problem: Problem | null }> {
  const kept = async (problem: Problem | null) => ({ log: await recentWorkouts(sql, undefined, plan.made), at: (await loadSetsState(sql)).readAt?.toISOString() ?? null, problem });
  const { enabled, readAt } = await loadSetsState(sql);
  if (!enabled) return kept("off");
  if (readAt && Date.now() - readAt.getTime() < oldest) return kept(null);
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

/** The runs of a view on another database when there is one, and otherwise the ones of the user's Garmin account. */
const sessionsOf = (sql: Sql) => (process.env.H2G_SPORTS_DATABASE_URL ? recentSessions() : garminSessions(sql));

export interface PlanView {
  unit: WeightUnit;
  today: Today; next: number; minutes: number; /** The lengths to choose from. */ lengths: number[]; /** The one that needs no choice. */ usual: number; row: { name: string; last: string | null; /** What it has now, for its picture. */ lifts: Today["lifts"] }[]; logAt: string | null; problem: Problem | null;
  /** Set when a run or another sport moved the legs. `legs` is the workout that waits. */
  moved: { legs: number; did: string; minutes: number; at: string; until: string } | null;
  /** The runs could not be read, so the plan does not know about them. */
  noSports: boolean;
  /** The routines in Hevy, or null when this is not switched on. */
  hevy: { ready: string[]; gone: string[]; /** Routines of an earlier plan, which only the user can delete. */ old: string[]; failed: boolean } | null;
}

function hevyOf(state: NextState | null, titles: string[]): PlanView["hevy"] {
  if (!state?.on) return null;
  const of = (t: string) => state.routines?.[t];
  return { ready: titles.filter((t) => of(t)?.id), gone: titles.filter((t) => of(t)?.gone), old: Object.keys(state.routines ?? {}).filter((t) => of(t)?.id && !titles.includes(t)), failed: !!state.failed };
}

export async function loadPlan(options: { minutes?: number; workout?: number } = {}): Promise<PlanView | null> {
  const sql = getDb(), [routine, state, unit] = await Promise.all([read<Plan>(sql, "gym_plan"), read<NextState>(sql, "gym_hevy"), loadWeightUnit(sql)]);
  if (!routine) return null;
  const [log, sessions] = await Promise.all([loadLog(sql, routine), sessionsOf(sql)]);
  return viewOf(routine, log, sessions, state, unit, options);
}

/** What the page shows, from values alone. */
export function viewOf(routine: Plan, { log, at, problem }: Awaited<ReturnType<typeof loadLog>>, sessions: SportSession[] | null, state: NextState | null, unit: WeightUnit, options: { minutes?: number; workout?: number } = {}, now = new Date().toISOString()): PlanView {
  const p = progress(routine, log), moved = legsLater(routine, log, sessions ?? [], now), next = moved?.workout ?? p.next, usual = usualOf(routine), minutes = options.minutes ?? usual;
  const workout = options.workout !== undefined && routine.workouts[options.workout] ? options.workout : next;
  return {
    unit, lengths: lengthsOf(routine), usual, today: today(routine, log, { now, minutes, workout }), next, minutes, row: routine.workouts.map((w, i) => ({ name: w.name, last: p.last[i] ?? null, lifts: today(routine, log, { now, minutes, workout: i }).lifts })), logAt: at, problem,
    moved: moved && { legs: p.next, did: didSport(moved.after.sport)!, minutes: Math.round((Date.parse(moved.after.end) - Date.parse(moved.after.start)) / 60_000), at: moved.after.start, until: moved.until }, noSports: sessions === null,
    hevy: hevyOf(state, slotsOf(routine, p).map((s) => s.title)),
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

/** Brings the routines in Hevy up to date. Gives false when that did not work. */
export const pushNext = (oldest = FRESH_MS): Promise<boolean> => inTurn(async () => {
  const sql = getDb(), state = await read<NextState>(sql, "gym_hevy");
  if (!state?.on) return true;
  let latest = state;
  const save = (s: NextState) => { latest = s; return write(sql, "gym_hevy", s); };
  try {
    const [routine, key] = await Promise.all([read<Plan>(sql, "gym_plan"), resolveHevyKey()]);
    if (!routine || !key) return false;
    const { log, problem } = await loadLog(sql, routine, oldest);
    if (problem) return false; // an old log can name a workout that is already done
    const now = new Date().toISOString(), client = hevy(key), [sessions, unit] = await Promise.all([sessionsOf(sql), loadWeightUnit(sql)]);
    // The new weights matter more than the note about a run, so they go to Hevy also when the runs could not be read.
    const moved = legsLater(routine, log, sessions ?? [], now), rules = rulesWith(routine.rules);
    const wait = moved && `You ${didSport(moved.after.sport)}, so do another workout before this one until ${untilText(moved.until, await loadDisplayZone(sql))}.`;
    const days = slotsOf(routine, progress(routine, log)).map((s) => ({ ...s, day: today(routine, log, { now, minutes: s.minutes, workout: s.workout }) }));
    const ids = await exerciseIds(sql, client, days.flatMap((d) => d.day.lifts.map((l) => l.title)));
    // Hevy puts a new routine above the older ones, so the last one is made first.
    for (const { title, day } of days.reverse()) {
      const keep = (s: SlotState) => save({ ...latest, routines: { ...latest.routines, [title]: s } });
      const old = latest.routines?.[title] ?? {}, done = await sendSlot(client, old, toHevy(title, day, ids, day.lifts.some((l) => isHard(l.name, rules)) ? wait : null, unit), keep);
      if (done !== old) await keep(done);
    }
    const titles = new Set(days.map((d) => d.title)), old = Object.entries(latest.routines ?? {}).filter(([t]) => !titles.has(t));
    if (old.length) { // routines of an earlier plan leave the list when the user has deleted them
      const there = new Set((await client.getAllRoutines()).map((r) => r.id)), gone = old.filter(([, s]) => !s.id || !there.has(s.id)).map(([t]) => t);
      if (gone.length) await save({ ...latest, routines: Object.fromEntries(Object.entries(latest.routines!).filter(([t]) => !gone.includes(t))) });
    }
    if (latest.failed) await save({ ...latest, failed: undefined });
    return true;
  } catch (err) {
    console.error(`The routines in Hevy are not up to date: ${problemOf(err)}`);
    await save({ ...latest, failed: true }).catch(() => null);
    return false;
  }
});

/** For a workout that Hevy has just reported, and for a scheduled sync. It never fails the sync. */
export const pushAfterWorkout = async (): Promise<void> => { await pushNext(0).catch(() => null); };

/** Creates the routines again that the user deleted in Hevy, after they changed their mind. */
export async function restoreNext(): Promise<boolean> {
  await inTurn(async () => {
    const sql = getDb(), state = await read<NextState>(sql, "gym_hevy");
    if (state?.routines) await write(sql, "gym_hevy", { ...state, routines: Object.fromEntries(Object.entries(state.routines).filter(([, s]) => !s.gone)) });
  });
  return pushNext();
}

/** Switches the routines in Hevy on or off. Off changes nothing in Hevy, it only stops the updates. */
export async function setNext(on: boolean): Promise<boolean> {
  await inTurn(async () => {
    const sql = getDb();
    await write(sql, "gym_hevy", { ...(await read<NextState>(sql, "gym_hevy")), on, failed: undefined });
  });
  return on ? pushNext() : true;
}

/** What the page with the questions shows. */
export interface Questions {
  unit: WeightUnit;
  /** The answers that the present plan or the draft came from. */
  wishes: Wishes | null;
  /** The exercises of the user's recent workouts, the most frequent first. */
  exercises: string[];
  draft: Plan | null;
  hasPlan: boolean;
  problem: Problem | null;
}

const OFFERED = 24;

export async function loadQuestions(): Promise<Questions> {
  const sql = getDb(), [plan, draft, unit] = await Promise.all([read<Plan>(sql, "gym_plan"), read<Plan>(sql, "gym_draft"), loadWeightUnit(sql)]);
  const { log, problem } = await loadLog(sql, { made: new Date().toISOString() }), times = new Map<string, number>();
  for (const w of log) for (const e of w.exercises) times.set(e.title, (times.get(e.title) ?? 0) + 1);
  return { unit, wishes: draft?.wishes ?? plan?.wishes ?? null, exercises: [...times].sort((a, b) => b[1] - a[1]).slice(0, OFFERED).map(([t]) => t), draft, hasPlan: !!plan, problem };
}

/** Plans the workouts from the answers and keeps them as a draft. Gives the reason when that is not possible. The present plan stays as it is. */
export async function makeDraft(wishes: Wishes): Promise<string | null> {
  const sql = getDb(), now = new Date().toISOString(), [plan, { log }] = await Promise.all([read<Plan>(sql, "gym_plan"), loadLog(sql, { made: now })]);
  // What the user replaced for good in the present plan stays away from the next one too.
  const never = [...new Set([...(wishes.never ?? []), ...(plan?.never ?? [])])];
  const made = await makeRoutine({ ...wishes, never }, log, { now });
  if (!made.ok) return made.reason;
  await write(sql, "gym_draft", { ...made.routine, wishes } satisfies Plan);
  return null;
}

/** Takes the draft as the plan. Gives false when there is none. */
export async function takeDraft(): Promise<boolean> {
  const sql = getDb(), draft = await read<Plan>(sql, "gym_draft");
  if (!draft) return false;
  await write(sql, "gym_plan", { ...draft, made: new Date().toISOString() });
  await sql`DELETE FROM app_cache WHERE key = ${"gym_draft"}`;
  await pushNext();
  return true;
}

export const isReason = (x: unknown): x is SwapReason => typeof x === "string" && Object.hasOwn(swapReasons, x);

export async function planReplacements(workout: number, from: string): Promise<Lift[]> {
  const sql = getDb(), routine = await read<Plan>(sql, "gym_plan");
  if (!routine?.workouts[workout]) return [];
  return replacements(routine, (await loadLog(sql, routine)).log, workout, from);
}

/** Takes the lighter week that began at `from`, or trains as usual in it. Gives false when that week is not the present one. */
export async function saveLighter(from: string, take: boolean): Promise<boolean> {
  const sql = getDb(), routine = await read<Plan>(sql, "gym_plan");
  if (!routine || today(routine, (await loadLog(sql, routine)).log, { now: new Date().toISOString() }).lighter?.from !== from) return false;
  await write(sql, "gym_plan", takeLighter(routine, from, take));
  await pushNext();
  return true;
}

/** Saves a replacement. The new exercise has to be one that the planner offers, so a request cannot put anything else into the plan. */
export async function savePlanReplacement(workout: number, from: string, to: string, reason: SwapReason): Promise<boolean> {
  const lift = (await planReplacements(workout, from)).find((l) => l.name === to);
  if (!lift) return false;
  const sql = getDb(), routine = (await read<Plan>(sql, "gym_plan"))!;
  await write(sql, "gym_plan", replaceLift(routine, workout, from, lift, reason, new Date().toISOString()));
  await pushNext(); // when Hevy does not answer, the plan is still saved and the page says so
  return true;
}
