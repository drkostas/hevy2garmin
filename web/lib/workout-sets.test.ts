import { describe, it, expect, vi } from "vitest";
import { keptWorkout, rememberList } from "./workout-sets";
import type { Sql } from "./pending-store";

describe("keptWorkout (#918)", () => {
  it("reads a time without a zone as UTC, the way the sync does", () => {
    expect(keptWorkout({ id: "a", start_time: "2026-05-04T17:00:00" })?.start_time).toBe("2026-05-04T17:00:00.000Z");
    expect(keptWorkout({ id: "a", start_time: "2026-05-04T19:00:00+02:00" })?.start_time).toBe("2026-05-04T17:00:00.000Z");
  });

  it("answers null for what it cannot read, and never makes a number up", () => {
    const w = keptWorkout({ id: 7, start_time: "soon", exercises: [{ title: "Squat", sets: [{ weight_kg: "80" }, null] }, "x"] });
    expect(w).toMatchObject({ hevy_id: "7", title: null, start_time: null, hevy_updated_at: null });
    expect(w?.exercises).toEqual([
      {
        title: "Squat", exercise_template_id: null, superset_id: null,
        sets: [{ type: null, weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, rpe: null }],
      },
    ]);
  });

  it("has no row for a workout without an id", () => {
    expect(keptWorkout({ title: "Legs" })).toBeNull();
  });
});

describe("rememberList (#918)", () => {
  it("never fails the sync that read the list", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const down = (async () => {
      throw new Error("the database is away");
    }) as unknown as Sql;
    await expect(rememberList(down, [{ id: "a" }], { readSince: new Date(), wholeHistory: true })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("the database is away"));
    warn.mockRestore();
  });
});
