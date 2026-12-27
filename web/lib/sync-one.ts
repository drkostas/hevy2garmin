/**
 * Route-facing sync entry points. The engine itself — dedup layers, dry-run
 * default, merge, HR fusion, claim → upload → finalize — lives in the
 * `hevy2garmin` package and is shared with soma. This module only binds it to
 * this app's IO:
 *
 *   store        → Postgres, via ./pending-store (postgresSyncStore)
 *   gateway      → the app's healed Garmin client (getGarminClient), lazily
 *   fetchWorkouts→ the app's Hevy key resolution (fetchAllWorkouts)
 *   hr           → ./hr-store (the hr_cache table and the durable backup)
 *   settings     → ./sync-settings (what the user saved on the Settings page)
 *   photos       → ./workout-photos, after the engine call (#237)
 *
 * The settings are the point of this module now. The engine can merge and fuse
 * heart rate, and it only does either when told to, so without this the Settings
 * page would go on saving values that changed nothing (#565).
 *
 * Signatures keep the `(sql, options)` shape every route already calls.
 * dryRun still defaults to TRUE inside the engine; nothing here overrides it.
 */
import {
  garminGateway,
  intervalsCleanupHook,
  listCandidates as engineListCandidates,
  syncOneWorkout as engineSyncOneWorkout,
  type GarminGateway,
  type SyncDeps,
  type SyncOneOptions as EngineSyncOneOptions,
} from "hevy2garmin";
import type { GarminClient } from "garmin-auth";
import { getGarminClient } from "./garmin-upload";
import { fetchAllWorkouts, type HevyWorkout } from "./hevy-sync";
import { hrDepsFor } from "./hr-store";
import { postgresSyncStore } from "./sync-store";
import { loadSyncSettings, loadSyncStartDate } from "./sync-settings";
import { endedAfter, parseStartDate, withinSyncWindow } from "./sync-window";
import type { Sql } from "./pending-store";
import { withGarminLocalDates } from "./garmin-local-dates";
import { photoActivityId, syncWorkoutPhotos } from "./workout-photos";
import { loadWeightUnit } from "./weight-unit-settings";
import { descriptionInWeightUnit } from "./workout-description";

export type {
  CandidateWorkout,
  DedupDecision,
  FitStats,
  SyncOneResult,
} from "hevy2garmin";
export { generateDescription } from "hevy2garmin";

export interface SyncOneOptions extends EngineSyncOneOptions {
  /** Look only at workouts that ended after this moment. The automatic sync sets it (lib/scheduled-sync.ts). */
  endedAfter?: Date;
  /** Test seam: replace the Hevy fetch. Default: fetchAllWorkouts(). */
  fetchWorkouts?: () => Promise<HevyWorkout[]>;
  /** Test seam: replace the Garmin client. Default: getGarminClient(). */
  garminClientFactory?: () => Promise<GarminClient>;
}

/** Bind the engine to this app's store, Garmin client, Hevy fetch and HR storage. */
export function buildSyncDeps(sql: Sql, options: SyncOneOptions = {}): SyncDeps {
  return bindSync(sql, options).deps;
}

/**
 * The engine's deps, and what the photo step needs from the same run: the
 * workouts as fetched, by id, and the Garmin client the gateway was built on.
 */
function bindSync(sql: Sql, options: SyncOneOptions) {
  const clientFactory = options.garminClientFactory ?? (() => getGarminClient());
  let client: Promise<GarminClient> | null = null;
  const garminClient = () => (client ??= clientFactory());
  let gateway: Promise<GarminGateway> | null = null;
  // The start date is passed down so the Hevy fetch can stop paging at it
  // instead of walking the whole history on every call. The test seam ignores it.
  const fetchWorkouts: (stopBefore: Date | null) => Promise<HevyWorkout[]> =
    options.fetchWorkouts ?? ((stopBefore) => fetchAllWorkouts(undefined, { stopBefore }));

  // The engine asks for a backup by workout id, and rebasing one needs the
  // workout's start and end. The fetch is the only place both are in hand, so
  // the list is kept as it goes past.
  const seen = new Map<string, HevyWorkout>();
  const store = postgresSyncStore(sql);
  let describingId = options.targetHevyId;
  let pendingWorkout: Record<string, unknown> | undefined;

  const deps: SyncDeps = {
    store: {
      ...store,
      // The engine rechecks the chosen ID before every live sync/resync.
      // Bind the note to that exact workout, not another session with the
      // same title or a weight that happens to round to the same kg value.
      isSynced: (id) => { describingId = id; pendingWorkout = undefined; return store.isSynced(id); },
      getPending: async (id) => {
        const pending = await store.getPending(id);
        describingId = id;
        const source = pending?.payload?.workout;
        pendingWorkout = source && typeof source === "object" && !Array.isArray(source) ? source as Record<string, unknown> : undefined;
        return pending;
      },
    },
    // Built once, lazily: the dry-run/no-candidate paths never log in to Garmin.
    gateway: () => (gateway ??= garminClient().then(garminGateway).then(withGarminLocalDates).then((g) => ({
      ...g,
      describe: async (id, description) => {
        const unit = await loadWeightUnit(sql);
        if (unit === "kg") return g.describe(id, description);
        // Recovery uses the durable payload that generated its description.
        const workout = (describingId ? seen.get(describingId) : undefined) ?? pendingWorkout;
        if (!workout) throw new Error("The source workout is unavailable for formatting its weight units.");
        return g.describe(id, descriptionInWeightUnit(description, workout, unit));
      },
    }))),
    fetchWorkouts: async () => {
      // Applied HERE, before the engine sees the list, so listCandidates and
      // syncOneWorkout both honour it without being told and without the engine
      // needing a release (#647).
      //
      // Not for a resync. The date chooses which workouts are sync candidates,
      // and a resync's workout is already synced, possibly before the date was
      // set. Hiding it would leave the engine nothing to resync from, so a
      // resync also fetches the full history.
      const startDate =
        options.targetActivityId != null
          ? null
          : parseStartDate(await loadSyncStartDate(sql).catch(() => null));
      // No workout lasts a day, so paging back one more day finds every one that ended after the moment.
      const dayBefore = options.endedAfter ? new Date(options.endedAfter.getTime() - 86_400_000) : null;
      const all = await fetchWorkouts(dayBefore && (!startDate || dayBefore > startDate) ? dayBefore : startDate);
      const workouts = endedAfter(withinSyncWindow(all, startDate), options.endedAfter);
      // The HR backup is looked up by id against everything fetched, not just
      // the window. With a start date the fetch stops near it, so older
      // workouts are absent here; they are not candidates, and a resync (the
      // path that reaches back past the date) fetches without the date.
      for (const w of all) {
        const id = String((w as { id?: unknown }).id ?? "");
        if (id) seen.set(id, w);
      }
      return workouts;
    },
    hr: hrDepsFor(sql, () => seen),
    // A replace deletes the watch's own copy from Garmin, and that copy has
    // usually already reached intervals.icu, where our named upload then
    // arrives as a second one. The hook removes the stale copy. It is null
    // unless both credentials are set, and undefined rather than a no-op
    // function makes the engine skip the step outright for everyone else.
    onWatchActivityDeleted:
      intervalsCleanupHook({
        apiKey: process.env.INTERVALS_API_KEY,
        athleteId: process.env.INTERVALS_ATHLETE_ID,
      }) ?? undefined,
  };
  return { deps, seen, garminClient };
}

/** READ-only: the unsynced Hevy workouts. */
export function listCandidates(sql: Sql, options: SyncOneOptions = {}) {
  return engineListCandidates(buildSyncDeps(sql, options));
}

/**
 * Sync the next unsynced workout (or `options.targetHevyId`). dryRun defaults
 * to true in the engine; pass `{ dryRun: false }` for a real upload.
 *
 * The user's merge and HR settings are read here unless the caller passes its
 * own, so every route gets them without having to remember to.
 */
export async function syncOneWorkout(sql: Sql, options: SyncOneOptions = {}) {
  const { fetchWorkouts: _f, garminClientFactory: _g, endedAfter: _e, ...engineOptions } = options;
  const saved = await loadSyncSettings(sql);
  const { deps, seen, garminClient } = bindSync(sql, options);
  const result = await engineSyncOneWorkout(deps, {
    merge: saved.merge,
    hrFusion: saved.hrFusion,
    descriptionEnabled: saved.descriptionEnabled,
    profile: saved.profile,
    ...engineOptions, // an explicit option still wins, which is what tests rely on
  });

  // The workout's photos, onto the activity it now lives on. After the engine,
  // so its Garmin calls and the photo uploads never interleave, and never able
  // to fail the sync: the step itself does not throw, and this is the backstop.
  const activityId = photoActivityId(result);
  const hevyId = result.workout?.hevy_id;
  const workout = hevyId ? seen.get(hevyId) : undefined;
  if (saved.photos && activityId != null && hevyId && workout) {
    await syncWorkoutPhotos({ sql, hevyId, activityId, workout, client: garminClient }).catch((err) =>
      console.warn(`[photos] workout ${hevyId}: photos skipped: ${err instanceof Error ? err.message : String(err)}`),
    );
  }
  return result;
}
