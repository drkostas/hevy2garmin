/**
 * Send a synced workout again into the Garmin activity it synced to (#701, #827).
 *
 * The contract is the reverse of a normal sync's. The activity is the one the
 * host stored, so nothing is matched by time, uploaded or deleted. If the
 * activity is gone, the resend stops and says so: an upload in its place would
 * create the duplicate the engine exists to prevent.
 *
 * The activity is read by id only to learn that it exists and on which day.
 * Whether it is a watch recording, and its start and duration, come from its
 * own entry in Garmin's activity list, the shape a merge has always read. The
 * entry is picked by id alone, never by what else sits at that time.
 *
 * `syncOneWorkout` reaches this through its `targetActivityId` option and then
 * records the sync in its store. A host with its own record of what synced
 * calls it directly and records the result its own way.
 */
import { generateFit, type FitProfile, type FitResult, type HevyWorkout as FitWorkout } from "../fit";
import type { HrPoint } from "../hr";
import { toUtcDate } from "../match";
import type { CandidateActivity } from "../merge-match";
import { generateDescription } from "./description";
import type { GarminGateway } from "./gateway";
import {
  garminMeasured,
  isWatchRecorded,
  pushSetsIntoActivity,
  type GarminMeasured,
  type MergeDeps,
  type MergeOptions,
} from "./merge";
import type { DedupWorkout, FitStats } from "./types";

function fitStatsOf(r: FitResult): FitStats {
  return {
    exercises: r.exercises,
    totalSets: r.total_sets,
    calories: r.calories,
    avgHr: r.avg_hr,
    durationS: r.duration_s,
  };
}

function isoDay(d: Date, days: number): string {
  return new Date(d.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** What `nameActivity` wrote, for the host's record. */
export interface NamedActivity {
  /** The FIT encoder's numbers, with the calories and average the description carries. */
  stats: FitStats;
  /** The calories written, or null when there was no number worth writing. */
  calories: number | null;
  avgHr: number | null;
  maxHr: number | null;
}

/**
 * Name an activity after the workout and write its description.
 *
 * On a watch recording (`measured` set), Garmin's own calories and heart rate
 * are what the description carries. Where Garmin has no value the estimate
 * stands, except the calories when there was no heart rate at all: that
 * estimate is only the 90 bpm guess, so no number is written rather than a
 * wrong one.
 */
export async function nameActivity(
  gateway: Pick<GarminGateway, "rename" | "describe">,
  workout: DedupWorkout,
  activityId: number,
  options: {
    hrSamples?: HrPoint[] | null;
    measured?: GarminMeasured | null;
    profile?: Partial<FitProfile>;
    description?: boolean;
  } = {},
): Promise<NamedActivity> {
  const hrSamples = options.hrSamples ?? null;
  const estimate = fitStatsOf(generateFit(workout as unknown as FitWorkout, hrSamples, { profile: options.profile }));
  let calories: number | null = estimate.calories;
  let avgHr = estimate.avgHr;
  let maxHr: number | null = null;
  if (options.measured) {
    const hasHr = Boolean(hrSamples && hrSamples.length);
    calories = options.measured.calories ?? (hasHr ? estimate.calories : null);
    avgHr = options.measured.avgHr ?? estimate.avgHr;
    maxHr = options.measured.maxHr;
  }
  // `FitStats.calories` is never null, so with no number to write it keeps the
  // estimate the FIT encoder made.
  const stats: FitStats = { ...estimate, calories: calories ?? estimate.calories, avgHr };
  await gateway.rename(activityId, (workout.title as string | null) ?? "Workout");
  if (options.description ?? true) {
    await gateway.describe(activityId, generateDescription(workout, calories, avgHr, maxHr));
  }
  return { stats, calories, avgHr, maxHr };
}

export interface ResendOptions {
  /** The merge options, for the exercise mappings and the set timing. Its strategy is ignored. */
  mergeOptions?: MergeOptions;
  /**
   * Leave a watch recording's own sets alone and only rename and describe it,
   * as the `describe` watch strategy does. Our own upload is always rewritten,
   * since it holds only the sets of the version it was made from.
   */
  keepWatchSets?: boolean;
  /** Write the description. On by default. */
  description?: boolean;
  profile?: Partial<FitProfile>;
  /** Read only: report what would happen, with no write to Garmin. */
  dryRun?: boolean;
  /**
   * The heart rate for the calories and average, or how to get it. Asked for
   * only after the sets are in, since nothing after a failed push uses it.
   */
  hrSamples?: HrPoint[] | null | (() => Promise<HrPoint[] | null>);
}

export type ResendOutcome =
  | {
      status: "resent";
      activityId: number;
      /** `merge` for a watch recording, `upload` for one of our own uploads. */
      syncMethod: "merge" | "upload";
      setsPushed: number;
      /** Garmin's values on a watch recording, null on our own upload. */
      measured: GarminMeasured | null;
      named: NamedActivity;
    }
  | { status: "dry_run"; activityId: number; syncMethod: "merge" | "upload"; fitStats: FitStats }
  /** The activity is no longer on Garmin. Nothing was written. */
  | { status: "missing"; activityId: number }
  | { status: "error"; activityId: number; error: string };

/**
 * Push the workout's current version into the activity it synced to, then
 * rename it and write the description.
 *
 * Reads the activity by id, finds it in Garmin's list by id, and pushes the
 * sets with a backup before the PUT and a read-back after it on our own
 * upload. A name drop on our own upload is undone and reported as an error,
 * never answered with a fresh upload.
 */
export async function resendIntoActivity(
  gateway: GarminGateway,
  workout: DedupWorkout,
  activityId: number,
  options: ResendOptions = {},
  deps: MergeDeps = {},
): Promise<ResendOutcome> {
  const failed = (error: string): ResendOutcome => ({ status: "error", activityId, error });
  if (!gateway.activity) return failed("this Garmin gateway cannot read an activity by id");

  // Whether the activity still exists, and on which day. Reads, so a dry run
  // makes them too and can report a missing or unidentifiable activity.
  const stored = await gateway.activity(activityId);
  if (!stored) return { status: "missing", activityId };

  const day =
    toUtcDate(stored.startTimeGMT || stored.startTimeLocal || "") ?? toUtcDate((workout.start_time as string) ?? "");
  if (!day) return failed(`could not tell which day Garmin activity ${activityId} is on`);
  let listing: CandidateActivity[];
  try {
    listing = await gateway.activitiesByDate(isoDay(day, -1), isoDay(day, 1));
  } catch (e) {
    return failed(`could not list Garmin activities: ${(e as Error).message}`);
  }
  const activity = (listing ?? []).find((a) => String(a.activityId) === String(activityId));
  if (!activity) {
    return failed(
      `Garmin activity ${activityId} exists but is not in Garmin's activity list around ${isoDay(day, 0)}, so it could not be identified`,
    );
  }
  const isWatch = isWatchRecorded(activity);
  const syncMethod = isWatch ? "merge" : "upload";

  if (options.dryRun) {
    return {
      status: "dry_run",
      activityId,
      syncMethod,
      fitStats: fitStatsOf(generateFit(workout as unknown as FitWorkout, null, { profile: options.profile })),
    };
  }

  let setsPushed = 0;
  if (!(options.keepWatchSets && isWatch)) {
    // Pushed as a `merge`, which here means only "keep this activity". The
    // read-back then follows the activity rather than the setting: a watch
    // recording is not read back, as in a normal merge, and our own upload is,
    // so a silent name drop on it is caught and undone.
    const outcome = await pushSetsIntoActivity(
      gateway,
      workout,
      activity,
      { ...options.mergeOptions, strategy: "merge" },
      deps,
    );
    if (!outcome.merged) {
      // A normal sync answers a name drop with a fresh upload. A resend never
      // uploads, so it stops here with the previous sets restored.
      return failed(
        outcome.forceFreshUpload
          ? "Garmin dropped the exercise names, so the activity's previous sets were put back"
          : outcome.reason ?? "the sets could not be pushed",
      );
    }
    setsPushed = outcome.setsPushed ?? 0;
  }

  const hr = options.hrSamples;
  const hrSamples = typeof hr === "function" ? await hr() : hr ?? null;
  const measured = garminMeasured(activity);
  const named = await nameActivity(gateway, workout, activityId, {
    hrSamples,
    measured,
    profile: options.profile,
    description: options.description,
  });
  return { status: "resent", activityId, syncMethod, setsPushed, measured, named };
}
