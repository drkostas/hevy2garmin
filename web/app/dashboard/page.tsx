import { HEVY_TO_GARMIN } from "hevy2garmin";
import { connection } from "next/server";
import { DatabaseDownPage } from "@/components/database-down";
import { Chain, ChainWords } from "@/components/look/pictures";
import { NoDatabase, Scene } from "@/components/look/scene";
import { Way } from "@/components/look/way";
import { ReadSets } from "@/components/read-sets";
import { SyncNow } from "@/components/sync-now";
import { UpdateBanner } from "@/components/update-banner";
import { VersionFooterView } from "@/components/version-footer";
import { loadGarminConnection, loadHevyConnection } from "@/lib/connections";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoDrawn, demoPlanned } from "@/lib/demo-data";
import { countWaiting, dayIn, loadPlanned, loadWorkouts, type DrawnWorkout, type PlannedWorkout } from "@/lib/drawn-workouts";
import { columnsOf, type Voice } from "@/lib/look/columns";
import { loadSyncPlan, loadVoice, type SyncPlan } from "@/lib/look/page-data";
import { startWords } from "@/lib/look/start-words";
import { getVersionInfo } from "@/lib/version";
import { loadKeptSets, loadSetsState } from "@/lib/workout-sets";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

/** The most that a picture holds. */
const DRAWN = 7;
/** After this long the page asks Hevy again what is new. */
const FRESH_MS = 10 * 60_000;

interface StartData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  hevyConnected: boolean;
  garminConnected: boolean;
  /** Newest first. */
  workouts: DrawnWorkout[];
  planned: PlannedWorkout[];
  /** How many wait in Hevy, also the ones that are not drawn. */
  waiting: number;
  voice: Voice;
  plan: SyncPlan;
  /** The kept sets are older than they may be, so the page asks for the new ones. */
  stale: boolean;
  kept: number;
}

const NO_PLAN: SyncPlan = { serverSchedule: null, enabled: false, intervalMinutes: 120, lastRun: null };
const EMPTY: StartData = {
  dbConfigured: false,
  hevyConnected: false,
  garminConnected: false,
  workouts: [],
  planned: [],
  waiting: 0,
  voice: { unit: "kg", timeZone: undefined },
  plan: NO_PLAN,
  stale: false,
  kept: 0,
};

async function loadStart(): Promise<StartData> {
  if (demoMode()) {
    return { ...EMPTY, dbConfigured: true, hevyConnected: true, garminConnected: true, workouts: demoDrawn().slice(0, DRAWN), planned: demoPlanned().slice(0, 3) };
  }
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }

  try {
    const [hevy, garmin, workouts, waiting, voice, plan, state, kept] = await Promise.all([
      loadHevyConnection(sql),
      loadGarminConnection(sql),
      loadWorkouts(sql, DRAWN),
      countWaiting(sql),
      loadVoice(sql),
      loadSyncPlan(sql),
      loadSetsState(sql),
      loadKeptSets(sql),
    ]);
    return {
      dbConfigured: true,
      // See lib/connections.ts for which row means what. A workout that is on Garmin already keeps a
      // user who synced under an older build connected even if their credential row is odd.
      hevyConnected: hevy.connected || workouts.some((w) => w.kind === "terminal"),
      garminConnected: garmin.connected || workouts.some((w) => w.garminId !== null),
      workouts,
      planned: await loadPlanned(sql, dayIn(new Date(), voice.timeZone), 3),
      waiting: waiting + workouts.filter((w) => w.kind === "pending" && w.state === "waits").length,
      voice,
      plan,
      stale: hevy.connected && state.enabled && (state.readAt === null || Date.now() - state.readAt.getTime() > FRESH_MS),
      kept: kept.count,
    };
  } catch (error) {
    console.error("[loadStart] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

export default async function StartPage() {
  if (!demoMode()) await connection();
  const data = await loadStart();
  if (data.dbDown) return <DatabaseDownPage title="Your workouts" />;

  const columns = columnsOf(data.workouts, data.planned, data.voice);
  const newest = data.workouts[0]?.id ?? null;
  const { title, under } = startWords(data);
  return (
    <Scene
      title={title}
      under={under}
      action={<SyncNow ready={data.hevyConnected && data.garminConnected} waiting={data.waiting || null} onServer={data.plan.serverSchedule !== null} />}
      picture={<Chain columns={columns} label={
            columns.length
              ? `${data.workouts.length} workouts as mountains. The height of a mountain is the heaviest set of an exercise.`
              : "The outline of three mountains, where the first workout will stand."
          } />}
    >
      {!data.dbConfigured && <NoDatabase />}
      <ReadSets stale={data.stale} count={data.kept} />
      <ChainWords columns={columns} newest={newest} />
      <Way names={Object.keys(HEVY_TO_GARMIN).length} />
      <UpdateBanner />
      <VersionFooterView version={getVersionInfo()} />
    </Scene>
  );
}
