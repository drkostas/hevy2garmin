/**
 * An unattended sync waits until the watch has sent the workout's heart rate (#809).
 *
 * An upload is made once. A workout uploaded before the watch had synced stayed
 * without heart rate for ever, and nothing said so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GarminClient } from "garmin-auth";
import { readDailyHeartRate } from "../../src/garmin";
import type { GarminGateway, SyncDeps } from "../../src/sync/gateway";
import type { SyncStore } from "../../src/sync/store";
import { syncOneWorkout } from "../../src/sync/sync-one";
import { readAroundWorkout, watchStillToSend, type Reading } from "../../src/watch-hr";

const HOUR = 3_600_000;
const START = new Date("2026-03-10T10:00:00Z");
const END = new Date("2026-03-10T11:00:00Z");

const workout = (id: string, start = START, end = END) => ({
  id,
  title: "Push day",
  start_time: start.toISOString(),
  end_time: end.toISOString(),
  updated_at: end.toISOString(),
  exercises: [{ title: "Bench Press (Barbell)", sets: [{ reps: 10, weight_kg: 60 }] }],
});

/** A reading every two minutes, both ends included. */
function every2min(from: Date, to: Date, bpm = 120): Reading[] {
  const out: Reading[] = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 120_000) out.push([t, bpm]);
  return out;
}

/** A feed cut into local days, `offsetHours` from UTC. */
function feed(readings: Reading[], offsetHours = 0) {
  return vi.fn(async (date: string): Promise<Reading[] | null> =>
    readings.filter(([t]) => new Date(t + offsetHours * HOUR).toISOString().slice(0, 10) === date),
  );
}

function store(): SyncStore & { claimed: string[] } {
  const claimed: string[] = [];
  return {
    claimed,
    isSynced: async () => false,
    loadSyncedIds: async () => new Set<string>(),
    loadPendingIds: async () => new Set<string>(),
    getPending: async () => null,
    claimPending: async (id) => {
      claimed.push(id);
      return true;
    },
    updatePending: async () => {},
    deletePending: async () => true,
    completePending: async () => {},
    markSynced: async () => {},
  };
}

function setup(dailyHeartRate: GarminGateway["dailyHeartRate"], workouts = [workout("w1")], hr?: SyncDeps["hr"]) {
  const gateway: GarminGateway = {
    findExistingActivity: vi.fn(async () => null),
    upload: vi.fn(async () => ({ uploadId: 1, activityId: 999 })),
    rename: vi.fn(async () => {}),
    describe: vi.fn(async () => {}),
    activitiesByDate: vi.fn(async () => []),
    exerciseSets: vi.fn(async () => ({ exerciseSets: [] })),
    putExerciseSets: vi.fn(async () => {}),
    deleteActivity: vi.fn(async () => {}),
    activityFit: vi.fn(async () => null),
    dailyHeartRate,
  };
  const kept = store();
  const deps: SyncDeps = {
    store: kept,
    gateway: async () => gateway,
    fetchWorkouts: async () => workouts as never,
    hr,
  };
  return { deps, gateway, kept };
}

const UNATTENDED = { dryRun: false, respectGrace: true } as const;
const MIDNIGHT = new Date("2026-03-10T00:00:00Z");
/** The watch last synced an hour before the workout. */
const late = () => feed(every2min(MIDNIGHT, new Date(START.getTime() - HOUR)));
/** The watch last synced in the middle of it. */
const half = () => feed(every2min(MIDNIGHT, new Date("2026-03-10T10:20:00Z")));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(END.getTime() + 3 * HOUR));
});
afterEach(() => vi.useRealTimers());

describe("an unattended sync", () => {
  it("leaves the workout when the newest heart rate is older than its end", async () => {
    const { deps, gateway, kept } = setup(half());
    const r = await syncOneWorkout(deps, UNATTENDED);
    expect(r).toMatchObject({ status: "deferred", dedupDecision: "waiting_for_watch", workout: { hevy_id: "w1" } });
    expect(gateway.upload).not.toHaveBeenCalled();
    expect(kept.claimed).toEqual([]);
  });

  it("does not cache the half it found, or the next run would take it for the whole", async () => {
    const saveCache = vi.fn(async () => {});
    await syncOneWorkout(setup(half(), undefined, { saveCache }).deps, UNATTENDED);
    expect(saveCache).not.toHaveBeenCalled();
  });

  it("uploads with heart rate once the watch has sent it, and asks for the day once", async () => {
    const read = feed(every2min(START, END));
    const r = await syncOneWorkout(setup(read).deps, UNATTENDED);
    expect(r.status).toBe("synced");
    expect(r.fitStats?.avgHr).toBe(120);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("uploads without heart rate when the watch was off during the workout but has synced since", async () => {
    const { deps } = setup(feed(every2min(new Date(END.getTime() + HOUR), new Date(END.getTime() + 2 * HOUR))));
    expect((await syncOneWorkout(deps, UNATTENDED)).status).toBe("synced");
  });

  it.each([
    [23, "deferred"],
    [25, "synced"],
  ])("%i hours after the workout it is %s", async (hours, status) => {
    vi.setSystemTime(new Date(END.getTime() + hours * HOUR));
    expect((await syncOneWorkout(setup(late()).deps, UNATTENDED)).status).toBe(status);
  });

  it("does not wait when Garmin has no heart rate, because there is no watch", async () => {
    expect((await syncOneWorkout(setup(feed([])).deps, UNATTENDED)).status).toBe("synced");
  });

  it("waits when Garmin could not be asked", async () => {
    expect((await syncOneWorkout(setup(async () => null).deps, UNATTENDED)).dedupDecision).toBe("waiting_for_watch");
  });

  it("does not wait for heart rate that the host has stored, or that is switched off", async () => {
    const stored = setup(late(), undefined, { cachedHr: async () => [{ time: 0, hr: 140 }] });
    expect((await syncOneWorkout(stored.deps, UNATTENDED)).status).toBe("synced");
    expect((await syncOneWorkout(setup(late()).deps, { ...UNATTENDED, hrFusion: false })).status).toBe("synced");
  });
});

describe("a person who presses Sync", () => {
  it("uploads at once", async () => {
    expect((await syncOneWorkout(setup(late()).deps, { dryRun: false })).status).toBe("synced");
  });

  it("can still be made to wait by a caller that asks for it", async () => {
    const r = await syncOneWorkout(setup(late()).deps, { dryRun: false, waitForWatch: true });
    expect(r.dedupDecision).toBe("waiting_for_watch");
  });
});

describe("skipHevyIds", () => {
  it("passes over a workout that was held back and takes the next one", async () => {
    const older = workout("w0", new Date("2026-03-08T10:00:00Z"), new Date("2026-03-08T11:00:00Z"));
    const { deps, kept } = setup(half(), [workout("w1"), older]);
    const r = await syncOneWorkout(deps, { ...UNATTENDED, skipHevyIds: new Set(["w1"]) });
    expect(r).toMatchObject({ status: "synced", workout: { hevy_id: "w0" } });
    expect(kept.claimed).toEqual(["w0"]);
  });

  it("ends the loop when every workout was handled, and still counts what is left", async () => {
    const r = await syncOneWorkout(setup(feed([])).deps, { ...UNATTENDED, skipHevyIds: new Set(["w1"]) });
    expect(r).toMatchObject({ status: "none", remaining: 1 });
  });
});

describe("the feed's day is the user's local day", () => {
  it.each([
    ["New York, 19:30, already the next day in UTC", -5, "2026-03-11T00:30:00Z", "2026-03-11T01:30:00Z"],
    ["Helsinki, 00:30, still the day before in UTC", 2, "2026-03-09T22:30:00Z", "2026-03-09T23:30:00Z"],
    ["Helsinki, across midnight", 2, "2026-03-09T21:30:00Z", "2026-03-09T22:30:00Z"],
    ["Auckland, a morning", 13, "2026-03-09T18:00:00Z", "2026-03-09T19:00:00Z"],
  ])("finds the whole workout in %s", async (_name, offset, from, to) => {
    const [start, end] = [new Date(from), new Date(to)];
    const all = every2min(new Date(start.getTime() - 30 * HOUR), new Date(end.getTime() + 2 * HOUR));
    const found = await readAroundWorkout(feed(all, offset), start, end);
    const inside = found.readings.filter(([t]) => t >= start.getTime() && t <= end.getTime());
    expect(inside).toHaveLength(31);
    expect(watchStillToSend(found, end)).toBe(false);
  });

  it("counts a gap in wear as no reading", async () => {
    const found = await readAroundWorkout(feed([[START.getTime(), 100], [END.getTime(), null]]), START, END);
    expect(watchStillToSend(found, END)).toBe(true);
  });
});

describe("readDailyHeartRate", () => {
  const failing = (status?: number) =>
    ({
      connectapi: async (path: string) => {
        if (path.includes("socialProfile")) return { displayName: "abc" };
        throw Object.assign(new Error("no"), status ? { status } : {});
      },
    }) as unknown as GarminClient;

  it.each([429, 500, 503, undefined])("answers null when Garmin could not be asked (%s)", async (status) => {
    expect(await readDailyHeartRate(failing(status), "2026-03-10")).toBeNull();
  });

  it.each([403, 404])("answers an empty list when Garmin says there is nothing (%s)", async (status) => {
    expect(await readDailyHeartRate(failing(status), "2026-03-10")).toEqual([]);
  });
});
