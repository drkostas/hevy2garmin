import { connection } from "next/server";
import { notFound } from "next/navigation";
import { DatabaseDownPage } from "@/components/database-down";
import { IntentLink } from "@/components/intent-link";
import { HeartLine } from "@/components/look/heart-line";
import { OneWorkout, Value } from "@/components/look/pictures";
import { Facts, NoDatabase, Part, Scene } from "@/components/look/scene";
import { WorkoutFirst, WorkoutMore } from "@/components/workout-actions";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoDrawn, demoHeart } from "@/lib/demo-data";
import { formatWhen } from "@/lib/display-time";
import { loadWorkout, setsOf, totalsOf, type DrawnWorkout } from "@/lib/drawn-workouts";
import type { Voice } from "@/lib/look/columns";
import { loadSyncPlan, loadVoice, type SyncPlan } from "@/lib/look/page-data";
import { problemOf } from "@/lib/look/problem";
import { bestText, dayText, liftedText, nameOf, nextSync, setText } from "@/lib/look/words";
import { ifNoTable } from "@/lib/missing-table";
import { resyncedLabel } from "@/lib/resynced";

interface OneData {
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

async function loadOne(id: string): Promise<OneData> {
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

function titleOf(w: DrawnWorkout, day: string): { title: string; under: string } {
  const name = nameOf(w);
  if (w.state === "failed") return { title: `${name} did not reach Garmin`, under: `${day}. The workout is safe in Hevy, and nothing is lost.` };
  if (w.state === "waits") {
    return { title: `${name} waits`, under: `${day}. ${w.kind === "pending" ? "It is on its way to Garmin." : "It is in Hevy and not on Garmin yet. The snow falls when it arrives."}` };
  }
  if (w.state === "left") return { title: name, under: `${day}. You left it out, so it does not go to Garmin.` };
  return { title: name, under: w.status === "manual" ? `${day}. You added it to Garmin yourself.` : `${day}, on Garmin.` };
}

export default async function WorkoutPage({ params }: { params: Promise<{ hevyId: string }> }) {
  const id = decodeURIComponent((await params).hevyId);
  if (!demoMode()) await connection();
  const { workout, voice, plan, heart, state } = await loadOne(id);
  if (state === "down") return <DatabaseDownPage title="Workout" />;
  if (state === "no-database") {
    return (
      <Scene title="Workout">
        <NoDatabase />
      </Scene>
    );
  }
  if (!workout) notFound();

  const { unit, timeZone } = voice;
  const sets = setsOf(workout);
  const totals = totalsOf(workout);
  const best = bestText(totals.best, unit);
  const { title, under } = titleOf(workout, dayText(workout.when, timeZone));
  const problem = workout.state === "failed" ? problemOf(workout.status, workout.problem) : null;
  const next = plan && workout.state === "waits" && workout.kind === "none" ? nextSync({ ...plan, timeZone }) : null;
  const item = { id: workout.id, kind: workout.kind, status: workout.status, garminId: workout.garminId };
  const resynced = resyncedLabel(workout.resyncedAt, (v) => formatWhen(v, timeZone));

  const snowWords: [string, string] =
    workout.kind === "pending"
      ? ["On its way", "to Garmin"]
      : next?.at
        ? ["Next sync", `at ${next.at}`]
        : plan?.enabled || plan?.serverSchedule
          ? ["It goes with", "the next sync"]
          : ["Press", "Send it now"];

  const facts = [
    best ? { name: best.name, value: <Value text={best.value} /> } : null,
    totals.sets ? { name: "Sets", value: totals.sets } : null,
    totals.lifted ? { name: "Lifted", value: <Value text={liftedText(totals.lifted, unit)} /> } : null,
    workout.calories ? { name: "Calories", value: workout.calories.toLocaleString("en-US") } : null,
    workout.heart ? { name: "Average heart rate", value: workout.heart } : null,
  ].filter((f): f is NonNullable<typeof f> => f !== null);

  return (
    <Scene
      title={title}
      under={under}
      action={workout.kind === "terminal" ? undefined : <WorkoutFirst item={item} />}
      picture={
        <OneWorkout
          sets={sets}
          state={workout.state}
          value={best?.value ?? null}
          label={sets.length ? `${sets.length} sets as mountains, from the first to the last. The highest is ${best?.value}.` : "A plain hill, because the sets of this workout are not known here."}
          cloud={problem ? { kind: "thunder", lines: problem.lines } : workout.state === "waits" ? { kind: "snow", lines: snowWords } : undefined}
        />
      }
    >
      {sets.length > 0 && workout.exercises.length <= 10 && (
        <div className="mx-[4.2%] grid pt-5 max-lg:hidden" style={{ gridTemplateColumns: workout.exercises.map((e) => `${e.sets.length}fr`).join(" ") }} aria-hidden="true">
          {workout.exercises.map((e, i) => (
            <span key={i} className="line-clamp-2 px-2 text-center leading-snug">
              {e.title.replace(/\s*\([^)]*\)\s*$/, "")}
            </span>
          ))}
        </div>
      )}
      <div className="edge pt-8 md:pt-12">
        {problem && (
          <div className="mb-10 max-w-[66ch]">
            <p className="part">{problem.sentence}</p>
            {workout.problem && <p className="mt-2 break-words text-soft">The sync wrote: {workout.problem}</p>}
          </div>
        )}
        {facts.length > 0 && <Facts facts={facts} />}
        {sets.length === 0 && (
          <p className="mt-6 max-w-[66ch] text-soft">
            The exercises and sets of this workout are not kept here, so its mountains cannot be drawn. The settings say what is kept.
          </p>
        )}
      </div>
      <div className="edge pt-10">
        <WorkoutMore item={item} />
      </div>

      {sets.length > 0 && (
        <Part title="Exercises">
          <ul className="rows">
            {workout.exercises.map((e, i) => (
              <li key={i} className="grid gap-x-8 gap-y-1 py-3.5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <span className="font-[650]">{e.title}</span>
                <span className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
                  {e.sets.map((s, j) => (
                    <span key={j} className={`whitespace-nowrap ${s.warmup ? "text-soft" : ""}`}>
                      {setText(s, unit)}
                      {s.warmup && " to warm up"}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {heart && (
        <Part title="Heart rate">
          <HeartLine samples={heart} />
        </Part>
      )}
      <Part title="Where it is">
        <ul className="rows">
          {workout.syncedAt && (
            <li className="flex flex-wrap justify-between gap-x-8 py-3.5">
              <span>{workout.state === "left" ? "Left out on" : workout.status === "manual" ? "Marked as sent on" : "Sent to Garmin on"}</span>
              <span className="tabular-nums">
                {formatWhen(workout.syncedAt, timeZone)}
                {resynced && <span className="block text-right text-soft">{resynced}</span>}
              </span>
            </li>
          )}
          {workout.garminId && (
            <li className="flex flex-wrap justify-between gap-x-8 py-3.5">
              <span>On Garmin</span>
              <a className="link tabular-nums" href={`https://connect.garmin.com/modern/activity/${workout.garminId}`} target="_blank" rel="noreferrer">
                Garmin {workout.garminId}
              </a>
            </li>
          )}
          <li className="flex flex-wrap justify-between gap-x-8 py-3.5">
            <span>In Hevy</span>
            <a className="link" href={`https://hevy.com/workout/${workout.id}`} target="_blank" rel="noreferrer">
              Open it in Hevy
            </a>
          </li>
        </ul>
      </Part>
      <div className="edge py-14">
        <IntentLink href="/workouts" className="link">
          All workouts
        </IntentLink>
      </div>
    </Scene>
  );
}
