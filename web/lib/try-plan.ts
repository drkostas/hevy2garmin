/**
 * The gym plan of a visitor of the demo site, from their own workouts in Hevy.
 *
 * It keeps nothing. The workouts and the plan go to the visitor's page sealed, and the page sends them back with
 * the next press, so the server needs no database and does not ask Hevy again. Nobody can change what is sealed.
 */
import { HevyAuthError, HevyClient } from "hevy2garmin";
import { fixedMinutes, makeRoutine, progress, replaceLift, replacements, rulesWith, today, type HevyWorkout, type Lift, type SwapReason, type Wishes } from "hevy2garmin/planner";
import type { Answers } from "./gym-wishes";
import { MINUTES, WORKOUTS } from "./gym-wishes";
import { lengthsOf, usualOf, type Plan } from "./hevy-next";
import type { TryPlanView } from "./try-words";

const DAY = 86_400_000;
/** The planner takes habits and weights from half a year. */
const READ_DAYS = 180;
/** Hevy gives ten workouts at a time, and this many pages are a workout on every day of that half year. */
const MOST_PAGES = 18;
const AT_ONCE = 4;
/** The most exercises that the question about unwanted ones offers. */
const OFFERED = 24;
/**
 * The most minutes of a workout that no set explains. The planner learns them from the log, and there a long talk or
 * a watch that was stopped late looks like a slow warm-up. Without a limit it plans one exercise for 45 minutes.
 */
const MOST_FIXED_MINUTES = 10;

/** Only what the planner reads. Names, notes and pictures of a workout stay out. */
function slim(w: HevyWorkout): HevyWorkout {
  return {
    start_time: w.start_time, end_time: w.end_time,
    exercises: (w.exercises ?? []).map((e) => ({ title: e.title, sets: (e.sets ?? []).map((s) => ({ type: s.type, weight_kg: s.weight_kg ?? null, reps: s.reps ?? null })) })),
  };
}

/** The visitor's workouts of the last half year, the oldest first, or "ended" when Hevy no longer takes the sign-in. */
export async function halfYear(token: string, now = Date.now()): Promise<HevyWorkout[] | "ended"> {
  const client = new HevyClient(undefined, undefined, { accessToken: token }), since = new Date(now - READ_DAYS * DAY).toISOString();
  const page = async (n: number) => {
    const d = await client.getWorkouts(n, 10);
    return { workouts: (d.workouts ?? []) as HevyWorkout[], pages: d.page_count ?? 1 };
  };
  try {
    const first = await page(1), all = [...first.workouts], last = Math.min(first.pages, MOST_PAGES);
    const older = () => all.some((w) => Date.parse(w.start_time) < Date.parse(since));
    for (let n = 2; n <= last && !older(); n += AT_ONCE) {
      const next = await Promise.all(Array.from({ length: Math.min(AT_ONCE, last - n + 1) }, (_, i) => page(n + i)));
      all.push(...next.flatMap((p) => p.workouts));
    }
    return all
      .filter((w) => w.end_time && Date.parse(w.start_time) >= Date.parse(since))
      .map((w) => slim({ ...w, start_time: new Date(w.start_time).toISOString(), end_time: new Date(w.end_time).toISOString() }))
      .sort((a, b) => a.start_time.localeCompare(b.start_time));
  } catch (err) {
    if (err instanceof HevyAuthError) return "ended";
    throw err;
  }
}

const nearest = (all: number[], x: number) => all.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));

/** The answers that fit the log, so that a visitor sees a plan after one press. */
export function answersFrom(log: HevyWorkout[], now = Date.now()): Answers {
  const recent = log.filter((w) => Date.parse(w.start_time) >= now - 56 * DAY);
  const long = recent.map((w) => (Date.parse(w.end_time) - Date.parse(w.start_time)) / 60_000).filter((m) => m > 15 && m < 180).sort((a, b) => a - b);
  const weeks = recent.length ? Math.max(1, (now - Date.parse(recent[0]!.start_time)) / (7 * DAY)) : 1;
  return {
    workouts: recent.length ? nearest(WORKOUTS, recent.length / weeks) : 3,
    minutes: long.length ? nearest(MINUTES, long[Math.floor(long.length / 2)]!) : 45,
    parts: [], never: [], barbell: null, dumbbell: null,
  };
}

/** The exercises of the log, the most frequent first. */
export function exercisesOf(log: HevyWorkout[]): string[] {
  const times = new Map<string, number>();
  for (const w of log) for (const e of w.exercises) times.set(e.title, (times.get(e.title) ?? 0) + 1);
  return [...times].sort((a, b) => b[1] - a[1]).slice(0, OFFERED).map(([t]) => t);
}

/** Makes the plan, or gives the reason when no week fits. */
export async function planFrom(wishes: Wishes, log: HevyWorkout[], now = new Date().toISOString()): Promise<Plan | string> {
  const own = fixedMinutes(log, rulesWith()).minutes;
  const made = await makeRoutine({ ...wishes, rules: { pace: { fixedMinutes: Math.min(MOST_FIXED_MINUTES, own) } } }, log, { now });
  return made.ok ? { ...made.routine, wishes } : made.reason;
}

/** Every workout of the plan in each length, so that the page changes between them without the server. */
export function tryView(plan: Plan, log: HevyWorkout[], now = new Date().toISOString()): TryPlanView {
  const { next, last } = progress(plan, log), lengths = lengthsOf(plan);
  return {
    lengths, usual: usualOf(plan), next, last,
    days: Object.fromEntries(lengths.map((minutes) => [minutes, plan.workouts.map((_, workout) => today(plan, log, { now, minutes, workout }))])),
  };
}

export const swapsFor = (plan: Plan, log: HevyWorkout[], workout: number, from: string): Lift[] => (plan.workouts[workout] ? replacements(plan, log, workout, from) : []);

/** The plan with another exercise, or null when the planner does not offer that one here. */
export function swapped(plan: Plan, log: HevyWorkout[], workout: number, from: string, to: string, reason: SwapReason, at = new Date().toISOString()): Plan | null {
  const lift = swapsFor(plan, log, workout, from).find((l) => l.name === to);
  return lift ? { ...replaceLift(plan, workout, from, lift, reason, at), wishes: plan.wishes } : null;
}
