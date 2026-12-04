/**
 * Sending, booking, unbooking and removing routines over a fake gateway and an
 * in-memory store (#829). The cases are the web app's (#602, #603, #607, #729,
 * #733), now against the engine's own functions.
 */
import { describe, expect, it, vi } from "vitest";
import { GarminHttpError } from "../../src/garmin";
import { ROUTINE_DESC_MARKER, routineToGarminWorkout, type HevyRoutine } from "../../src/routines/builder";
import type { RoutineGateway } from "../../src/routines/gateway";
import { workoutContentHash, type GarminLibraryWorkout } from "../../src/routines/library";
import {
  reconcileMissingRoutines,
  removeRoutine,
  scheduleRoutine,
  syncAllRoutines,
  syncRoutine,
  unscheduleRoutine,
  type RoutineSchedule,
  type RoutineStatus,
  type RoutineStore,
} from "../../src/routines/sync";

const ROUTINE: HevyRoutine = {
  id: "r1",
  title: "Push Day",
  exercises: [{ title: "Bench Press (Barbell)", rest_seconds: 90, sets: [{ type: "normal", reps: 5, weight_kg: 80 }] }],
};
const HASH = workoutContentHash(routineToGarminWorkout(ROUTINE));

interface Row {
  garminWorkoutId: string | null;
  status: RoutineStatus | null;
  contentHash: string | null;
  title?: string;
}

function memoryStore(rows: Record<string, Row> = {}, schedules: Record<string, RoutineSchedule[]> = {}) {
  const store: RoutineStore & { rows: Record<string, Row>; booked: Record<string, RoutineSchedule[]> } = {
    rows,
    booked: schedules,
    routine: async (id) => (rows[id] ? { ...rows[id] } : null),
    syncedRoutines: async () =>
      Object.entries(rows)
        .filter(([, r]) => r.garminWorkoutId != null)
        .map(([hevyId, r]) => ({ hevyId, garminWorkoutId: r.garminWorkoutId as string, status: r.status })),
    saveRoutine: async (id, r) => {
      rows[id] = { garminWorkoutId: r.garminWorkoutId, status: "success", contentHash: r.contentHash, title: r.title };
    },
    setRoutineStatus: async (id, status) => {
      rows[id].status = status;
    },
    schedules: async (id) => [...(schedules[id] ?? [])],
    addSchedule: async (id, s) => {
      schedules[id] = [...(schedules[id] ?? []), s];
    },
    removeSchedule: async (id, s) => {
      schedules[id] = (schedules[id] ?? []).filter((x) => !(x.date === s.date && x.scheduleId === s.scheduleId));
    },
    forgetRoutine: async (id) => {
      delete rows[id];
      delete schedules[id];
    },
  };
  return store;
}

function fakeGateway(over: Partial<RoutineGateway> = {}) {
  const order: string[] = [];
  let next = 500;
  const gw = {
    order,
    listWorkouts: vi.fn(async (): Promise<GarminLibraryWorkout[]> => []),
    workoutGone: vi.fn(async () => false),
    createWorkout: vi.fn(async () => {
      order.push("create");
      return String(next++);
    }),
    deleteWorkout: vi.fn(async (id: string) => {
      order.push(`delete ${id}`);
      return "deleted" as const;
    }),
    schedule: vi.fn(async (_w: string, date: string) => {
      order.push(`schedule ${date}`);
      return `s-${date}`;
    }),
    unschedule: vi.fn(async (id: string) => {
      order.push(`unschedule ${id}`);
      return "deleted" as const;
    }),
    ...over,
  };
  return gw;
}

const ours = (id: string, name = "Push Day") => ({ id, name, description: `notes\n${ROUTINE_DESC_MARKER}` });

describe("sending a routine", () => {
  it("creates it and records it the first time", async () => {
    const gw = fakeGateway();
    const store = memoryStore();
    const out = await syncRoutine(gw, store, ROUTINE);
    expect(out).toMatchObject({ hevyId: "r1", title: "Push Day", status: "synced", garminWorkoutId: "500", schedulePending: false });
    expect(store.rows.r1).toMatchObject({ garminWorkoutId: "500", status: "success", contentHash: HASH });
  });

  it("skips without writing to Garmin when nothing changed (#603)", async () => {
    const gw = fakeGateway();
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "success", contentHash: HASH } });
    const out = await syncRoutine(gw, store, ROUTINE);
    expect(out).toMatchObject({ status: "skipped", garminWorkoutId: "77" });
    expect(gw.createWorkout).not.toHaveBeenCalled();
    expect(gw.deleteWorkout).not.toHaveBeenCalled();
  });

  it("sends it again when its workout was deleted in Garmin Connect (#729)", async () => {
    const gw = fakeGateway({ workoutGone: vi.fn(async () => true) });
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "success", contentHash: HASH } });
    const out = await syncRoutine(gw, store, ROUTINE);
    expect(out.status).toBe("synced");
    // Known gone, so no delete is spent on it.
    expect(gw.deleteWorkout).not.toHaveBeenCalled();
  });

  it("sends it again when the routine changed, deleting the old workout first (#602)", async () => {
    const gw = fakeGateway();
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "success", contentHash: "old" } });
    const out = await syncRoutine(gw, store, ROUTINE);
    expect(out.status).toBe("synced");
    expect(gw.order).toEqual(["delete 77", "create"]);
  });

  it("does not skip a routine whose dates are still waiting", async () => {
    const gw = fakeGateway();
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "schedule_pending", contentHash: HASH } });
    expect((await syncRoutine(gw, store, ROUTINE)).status).toBe("synced");
  });

  it("sends it again when forced", async () => {
    const gw = fakeGateway();
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "success", contentHash: HASH } });
    expect((await syncRoutine(gw, store, ROUTINE, { force: true })).status).toBe("synced");
  });

  it("removes copies of ours left in the library, and never the user's own", async () => {
    const mine = { id: "60", name: "Push Day", description: "my own workout" };
    const gw = fakeGateway({ listWorkouts: vi.fn(async () => [ours("50"), ours("51"), mine, ours("61", "Leg Day")]) });
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "success", contentHash: "old" } });
    await syncRoutine(gw, store, ROUTINE);
    const deleted = gw.deleteWorkout.mock.calls.map((c) => c[0]).sort();
    expect(deleted).toEqual(["50", "51", "77"]);
  });

  it("still creates when the listing fails or a stale copy cannot be deleted", async () => {
    const gw = fakeGateway({
      listWorkouts: vi.fn(async () => {
        throw new Error("listing failed");
      }),
      deleteWorkout: vi.fn(async () => {
        throw new GarminHttpError("DELETE", "/x", 500);
      }),
    });
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "success", contentHash: "old" } });
    expect((await syncRoutine(gw, store, ROUTINE)).status).toBe("synced");
    expect(gw.createWorkout).toHaveBeenCalled();
  });

  it("reports an error, and never throws, when Garmin refuses the create", async () => {
    const gw = fakeGateway({
      createWorkout: vi.fn(async () => {
        throw new Error("Garmin said no");
      }),
    });
    const out = await syncRoutine(gw, memoryStore(), ROUTINE);
    expect(out).toMatchObject({ status: "error", error: "Garmin said no", garminWorkoutId: null });
  });

  it("refuses a routine with no id", async () => {
    const out = await syncRoutine(fakeGateway(), memoryStore(), { ...ROUTINE, id: undefined });
    expect(out).toMatchObject({ status: "error", error: "the routine has no id" });
  });
});

describe("dates after a routine is created again", () => {
  const today = "2026-05-10";
  const booked = () => ({
    r1: [
      { scheduleId: "old-past", date: "2026-05-01" },
      { scheduleId: "old-today", date: "2026-05-10" },
      { scheduleId: "old-later", date: "2026-05-17" },
    ],
  });

  it("books today and later on the new workout and drops past dates", async () => {
    const gw = fakeGateway();
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "success", contentHash: "old" } }, booked());
    const out = await syncRoutine(gw, store, ROUTINE, { today });
    expect(out.schedulePending).toBe(false);
    expect(store.booked.r1).toEqual([
      { scheduleId: "s-2026-05-10", date: "2026-05-10" },
      { scheduleId: "s-2026-05-17", date: "2026-05-17" },
    ]);
    expect(gw.schedule.mock.calls.map((c) => c[0])).toEqual(["500", "500"]);
    expect(store.rows.r1.status).toBe("success");
  });

  it("keeps a date it could not book and leaves the routine pending", async () => {
    const gw = fakeGateway({
      schedule: vi.fn(async (_w: string, date: string) => {
        if (date === "2026-05-17") throw new Error("busy");
        return `s-${date}`;
      }),
    });
    const store = memoryStore({ r1: { garminWorkoutId: "77", status: "success", contentHash: "old" } }, booked());
    const out = await syncRoutine(gw, store, ROUTINE, { today });
    expect(out).toMatchObject({ status: "synced", schedulePending: true });
    expect(store.rows.r1.status).toBe("schedule_pending");
    expect(store.booked.r1.map((s) => s.scheduleId)).toEqual(["old-later", "s-2026-05-10"]);
  });

  it("does not book anything for a routine sent the first time", async () => {
    const gw = fakeGateway();
    await syncRoutine(gw, memoryStore({}, booked()), ROUTINE, { today });
    expect(gw.schedule).not.toHaveBeenCalled();
  });
});

describe("flagging routines whose workout is gone", () => {
  const rows = () => ({ r1: { garminWorkoutId: "77", status: "success" as RoutineStatus, contentHash: HASH } });

  it("does NOTHING when the listing failed, rather than flagging everything (#607)", async () => {
    const store = memoryStore(rows());
    expect(await reconcileMissingRoutines(store, null)).toEqual([]);
    expect(store.rows.r1.status).toBe("success");
  });

  it("flags a routine whose workout is not in the listing", async () => {
    const store = memoryStore(rows());
    expect(await reconcileMissingRoutines(store, [])).toEqual(["r1"]);
    expect(store.rows.r1.status).toBe("missing_on_garmin");
  });

  it("unflags one that came back, which heals a truncated listing", async () => {
    const store = memoryStore({ r1: { ...rows().r1, status: "missing_on_garmin" } });
    expect(await reconcileMissingRoutines(store, [ours("77")])).toEqual(["r1"]);
    expect(store.rows.r1.status).toBe("success");
  });

  it("leaves a present routine and a pending one alone", async () => {
    const store = memoryStore({ ...rows(), r2: { garminWorkoutId: "78", status: "schedule_pending", contentHash: "x" } });
    expect(await reconcileMissingRoutines(store, [ours("77"), ours("78")])).toEqual([]);
  });

  it("sends several and then flags, in one call", async () => {
    const gw = fakeGateway({ listWorkouts: vi.fn(async () => []) });
    const store = memoryStore({ gone: { garminWorkoutId: "9", status: "success", contentHash: "x" } });
    const out = await syncAllRoutines(gw, store, [ROUTINE]);
    expect(out.results.map((r) => r.status)).toEqual(["synced"]);
    // The new workout is not in this fake's empty listing either, so both are flagged.
    expect(out.reconciled.sort()).toEqual(["gone", "r1"]);
  });
});

describe("booking dates", () => {
  const sent = () => ({ r1: { garminWorkoutId: "77", status: "success" as RoutineStatus, contentHash: HASH } });

  it("books each new date once and records Garmin's id", async () => {
    const gw = fakeGateway();
    const store = memoryStore(sent(), { r1: [{ scheduleId: "s1", date: "2026-05-04" }] });
    const out = await scheduleRoutine(gw, store, "r1", ["2026-05-04", "2026-05-11", "2026-05-11", "nope"]);
    expect(out.error).toBeNull();
    expect(out.results.map((r) => `${r.date} ${r.status}`)).toEqual([
      "2026-05-04 already",
      "2026-05-11 scheduled",
      "nope error",
    ]);
    expect(gw.schedule).toHaveBeenCalledTimes(1);
    expect(store.booked.r1).toContainEqual({ scheduleId: "s-2026-05-11", date: "2026-05-11" });
  });

  it("refuses a routine that is not on Garmin, or whose workout is gone", async () => {
    const gw = fakeGateway();
    expect((await scheduleRoutine(gw, memoryStore(), "r1", ["2026-05-04"])).error).toMatch(/not on Garmin/);
    const gone = memoryStore({ r1: { ...sent().r1, status: "missing_on_garmin" } });
    expect((await scheduleRoutine(gw, gone, "r1", ["2026-05-04"])).error).toMatch(/sent again/);
    expect(gw.schedule).not.toHaveBeenCalled();
  });

  it("reports a date Garmin refused and records nothing for it", async () => {
    const gw = fakeGateway({
      schedule: vi.fn(async () => {
        throw new Error("Garmin said no");
      }),
    });
    const store = memoryStore(sent());
    const out = await scheduleRoutine(gw, store, "r1", ["2026-05-04"]);
    expect(out.results[0]).toMatchObject({ status: "error", error: "Garmin said no" });
    expect(store.booked.r1 ?? []).toEqual([]);
  });
});

describe("taking a routine off a date", () => {
  it("removes the entry on Garmin and in the record", async () => {
    const gw = fakeGateway();
    const store = memoryStore({}, { r1: [{ scheduleId: "s1", date: "2026-05-04" }, { scheduleId: "s2", date: "2026-05-11" }] });
    expect(await unscheduleRoutine(gw, store, "r1", "2026-05-04")).toEqual({ status: "unscheduled", removed: 1, error: null });
    expect(gw.order).toEqual(["unschedule s1"]);
    expect(store.booked.r1).toEqual([{ scheduleId: "s2", date: "2026-05-11" }]);
  });

  it("removes the record of an entry Garmin no longer has (#729)", async () => {
    const gw = fakeGateway({ unschedule: vi.fn(async () => "gone" as const) });
    const store = memoryStore({}, { r1: [{ scheduleId: "s1", date: "2026-05-04" }] });
    expect((await unscheduleRoutine(gw, store, "r1", "2026-05-04")).status).toBe("unscheduled");
    expect(store.booked.r1).toEqual([]);
  });

  it("keeps the entry when Garmin fails for another reason", async () => {
    const gw = fakeGateway({
      unschedule: vi.fn(async () => {
        throw new GarminHttpError("DELETE", "/x", 500);
      }),
    });
    const store = memoryStore({}, { r1: [{ scheduleId: "s1", date: "2026-05-04" }] });
    expect((await unscheduleRoutine(gw, store, "r1", "2026-05-04")).status).toBe("error");
    expect(store.booked.r1).toHaveLength(1);
  });

  it("cannot remove an entry Garmin gave no id for, and says so", async () => {
    const gw = fakeGateway();
    const store = memoryStore({}, { r1: [{ scheduleId: null, date: "2026-05-04" }] });
    const out = await unscheduleRoutine(gw, store, "r1", "2026-05-04");
    expect(out.status).toBe("error");
    expect(out.error).toMatch(/no id/);
    expect(gw.unschedule).not.toHaveBeenCalled();
  });
});

describe("removing a routine (#733)", () => {
  const sent = () => ({ r1: { garminWorkoutId: "77", status: "success" as RoutineStatus, contentHash: HASH } });

  it("deletes its workout and forgets it and its dates", async () => {
    const gw = fakeGateway();
    const store = memoryStore(sent(), { r1: [{ scheduleId: "s1", date: "2026-05-04" }] });
    expect(await removeRoutine(gw, store, "r1")).toEqual({ status: "removed", error: null });
    expect(gw.order).toEqual(["delete 77"]);
    expect(store.rows.r1).toBeUndefined();
    expect(store.booked.r1).toBeUndefined();
  });

  it("forgets it when Garmin no longer has the workout", async () => {
    const gw = fakeGateway({ deleteWorkout: vi.fn(async () => "gone" as const) });
    const store = memoryStore(sent());
    expect((await removeRoutine(gw, store, "r1")).status).toBe("removed");
    expect(store.rows.r1).toBeUndefined();
  });

  it("keeps everything when the delete fails for another reason", async () => {
    const gw = fakeGateway({
      deleteWorkout: vi.fn(async () => {
        throw new GarminHttpError("DELETE", "/x", 500);
      }),
    });
    const store = memoryStore(sent(), { r1: [{ scheduleId: "s1", date: "2026-05-04" }] });
    expect((await removeRoutine(gw, store, "r1")).status).toBe("error");
    expect(store.rows.r1).toBeDefined();
    expect(store.booked.r1).toHaveLength(1);
  });
});
