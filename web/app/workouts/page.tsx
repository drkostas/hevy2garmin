import { connection } from "next/server";
import { CandidatesList } from "@/components/candidates-list";
import { DatabaseDownPage } from "@/components/database-down";
import { split, Towers, TowersWords } from "@/components/look/pictures";
import { Facts, NoDatabase, Nothing, Part, Scene } from "@/components/look/scene";
import { WorkoutTable, type WorkoutLine } from "@/components/workout-table";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoCounts, demoDrawn, demoPlanned } from "@/lib/demo-data";
import { countWaiting, dayIn, loadPlanned, loadWorkouts, totalsOf, type DrawnWorkout, type PlannedWorkout } from "@/lib/drawn-workouts";
import { columnOf, columnsOf, type Voice } from "@/lib/look/columns";
import { plateOf } from "@/lib/look/mountains";
import { loadVoice } from "@/lib/look/page-data";
import { bestText, liftedText, nameOf } from "@/lib/look/words";
import { ifNoTable } from "@/lib/missing-table";
import { weightFromKg, weightToKg } from "@/lib/weight-units";
import { loadSetsState } from "@/lib/workout-sets";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

const LISTED = 100;

export interface Counts {
  onGarmin: number;
  week: number;
  marked: number;
  skipped: number;
  pending: number;
  routines: number;
}

interface WorkoutsData {
  dbDown?: boolean;
  dbConfigured: boolean;
  /** Newest first. */
  workouts: DrawnWorkout[];
  planned: PlannedWorkout[];
  counts: Counts;
  voice: Voice;
  /** The sets are not kept, so the waiting ones can only be asked from Hevy. */
  askHevy: boolean;
}

const EMPTY: WorkoutsData = {
  dbConfigured: false,
  workouts: [],
  planned: [],
  counts: { onGarmin: 0, week: 0, marked: 0, skipped: 0, pending: 0, routines: 0 },
  voice: { unit: "kg", timeZone: undefined },
  askHevy: false,
};

async function loadCounts(sql: ReturnType<typeof getDb>): Promise<Counts> {
  const [rows, pending, waiting, routines] = await Promise.all([
    sql`
      SELECT
        count(*) FILTER (WHERE COALESCE(status, 'success') = 'success')::int AS total,
        count(*) FILTER (
          WHERE COALESCE(status, 'success') = 'success'
            AND synced_at >= (now() - interval '7 days')
        )::int AS week,
        count(*) FILTER (WHERE status = 'manual')::int AS marked,
        count(*) FILTER (WHERE status = 'skipped')::int AS skipped
      FROM synced_workouts
    `.catch(ifNoTable([] as Array<{ total: number; week: number; marked: number; skipped: number }>)),
    sql`SELECT count(*)::int AS n FROM pending_uploads`.catch(ifNoTable([] as Array<{ n: number }>)),
    countWaiting(sql),
    sql`SELECT count(*)::int AS n FROM synced_routines`.catch(ifNoTable([] as Array<{ n: number }>)),
  ]);
  return {
    onGarmin: rows[0]?.total ?? 0,
    week: rows[0]?.week ?? 0,
    marked: rows[0]?.marked ?? 0,
    skipped: rows[0]?.skipped ?? 0,
    pending: (pending[0]?.n ?? 0) + waiting,
    routines: routines[0]?.n ?? 0,
  };
}

async function loadAll(): Promise<WorkoutsData> {
  if (demoMode()) return { ...EMPTY, dbConfigured: true, workouts: demoDrawn(), planned: demoPlanned().slice(0, 3), counts: demoCounts() };
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }
  try {
    const [workouts, counts, voice, state] = await Promise.all([loadWorkouts(sql, LISTED), loadCounts(sql), loadVoice(sql), loadSetsState(sql)]);
    return { dbConfigured: true, workouts, planned: await loadPlanned(sql, dayIn(new Date(), voice.timeZone), 3), counts, voice, askHevy: !state.enabled };
  } catch (error) {
    console.error("[loadAll] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

function lineOf(w: DrawnWorkout, voice: Voice): WorkoutLine {
  const { day, word, href } = columnOf(w, voice);
  const totals = totalsOf(w);
  return {
    id: w.id,
    href: href ?? "/workouts",
    name: nameOf(w),
    day,
    state: w.state,
    word,
    best: bestText(totals.best, voice.unit)?.value ?? null,
    lifted: totals.lifted ? liftedText(totals.lifted, voice.unit) : null,
    calories: w.calories ? w.calories.toLocaleString("en-US") : null,
    heart: w.heart,
    ours: w.kind === "terminal" && w.status === "success" && w.garminId !== null,
  };
}

export default async function WorkoutsPage() {
  if (!demoMode()) await connection();
  const data = await loadAll();
  if (data.dbDown) return <DatabaseDownPage title="Workouts" />;

  const { voice, counts } = data;
  const columns = columnsOf(data.workouts.slice(0, 7), data.planned, voice);
  // A plate is a round number in the unit of the user, and the towers count in kilograms.
  const plate = plateOf(split(columns, 8).shown.map((c) => weightFromKg(c.lifted ?? 0, voice.unit)));
  const known = columns.some((c) => c.lifted !== null);
  return (
    <Scene
      title="What you lifted"
      under={known ? `One plate is ${plate.toLocaleString("en-US")} ${voice.unit}${columns.some((c) => c.state === "next") ? ", and an empty tower is a workout that is still ahead" : ""}.` : "Each workout becomes a tower of plates here."}
      picture={columns.length > 0 && <Towers columns={columns} plate={weightToKg(plate, voice.unit)} label="The last workouts as towers of plates" />}
    >
      {!data.dbConfigured && <NoDatabase />}
      {columns.length > 0 && <TowersWords columns={columns} />}
      <div className="edge pt-12">
        <Facts
          facts={[
            { name: "On Garmin", value: counts.onGarmin },
            { name: "In the last 7 days", value: counts.week },
            { name: "Waiting", value: counts.pending },
            { name: "Added by you", value: counts.marked },
            { name: "Left out", value: counts.skipped },
            { name: "Routines on Garmin", value: counts.routines },
          ]}
        />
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
