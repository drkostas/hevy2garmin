import { connection } from "next/server";
import { notFound } from "next/navigation";
import { DatabaseDownPage } from "@/components/database-down";
import { IntentLink } from "@/components/intent-link";
import { HeartLine } from "@/components/look/heart-line";
import { OneWorkout, Value } from "@/components/look/pictures";
import { Facts, NoDatabase, Part, Scene } from "@/components/look/scene";
import { WorkoutFirst, WorkoutMore } from "@/components/workout-actions";
import { demoMode } from "@/lib/demo";
import { formatWhen } from "@/lib/display-time";
import { loadOne, oneView } from "@/lib/look/workout-page";
import { resyncedLabel } from "@/lib/resynced";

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

  const { timeZone } = voice;
  const { title, under, sets, value, cloud, problem, facts, exercises } = oneView(workout, { voice, plan });
  const item = { id: workout.id, kind: workout.kind, status: workout.status, garminId: workout.garminId };
  const resynced = resyncedLabel(workout.resyncedAt, (v) => formatWhen(v, timeZone));

  return (
    <Scene
      title={title}
      under={under}
      action={workout.kind === "terminal" ? undefined : <WorkoutFirst item={item} />}
      picture={
        <OneWorkout
          sets={sets}
          state={workout.state}
          value={value}
          label={sets.length ? `${sets.length} sets as mountains, from the first to the last. The highest is ${value}.` : "A plain hill, because the sets of this workout are not known here."}
          cloud={cloud ?? undefined}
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
            {problem.wrote && <p className="mt-2 break-words text-soft">The sync wrote: {problem.wrote}</p>}
          </div>
        )}
        {facts.length > 0 && <Facts facts={facts.map((f) => ({ name: f.name, value: <Value text={f.value} /> }))} />}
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
            {exercises.map((e, i) => (
              <li key={i} className="grid gap-x-8 gap-y-1 py-3.5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <span className="font-[650]">{e.title}</span>
                <span className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
                  {e.sets.map((s, j) => (
                    <span key={j} className={`whitespace-nowrap ${s.warmup ? "text-soft" : ""}`}>
                      {s.text}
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
              {demoMode() ? (
                <span className="tabular-nums">Garmin {workout.garminId}</span>
              ) : (
                <a className="link tabular-nums" href={`https://connect.garmin.com/modern/activity/${workout.garminId}`} target="_blank" rel="noreferrer">
                  Garmin {workout.garminId}
                </a>
              )}
            </li>
          )}
          <li className="flex flex-wrap justify-between gap-x-8 py-3.5">
            <span>In Hevy</span>
            {/* A workout of the demo is invented, so Hevy does not have it, and its number on Garmin can belong to a stranger. */}
            {demoMode() ? (
              <span>An invented workout</span>
            ) : (
              <a className="link" href={`https://hevy.com/workout/${workout.id}`} target="_blank" rel="noreferrer">
                Open it in Hevy
              </a>
            )}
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
