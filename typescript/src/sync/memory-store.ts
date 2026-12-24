/**
 * A `SyncStore` that lives as long as the object and is written nowhere: for a script that sends one
 * workout, for a page that keeps nothing about its visitors, and for tests.
 *
 * It forgets, so it cannot stop a second run from sending the same workout again. Between runs only
 * the engine's look at Garmin does that (an activity at the same start time), so call the engine with
 * `dryRun` first and send only when `wouldUpload` is true.
 */
import type { SyncStore } from "./store";
import type { MarkSyncedOpts, PendingRecord } from "./types";

export function memorySyncStore(now: () => Date = () => new Date()): SyncStore & {
  /** What was recorded as synced, by Hevy id. */
  readonly synced: ReadonlyMap<string, MarkSyncedOpts>;
} {
  const synced = new Map<string, MarkSyncedOpts>();
  const pending = new Map<string, PendingRecord>();
  const stamp = () => now().toISOString();
  return {
    synced,
    isSynced: async (id) => synced.has(id),
    loadSyncedIds: async () => new Set(synced.keys()),
    loadPendingIds: async () => new Set(pending.keys()),
    getPending: async (id) => pending.get(id) ?? null,
    claimPending: async (id, payload) => {
      if (pending.has(id) || synced.has(id)) return false;
      pending.set(id, {
        hevy_id: id, phase: "preparing", next_step: null, upload_id: null, garmin_activity_id: null,
        watch_activity_id: null, pre_upload_ids: [], payload, resolution_source: null, attempt_count: 0,
        delete_attempt_count: 0, last_error: null, locked_until: null, created_at: stamp(), updated_at: stamp(),
      });
      return true;
    },
    updatePending: async (id, fields) => {
      const row = pending.get(id);
      if (row) pending.set(id, { ...row, ...(fields as Partial<PendingRecord>), updated_at: stamp() });
    },
    deletePending: async (id) => pending.delete(id),
    completePending: async (id, opts) => {
      synced.set(id, opts);
      pending.delete(id);
    },
    markSynced: async (id, opts) => {
      synced.set(id, opts);
    },
    knownGarminActivityIds: async (except) =>
      new Set([...synced].flatMap(([id, o]) => (id !== except && o.garminActivityId ? [String(o.garminActivityId)] : []))),
  };
}
