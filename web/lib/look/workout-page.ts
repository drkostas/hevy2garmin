/** What the page of one workout and the same screen of the phone app show. */
import { getDb } from "../db";
import { demoMode } from "../demo";
import { demoDrawn, demoHeart } from "../demo-data";
import { loadWorkout, setsOf, totalsOf, type DrawnState, type DrawnWorkout } from "../drawn-workouts";
import { ifNoTable } from "../missing-table";
import type { Voice } from "./columns";
import type { DrawnSet } from "./mountains";
import { loadSyncPlan, loadVoice, type SyncPlan } from "./page-data";
import { problemOf } from "./problem";
import { bestText, dayText, liftedText, nameOf, nextSync, setText } from "./words";

export interface OneData {
  workout: DrawnWorkout | null;
  voice: Voice;
  plan: SyncPlan | null;
  heart: number[] | null;
  state: "ok" | "no-database" | "down";
}

const NOTHING: OneData = { workout: null, voice: { unit: "kg", timeZone: undefined }, plan: null, heart: null, state: "ok" };

async function loadHeart(sql: ReturnType<typeof getDb>, id: string): Promise<number[] | null> {
  const rows = (await sql`SELECT data FROM hr_cache WHERE hevy_id = ${id} LIMIT 1`.catch(ifNoTable([] as Array<{ data: unknown }>))) as Array<{ data: unknown }>;
  const samples = (rows[0]?.data as { samples?: unknown } | null | undefined)?.samples;
  const values = Array.isArray(samples) ? samples.map(Number).filter((v) => Number.isFinite(v) && v > 0) : [];
  return values.length > 1 ? values : null;
}

export async function loadOne(id: string): Promise<OneData> {
  if (demoMode()) {
    const workout = demoDrawn().find((w) => w.id === id) ?? null;
    return { ...NOTHING, workout, heart: workout ? demoHeart(workout) : null };
  }
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return { ...NOTHING, state: "no-database" };
  }
  try {
    const [workout, voice, plan, heart] = await Promise.all([loadWorkout(sql, id), loadVoice(sql), loadSyncPlan(sql), loadHeart(sql, id)]);
    return { workout, voice, plan, heart, state: "ok" };
  } catch (error) {
    console.error("[loadOne] the database did not answer:", (error as Error)?.message ?? error);
    return { ...NOTHING, state: "down" };
  }
}

/** Everything the page says about the workout, apart from its buttons and its list of sets. */
export interface OneView {
  title: string;
  under: string;
  sets: DrawnSet[];
  state: DrawnState;
  /** The heaviest set in words, for the top of the highest mountain. */
  value: string | null;
  /** Snow falls from a workout that waits, and lightning from one that did not arrive. */
  cloud: { kind: "snow" | "thunder"; lines: [string, string] } | null;
  problem: { sentence: string; wrote: string | null } | null;
  facts: Array<{ name: string; value: string }>;
  exercises: Array<{ title: string; sets: Array<{ text: string; warmup: boolean }> }>;
}

function titleOf(w: DrawnWorkout, day: string): { title: string; under: string } {
  const name = nameOf(w);
  if (w.state === "failed") return { title: `${name} did not reach Garmin`, under: `${day}. The workout is safe in Hevy, and nothing is lost.` };
  if (w.state === "waits") {
    return { title: `${name} waits`, under: `${day}. ${w.kind === "pending" ? "It is on its way to Garmin." : "It is in Hevy and not on Garmin yet. The snow falls when it arrives."}` };
  }
  if (w.state === "left") return { title: name, under: `${day}. You left it out, so it does not go to Garmin.` };
  return { title: name, under: w.status === "manual" ? `${day}. You added it to Garmin yourself.` : `${day}, on Garmin.` };
}

export function oneView(workout: DrawnWorkout, { voice, plan }: Pick<OneData, "voice" | "plan">): OneView {
  const { unit, timeZone } = voice;
  const totals = totalsOf(workout);
  const best = bestText(totals.best, unit);
  const problem = workout.state === "failed" ? problemOf(workout.status, workout.problem) : null;
  const next = plan && workout.state === "waits" && workout.kind === "none" ? nextSync({ ...plan, timeZone }) : null;
  const snow: [string, string] =
    workout.kind === "pending"
      ? ["On its way", "to Garmin"]
      : next?.at
        ? ["Next sync", `at ${next.at}`]
        : plan?.enabled || plan?.serverSchedule
          ? ["It goes with", "the next sync"]
          : ["Press", "Send it now"];
  return {
    ...titleOf(workout, dayText(workout.when, timeZone)),
    sets: setsOf(workout),
    state: workout.state,
    value: best?.value ?? null,
    cloud: problem ? { kind: "thunder", lines: problem.lines } : workout.state === "waits" ? { kind: "snow", lines: snow } : null,
    problem: problem && { sentence: problem.sentence, wrote: workout.problem },
    facts: [
      best && { name: best.name, value: best.value },
      totals.sets > 0 && { name: "Sets", value: String(totals.sets) },
      totals.lifted && { name: "Lifted", value: liftedText(totals.lifted, unit) },
      workout.calories && { name: "Calories", value: workout.calories.toLocaleString("en-US") },
      workout.heart && { name: "Average heart rate", value: String(workout.heart) },
    ].filter((f): f is { name: string; value: string } => Boolean(f)),
    exercises: workout.exercises.map((e) => ({ title: e.title, sets: e.sets.map((x) => ({ text: setText(x, unit), warmup: x.warmup })) })),
  };
}
