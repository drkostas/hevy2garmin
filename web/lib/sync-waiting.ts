/**
 * One unattended run over the waiting workouts, shared by everything that syncs without a person
 * watching: the timer and /api/cron/sync. It works through them one at a time with the engine, holds
 * back a workout that just finished until the watch had time to send its own activity and its heart
 * rate, goes on with the ones behind it, and leaves one row in the sync log.
 */
import { acquireSyncLock, recordSyncRun } from "hevy2garmin";
import type { Sql } from "./pending-store";
import { postgresLockBackend } from "./sync-lock-store";
import { syncOneWorkout, type SyncOneOptions, type SyncOneResult } from "./sync-one";
import { repeatsEarlierRun } from "./sync-progress";
import { postgresSyncStore } from "./sync-store";

/** Never more than this many workouts in one run. */
export const CAP = 50;

export interface LoopOptions extends Pick<SyncOneOptions, "endedAfter" | "fetchWorkouts" | "garminClientFactory"> {
  /** Start no further workout after this moment, so a host that stops a request does not stop an upload. */
  until?: Date;
}

export type LoopResult =
  | { did: "busy" }
  | { did: "ran"; ran: number; synced: number; skipped: number; failed: number; outOfTime: boolean }
  | { did: "broke"; ran: number; error: string };

export async function syncWaiting(sql: Sql, trigger: "cron" | "schedule", options: LoopOptions = {}): Promise<LoopResult> {
  // The timer and a person who presses Sync are the overlap this lock is for. Leaving is the right
  // answer for a run nobody waits for, because the next one takes whatever is left (#604).
  const lock = await acquireSyncLock({ backend: postgresLockBackend(sql), key: "sync" });
  if (!lock) return { did: "busy" };

  const { until, ...engine } = options;
  const runs: SyncOneResult[] = [];
  const seen = new Set<string>();
  let outOfTime = false;
  let broke: string | null = null;
  try {
    for (let i = 0; i < CAP; i++) {
      if (until && new Date() >= until) {
        outOfTime = true;
        break;
      }
      const r = await syncOneWorkout(sql, { ...engine, dryRun: false, respectGrace: true, skipHevyIds: seen });
      if (r.status === "none") break;
      // The engine passes over what this run already handled, so a workout that waits for the watch
      // does not hold up the ones behind it. One that comes back anyway moves no further in this run (#723).
      if (repeatsEarlierRun(seen, r)) break;
      runs.push(r);
      // Only a hard error stops the run. One refused or unresolved workout must not cancel the rest.
      if (r.status === "error") break;
    }
  } catch (err) {
    broke = err instanceof Error ? err.message : String(err);
  } finally {
    // A lock that is not released goes stale by itself, and must not turn a finished run into a failure.
    await lock.release().catch((err) => console.error("[sync] the lock was not released:", err));
  }

  // Compared as plain strings. The engine is a separately versioned package and can report statuses
  // these pinned types do not know yet, so counting by name keeps an upgrade from losing workouts.
  const count = (...names: string[]) => runs.filter((r) => names.includes(r.status as string)).length;
  const synced = count("synced");
  // `processing` may have landed, so it did not finish in this run and is no failure. `failed` is one,
  // because Garmin refused the import.
  const skipped = count("deferred", "skipped", "processing");
  const failed = count("error", "failed") + (broke ? 1 : 0);
  await recordSyncRun(postgresSyncStore(sql), { synced, skipped, failed }, trigger);
  if (broke) return { did: "broke", ran: runs.length, error: broke };
  return { did: "ran", ran: runs.length, synced, skipped, failed, outOfTime };
}
