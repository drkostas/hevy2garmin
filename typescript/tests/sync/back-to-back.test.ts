/**
 * Two workouts that start close together keep two Garmin activities (#820).
 *
 * The TypeScript side of #796. The second of a back-to-back pair used to take
 * the first one's activity: the merge matched it because it overlaps, and the
 * start-time lookup found it because it starts within the lookup window. The
 * engine now asks the store which activities the ledger already gives to other
 * workouts and never matches, merges into or resolves to one of them.
 */
import { describe, it, expect } from "vitest";
import { syncOneWorkout } from "../../src/sync/sync-one";
import { findMergeMatch, type CandidateActivity } from "../../src/merge-match";
import type { GarminGateway, SyncDeps } from "../../src/sync/gateway";
import type { MergeSettings } from "../../src/sync";
import { MemoryStore, mockGateway } from "./helpers";

/** The first workout started three hours ago, the second five minutes after it. */
const FIRST_START = new Date(Date.now() - 3 * 3600 * 1000);
const SECOND_START = new Date(FIRST_START.getTime() + 5 * 60000);
const garminTime = (d: Date) => d.toISOString().replace("T", " ").slice(0, 19);

const SECOND = {
  id: "w2",
  title: "Arms",
  start_time: SECOND_START.toISOString(),
  end_time: new Date(SECOND_START.getTime() + 40 * 60000).toISOString(),
  updated_at: new Date(SECOND_START.getTime() + 41 * 60000).toISOString(),
  exercises: [{ title: "Bicep Curl (Dumbbell)", sets: [{ reps: 12, weight_kg: 14 }] }],
};

/** The first workout's activity: it covers the whole second workout. */
const FIRST_ACTIVITY: CandidateActivity = {
  activityId: 111,
  duration: 3 * 3600,
  startTimeGMT: garminTime(FIRST_START),
  activityType: { typeKey: "strength_training" },
  manufacturer: "GARMIN",
};

const MERGE: MergeSettings = { enabled: true, watchStrategy: "merge" };

function setup(known: Set<string> | null) {
  const store = new MemoryStore() as MemoryStore & { knownGarminActivityIds?: (id: string) => Promise<Set<string>> };
  const asked: string[] = [];
  if (known) {
    store.knownGarminActivityIds = async (exceptHevyId: string) => {
      asked.push(exceptHevyId);
      return known;
    };
  }
  const gw = mockGateway();
  gw.activitiesByDate.mockResolvedValue([FIRST_ACTIVITY]);
  // The start-time lookup finds the first activity unless it is excluded.
  gw.findExistingActivity.mockImplementation(async (_start: string, exclude?: Array<number | string> | null) =>
    (exclude ?? []).map(String).includes("111") ? null : 111,
  );
  const deps: SyncDeps = { store, gateway: async () => gw as GarminGateway, fetchWorkouts: async () => [SECOND] };
  return { store, gw, asked, run: () => syncOneWorkout(deps, { dryRun: false, merge: MERGE }) };
}

describe("findMergeMatch excludeActivityIds", () => {
  const workout = { start_time: SECOND.start_time, end_time: SECOND.end_time };

  it("matches an overlapping activity when nothing is excluded", () => {
    expect(findMergeMatch(workout, [FIRST_ACTIVITY])?.activity.activityId).toBe(111);
  });

  it("skips an excluded activity, given as a number or a string", () => {
    expect(findMergeMatch(workout, [FIRST_ACTIVITY], { excludeActivityIds: [111] })).toBeNull();
    expect(findMergeMatch(workout, [FIRST_ACTIVITY], { excludeActivityIds: ["111"] })).toBeNull();
  });

  it("still picks another eligible activity when the best one is excluded", () => {
    const own = { ...FIRST_ACTIVITY, activityId: 222, duration: 40 * 60, startTimeGMT: garminTime(SECOND_START) };
    expect(findMergeMatch(workout, [FIRST_ACTIVITY, own], { excludeActivityIds: [111] })?.activity.activityId).toBe(222);
  });
});

describe("syncOneWorkout keeps a back-to-back pair on two activities", () => {
  it("⛔ does not merge the second workout into the first one's activity", async () => {
    const t = setup(new Set(["111"]));
    const r = await t.run();

    expect(t.asked).toEqual(["w2"]);
    expect(t.gw.putExerciseSets).not.toHaveBeenCalled();
    expect(t.gw.rename).not.toHaveBeenCalledWith(111, expect.anything());
    // It uploads its own activity instead, excluding the first one from the resolve.
    expect(t.gw.upload).toHaveBeenCalledTimes(1);
    expect(t.gw.upload.mock.calls[0][2]).toEqual(["111"]);
    expect(r.garminActivityId).toBe(555);
  });

  it("passes the claimed ids to the start-time lookup", async () => {
    const t = setup(new Set(["111"]));
    await t.run();
    expect(t.gw.findExistingActivity.mock.calls[0][1]).toEqual(["111"]);
  });

  it("without the store method, behaves as before and merges into the overlapping activity", async () => {
    const t = setup(null);
    const r = await t.run();
    expect(t.gw.putExerciseSets).toHaveBeenCalledWith(111, expect.anything());
    expect(r.syncMethod).toBe("merge");
  });

  it("a failed read counts as nothing claimed rather than failing the sync", async () => {
    const t = setup(null);
    t.store.knownGarminActivityIds = async () => {
      throw new Error("database is down");
    };
    const r = await t.run();
    expect(r.status).not.toBe("error");
    expect(t.gw.putExerciseSets).toHaveBeenCalledWith(111, expect.anything());
  });
});
