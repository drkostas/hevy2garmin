import { connection } from "next/server";
import { CandidatesList } from "@/components/candidates-list";
import { DatabaseDownPage } from "@/components/database-down";
import { Towers, TowersWords } from "@/components/look/pictures";
import { Facts, NoDatabase, Nothing, Part, Scene } from "@/components/look/scene";
import { WorkoutTable } from "@/components/workout-table";
import { demoMode } from "@/lib/demo";
import { countFacts, lineOf, LISTED, loadAllWorkouts, towersOf } from "@/lib/look/workouts-page";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

export default async function WorkoutsPage() {
  if (!demoMode()) await connection();
  const data = await loadAllWorkouts();
  if (data.dbDown) return <DatabaseDownPage title="Workouts" />;

  const { voice } = data;
  const { columns, plate, under } = towersOf(data);
  return (
    <Scene
      title="What you lifted"
      under={under}
      picture={columns.length > 0 && <Towers columns={columns} plate={plate} label="The last workouts as towers of plates" />}
    >
      {!data.dbConfigured && <NoDatabase />}
      {columns.length > 0 && <TowersWords columns={columns} />}
      <div className="edge pt-12">
        <Facts facts={countFacts(data.counts)} />
      </div>
      {data.askHevy && <CandidatesList />}
      <Part title="All workouts" under={data.workouts.length >= LISTED ? `The ${LISTED} newest ones. Touch one to see its sets.` : "Touch one to see its sets."}>
        {data.workouts.length === 0 ? (
          <Nothing>No workouts yet. Finish one in Hevy, and it stands here after the next sync.</Nothing>
        ) : (
          <WorkoutTable lines={data.workouts.map((w) => lineOf(w, voice))} />
        )}
      </Part>
      <div className="pb-16" />
    </Scene>
  );
}
