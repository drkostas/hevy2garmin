/**
 * `resendIntoActivity` and `nameActivity` called directly, the way a host with
 * its own record of synced workouts uses them (#827). The same path through
 * `syncOneWorkout` is covered in resync.test.ts. These tests hold the parts a
 * host relies on without the engine's store: no store write of any kind, the
 * outcome it records from, and the heart rate asked for only after the push.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { nameActivity, resendIntoActivity } from "../../src/sync";
import type { CandidateActivity } from "../../src/merge-match";
import { mockGateway, WORKOUT } from "./helpers";

const ACTIVITY_ID = 4242;
const NAMED = { exerciseSets: [{ setType: "ACTIVE", exercises: [{ category: "BENCH_PRESS" }] }] };
const UNNAMED = { exerciseSets: [{ setType: "ACTIVE", exercises: [{ category: "UNKNOWN" }] }] };

const EDITED = {
  ...WORKOUT,
  title: "Push Day (edited)",
  updated_at: "2026-08-02T09:00:00Z",
  exercises: [
    {
      title: "Bench Press",
      sets: [
        { type: "normal", weight_kg: 80, reps: 5 },
        { type: "failure", weight_kg: 80, reps: 4 },
      ],
    },
  ],
};

function listed(over: Partial<CandidateActivity> = {}): CandidateActivity {
  return {
    activityId: ACTIVITY_ID,
    activityName: "Old name",
    startTimeGMT: "2026-08-01 10:00:00",
    duration: 3600,
    activityType: { typeKey: "strength_training" },
    manufacturer: "GARMIN",
    ...over,
  };
}

let gw: ReturnType<typeof mockGateway>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  gw = mockGateway();
  gw.activity.mockResolvedValue({ activityId: ACTIVITY_ID, startTimeGMT: "2026-08-01T10:00:00.0" });
  gw.activitiesByDate.mockResolvedValue([listed()]);
  gw.exerciseSets.mockResolvedValue(NAMED);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Run a resend, letting the read-back's wait pass without sleeping. */
async function resend(...args: Parameters<typeof resendIntoActivity> extends [unknown, unknown, unknown, ...infer R] ? R : never) {
  const pending = resendIntoActivity(gw, EDITED, ACTIVITY_ID, ...args);
  await vi.advanceTimersByTimeAsync(10_000);
  return pending;
}

function expectNoUpload() {
  expect(gw.findExistingActivity).not.toHaveBeenCalled();
  expect(gw.upload).not.toHaveBeenCalled();
  expect(gw.deleteActivity).not.toHaveBeenCalled();
}

describe("resendIntoActivity", () => {
  it("pushes the current sets into a watch recording, renames it and writes the description", async () => {
    const r = await resend();
    expect(r).toMatchObject({ status: "resent", activityId: ACTIVITY_ID, syncMethod: "merge", setsPushed: 2 });
    expect(gw.putExerciseSets.mock.calls[0][0]).toBe(ACTIVITY_ID);
    expect(gw.rename).toHaveBeenCalledWith(ACTIVITY_ID, "Push Day (edited)");
    expect(gw.describe).toHaveBeenCalledWith(ACTIVITY_ID, expect.stringContaining("2 sets"));
    expectNoUpload();
  });

  it("reads our own upload back after the push, and calls it an upload", async () => {
    gw.activitiesByDate.mockResolvedValue([listed({ manufacturer: "DEVELOPMENT" })]);
    const r = await resend();
    expect(r).toMatchObject({ status: "resent", syncMethod: "upload", measured: null });
    // The backup, then the read-back.
    expect(gw.exerciseSets).toHaveBeenCalledTimes(2);
  });

  it("keeps a watch recording's own sets when asked to, and still names it", async () => {
    const r = await resend({ keepWatchSets: true });
    expect(r).toMatchObject({ status: "resent", setsPushed: 0 });
    expect(gw.putExerciseSets).not.toHaveBeenCalled();
    expect(gw.rename).toHaveBeenCalledOnce();
  });

  it("rewrites our own upload even when watch sets are kept, since it has none of the watch's", async () => {
    gw.activitiesByDate.mockResolvedValue([listed({ manufacturer: "DEVELOPMENT" })]);
    await resend({ keepWatchSets: true });
    expect(gw.putExerciseSets).toHaveBeenCalledOnce();
  });

  it("asks for the heart rate only after the sets are in", async () => {
    const order: string[] = [];
    gw.putExerciseSets.mockImplementation(async () => {
      order.push("push");
    });
    const hr = vi.fn(async () => {
      order.push("hr");
      return [{ time: 0, hr: 130 }, { time: 3500, hr: 130 }];
    });
    const r = await resend({ hrSamples: hr });
    expect(order).toEqual(["push", "hr"]);
    expect(r.status === "resent" && r.named.avgHr).toBe(130);
  });

  it("never asks for the heart rate when the push fails", async () => {
    gw.activitiesByDate.mockResolvedValue([listed({ manufacturer: "DEVELOPMENT" })]);
    gw.exerciseSets.mockResolvedValueOnce(NAMED).mockResolvedValue(UNNAMED);
    const hr = vi.fn(async () => null);
    const r = await resend({ hrSamples: hr });
    expect(r).toMatchObject({ status: "error", error: expect.stringContaining("previous sets were put back") });
    expect(hr).not.toHaveBeenCalled();
    expect(gw.rename).not.toHaveBeenCalled();
    expectNoUpload();
  });

  it("stops when the activity is gone, with no write and no upload", async () => {
    gw.activity.mockResolvedValue(null);
    expect(await resend()).toEqual({ status: "missing", activityId: ACTIVITY_ID });
    expect(gw.putExerciseSets).not.toHaveBeenCalled();
    expect(gw.rename).not.toHaveBeenCalled();
    expectNoUpload();
  });

  it("refuses an activity that is not in Garmin's list, rather than taking another one at that time", async () => {
    gw.activitiesByDate.mockResolvedValue([listed({ activityId: 9999 })]);
    const r = await resend();
    expect(r).toMatchObject({ status: "error", error: expect.stringContaining("could not be identified") });
    expect(gw.putExerciseSets).not.toHaveBeenCalled();
  });

  it("reports a failed listing as an error", async () => {
    gw.activitiesByDate.mockRejectedValue(new Error("429"));
    expect(await resend()).toMatchObject({ status: "error", error: "could not list Garmin activities: 429" });
  });

  it("only reads on a dry run", async () => {
    const r = await resend({ dryRun: true });
    expect(r).toMatchObject({ status: "dry_run", syncMethod: "merge", fitStats: { totalSets: 2 } });
    expect(gw.putExerciseSets).not.toHaveBeenCalled();
    expect(gw.rename).not.toHaveBeenCalled();
    expect(gw.describe).not.toHaveBeenCalled();
  });

  it("refuses a gateway that cannot read an activity by id", async () => {
    const { activity: _activity, ...noRead } = gw;
    const r = await resendIntoActivity(noRead, EDITED, ACTIVITY_ID);
    expect(r).toMatchObject({ status: "error", error: "this Garmin gateway cannot read an activity by id" });
  });
});

describe("nameActivity", () => {
  it("writes Garmin's own calories and heart rate for a watch recording", async () => {
    const named = await nameActivity(gw, EDITED, ACTIVITY_ID, {
      measured: { calories: 312, avgHr: 118, maxHr: 161 },
      hrSamples: [{ time: 0, hr: 100 }],
    });
    expect(named).toMatchObject({ calories: 312, avgHr: 118, maxHr: 161 });
    expect(gw.describe).toHaveBeenCalledWith(ACTIVITY_ID, expect.stringContaining("312"));
  });

  it("writes no calories for a watch recording with none and no heart rate, rather than the 90 bpm guess", async () => {
    const named = await nameActivity(gw, EDITED, ACTIVITY_ID, { measured: { calories: null, avgHr: null, maxHr: null } });
    expect(named.calories).toBeNull();
    expect(named.stats.calories).toBeGreaterThan(0);
  });

  it("leaves the description alone when told to", async () => {
    await nameActivity(gw, EDITED, ACTIVITY_ID, { description: false });
    expect(gw.rename).toHaveBeenCalledWith(ACTIVITY_ID, "Push Day (edited)");
    expect(gw.describe).not.toHaveBeenCalled();
  });
});
