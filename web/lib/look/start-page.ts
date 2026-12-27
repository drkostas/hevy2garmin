/** What the start page and the phone app's first screen show. */
import { loadGarminConnection, loadHevyConnection } from "../connections";
import { getDb } from "../db";
import { demoMode } from "../demo";
import { demoDrawn, demoPlanned } from "../demo-data";
import { countWaiting, dayIn, loadPlanned, loadWorkouts, type DrawnWorkout, type PlannedWorkout } from "../drawn-workouts";
import { loadKeptSets, loadSetsState } from "../workout-sets";
import type { Voice } from "./columns";
import { loadSyncPlan, loadVoice, type SyncPlan } from "./page-data";

/** The most that a picture holds. */
const DRAWN = 7;
/** After this long the page asks Hevy again what is new. */
const FRESH_MS = 10 * 60_000;

export interface StartData {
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

export async function loadStart(): Promise<StartData> {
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
