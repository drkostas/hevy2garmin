/**
 * A workout merged into a watch recording reports what Garmin measured (#805).
 *
 * A merge keeps the watch's activity, and Garmin's calories and heart rate on
 * it come from the watch. The engine used to write its own estimate instead,
 * and a merge has no heart-rate samples, so that estimate was the 90 bpm guess:
 * 647 kcal in the description, 720 on the same activity in Garmin Connect.
 *
 * Our own uploads, and merges into them, keep the engine's estimate.
 */
import { describe, it, expect, vi } from "vitest";
import { syncOneWorkout } from "../../src/sync/sync-one";
import { mergeIntoWatchActivity } from "../../src/sync/merge";
import { generateDescription } from "../../src/sync/description";
import { generateFit } from "../../src/fit";
import type { GarminGateway, SyncDeps } from "../../src/sync/gateway";
import type { MergeSettings, SyncOneOptions } from "../../src/sync";
import { MemoryStore, mockGateway, WORKOUT as FIXED_WORKOUT } from "./helpers";

/** Three hours ago, so the watch activity counts as finished. */
const START = new Date(Date.now() - 3 * 3600 * 1000);
const END = new Date(START.getTime() + 3600 * 1000);
const garminTime = (d: Date) => d.toISOString().replace("T", " ").slice(0, 19);

const WORKOUT = {
  id: "w1",
  title: "Push day",
  start_time: START.toISOString(),
  end_time: END.toISOString(),
  updated_at: END.toISOString(),
  exercises: [
    { title: "Bench Press (Barbell)", sets: [{ reps: 10, weight_kg: 60 }, { reps: 8, weight_kg: 70 }] },
  ],
};

/** The engine's own estimate for WORKOUT with no heart rate: the 90 bpm guess. */
const GUESS = generateFit(WORKOUT as never, null).calories;

/** A watch recording of the workout, as Garmin's activity list returns it. */
function watchActivity(over: Record<string, unknown> = {}) {
  return {
    activityId: 777,
    duration: 3600,
    startTimeGMT: garminTime(new Date(START.getTime() + 2 * 60000)),
    activityType: { typeKey: "strength_training" },
    manufacturer: "GARMIN",
    ...over,
  };
}

/** Garmin's measured values, floats as the activity list sends them. */
const MEASURED = { calories: 720, averageHR: 118.4, maxHR: 161.6 };

const MERGE: MergeSettings = { enabled: true, watchStrategy: "merge" };

function setup(activity: Record<string, unknown>, hr?: SyncDeps["hr"]) {
  const store = new MemoryStore();
  const gw = mockGateway();
  gw.activitiesByDate.mockResolvedValue([activity]);
  const deps: SyncDeps = { store, gateway: async () => gw as GarminGateway, fetchWorkouts: async () => [WORKOUT], hr };
  const run = (options: SyncOneOptions) => syncOneWorkout(deps, { dryRun: false, ...options });
  const description = () => gw.describe.mock.calls[0][1];
  const ledger = () => store.markSynced.mock.calls[0][1];
  return { store, gw, run, description, ledger };
}

describe("merge into a watch recording uses Garmin's values", () => {
  it("writes Garmin's calories, average and max HR, rounded, to the description and the ledger", async () => {
    const t = setup(watchActivity(MEASURED));
    const r = await t.run({ merge: MERGE });

    expect(r.syncMethod).toBe("merge");
    expect(t.description()).toContain("🔥 720 kcal\n❤️ avg 118 · max 162 bpm\n");
    expect(t.ledger()).toEqual(expect.objectContaining({ calories: 720, avgHr: 118 }));
    expect(r.fitStats).toEqual(expect.objectContaining({ calories: 720, avgHr: 118 }));
  });

  it("the bug report's activity: Garmin's 720 kcal, not the estimate", async () => {
    const t = setup(watchActivity({ calories: 720 }));
    await t.run({ merge: MERGE });

    expect(t.description()).toContain("🔥 720 kcal\n");
    expect(t.description()).not.toContain(`🔥 ${GUESS} kcal`);
    expect(t.ledger().calories).toBe(720);
  });

  it("the describe strategy uses them too, and pushes no sets", async () => {
    const t = setup(watchActivity(MEASURED));
    await t.run({ merge: { enabled: true, watchStrategy: "describe" } });

    expect(t.gw.putExerciseSets).not.toHaveBeenCalled();
    expect(t.description()).toContain("🔥 720 kcal\n❤️ avg 118 · max 162 bpm\n");
    expect(t.ledger()).toEqual(expect.objectContaining({ calories: 720, avgHr: 118 }));
  });

  it("the in-place merge after an HRBackupError uses them", async () => {
    // replace, with no FIT and no backup: the watch's HR cannot be secured, so
    // the sets are merged into the watch activity instead (#244).
    const t = setup(watchActivity(MEASURED), { loadBackup: async () => null });
    const r = await t.run({ merge: { enabled: true, watchStrategy: "replace" } });

    expect(r.mergeFallbackReason).toMatch(/could not be extracted/);
    expect(t.gw.deleteActivity).not.toHaveBeenCalled();
    expect(t.description()).toContain("🔥 720 kcal\n❤️ avg 118 · max 162 bpm\n");
    expect(t.ledger()).toEqual(expect.objectContaining({ calories: 720, avgHr: 118 }));
  });
});

describe("merge into a watch recording without Garmin's values", () => {
  for (const [label, values] of [
    ["missing", {}],
    ["0", { calories: 0, averageHR: 0, maxHR: 0 }],
  ] as const) {
    it(`values ${label} and no heart rate: no kcal line, no avg line, ledger calories null`, async () => {
      const t = setup(watchActivity(values));
      const r = await t.run({ merge: MERGE });

      expect(r.status).toBe("synced");
      expect(t.description()).not.toContain("kcal");
      expect(t.description()).not.toContain("❤️");
      expect(t.ledger()).toEqual(expect.objectContaining({ calories: null, avgHr: null }));
    });
  }

  it("after an HRBackupError, which finds no heart rate either, omits the kcal line", async () => {
    const t = setup(watchActivity(), { loadBackup: async () => null });
    await t.run({ merge: { enabled: true, watchStrategy: "replace" } });

    expect(t.description()).not.toContain("kcal");
    expect(t.ledger()).toEqual(expect.objectContaining({ calories: null, avgHr: null }));
  });

  it("Garmin's average HR alone still shows, and the kcal line stays out", async () => {
    const t = setup(watchActivity({ averageHR: 121.5 }));
    await t.run({ merge: MERGE });

    expect(t.description()).not.toContain("kcal");
    expect(t.description()).toContain("❤️ avg 122 bpm\n");
    expect(t.ledger()).toEqual(expect.objectContaining({ calories: null, avgHr: 122 }));
  });
});

describe("our own uploads keep the engine's estimate", () => {
  it("a merge into our own upload (DEVELOPMENT) ignores the listing's values", async () => {
    const t = setup(watchActivity({ ...MEASURED, manufacturer: "DEVELOPMENT" }));
    t.gw.exerciseSets.mockResolvedValue({
      exerciseSets: [{ setType: "ACTIVE", exercises: [{ category: "BENCH_PRESS" }] }],
    } as never);
    // Our own upload is read back after the push; let that wait pass.
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const pending = t.run({ merge: MERGE });
      await vi.advanceTimersByTimeAsync(10_000);
      const r = await pending;
      expect(r.syncMethod).toBe("merge");
      expect(t.gw.putExerciseSets).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }

    expect(t.description()).toBe(generateDescription(WORKOUT, GUESS, null));
    expect(t.ledger()).toEqual(expect.objectContaining({ calories: GUESS, avgHr: null }));
  });

  it("an upload's description and ledger are byte-identical to before", async () => {
    const store = new MemoryStore();
    const gw = mockGateway();
    await syncOneWorkout(
      { store, gateway: async () => gw, fetchWorkouts: async () => [FIXED_WORKOUT] },
      { dryRun: false, hrFusion: false },
    );
    expect(gw.describe.mock.calls[0][1]).toBe(
      "🏋️ Push Day\n⏱️ 60 min\n🔥 297 kcal\n\n• Bench Press: 1 set · 80.0kg × 5\n\n— synced by hevy2garmin",
    );
    expect(store.completePending.mock.calls[0][1]).toEqual(expect.objectContaining({ calories: 297, avgHr: null }));
  });
});

describe("mergeIntoWatchActivity's outcome", () => {
  const gw = (activity: Record<string, unknown>) =>
    ({ ...mockGateway(), activitiesByDate: vi.fn(async () => [activity]) }) as unknown as GarminGateway;

  it("carries the matched watch activity's values, rounded", async () => {
    const outcome = await mergeIntoWatchActivity(gw(watchActivity(MEASURED)), WORKOUT, { strategy: "merge" });
    expect(outcome.merged).toBe(true);
    expect(outcome.measured).toEqual({ calories: 720, avgHr: 118, maxHr: 162 });
  });

  it("says a missing or 0 value is unknown", async () => {
    const outcome = await mergeIntoWatchActivity(
      gw(watchActivity({ calories: 0, maxHR: 150 })),
      WORKOUT,
      { strategy: "describe" },
    );
    expect(outcome.measured).toEqual({ calories: null, avgHr: null, maxHr: 150 });
  });

  it("carries none for our own upload", async () => {
    const g = gw(watchActivity({ ...MEASURED, manufacturer: "DEVELOPMENT" }));
    const outcome = await mergeIntoWatchActivity(g, WORKOUT, { strategy: "describe" });
    expect(outcome.merged).toBe(true);
    expect(outcome.measured).toBeNull();
  });
});
