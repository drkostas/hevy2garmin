import { describe, it, expect } from "vitest";
import { memorySyncStore, syncOneWorkout, type SyncDeps } from "../../src/sync";
import { mockGateway, WORKOUT } from "./helpers";

const setup = () => {
  const store = memorySyncStore(() => new Date("2026-08-02T00:00:00Z"));
  const gw = mockGateway();
  const deps: SyncDeps = { store, gateway: async () => gw, fetchWorkouts: async () => [WORKOUT] };
  return { store, gw, deps };
};

describe("memorySyncStore", () => {
  it("carries one upload through the engine and then holds it back", async () => {
    const { store, gw, deps } = setup();
    expect(await syncOneWorkout(deps, { targetHevyId: WORKOUT.id })).toMatchObject({ status: "dry_run", wouldUpload: true });
    expect(store.synced.size).toBe(0);

    expect(await syncOneWorkout(deps, { targetHevyId: WORKOUT.id, dryRun: false })).toMatchObject({ status: "synced", garminActivityId: 555 });
    expect(store.synced.get(WORKOUT.id)).toMatchObject({ garminActivityId: "555" });
    expect(await store.loadPendingIds()).toEqual(new Set());

    await syncOneWorkout(deps, { targetHevyId: WORKOUT.id, dryRun: false });
    expect(gw.upload).toHaveBeenCalledTimes(1);
  });

  it("gives a workout to one of two sends that start together", async () => {
    const { store } = setup();
    expect(await Promise.all([store.claimPending("w", {}), store.claimPending("w", {})])).toEqual([true, false]);
  });

  it("keeps a changed checkpoint, and names the activities of other workouts only", async () => {
    const { store } = setup();
    await store.claimPending("w", { a: 1 });
    await store.updatePending("w", { phase: "uploaded", upload_id: "9" });
    expect(await store.getPending("w")).toMatchObject({ phase: "uploaded", upload_id: "9", payload: { a: 1 } });
    await store.completePending("w", { garminActivityId: "7" });
    expect(await store.knownGarminActivityIds!("w")).toEqual(new Set());
    expect(await store.knownGarminActivityIds!("other")).toEqual(new Set(["7"]));
  });
});
