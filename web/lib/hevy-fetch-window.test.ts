import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * With a sync start date, the Hevy fetch stops paging once a whole page is
 * older than the date, instead of walking the full history on every call.
 *
 * Hevy serves 10 workouts a page and the client pauses a second after each
 * call, so a history of ~480 workouts made every candidates view take about a
 * minute, long enough that the dashboard looked empty.
 */

type W = { id: string; start_time?: unknown };

const h = vi.hoisted(() => ({
  pages: [] as W[][],
  getWorkouts: vi.fn(),
  getAllWorkouts: vi.fn(async () => [] as unknown[]),
}));

vi.mock("hevy2garmin", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    HevyClient: class {
      getWorkouts = h.getWorkouts;
      getAllWorkouts = h.getAllWorkouts;
    },
  };
});
vi.mock("./db", () => ({
  getDb: () => {
    const tag = ((strings: TemplateStringsArray) => {
      if (strings.join("?").includes("SELECT credentials")) {
        return Promise.resolve([{ credentials: { api_key: "k" } }]);
      }
      return Promise.resolve([]);
    }) as never;
    return tag;
  },
}));

import { fetchAllWorkouts, pageIsBefore } from "./hevy-sync";

const START = new Date("2026-12-07T00:00:00.000Z");
const w = (id: string, day: string): W => ({ id, start_time: `${day}T12:00:00Z` });

beforeEach(() => {
  h.pages = [];
  h.getWorkouts.mockReset();
  h.getWorkouts.mockImplementation(async (page: number) => ({
    workouts: h.pages[page - 1] ?? [],
    page_count: h.pages.length,
  }));
  h.getAllWorkouts.mockReset();
  h.getAllWorkouts.mockResolvedValue([{ id: "everything" }]);
});

describe("fetchAllWorkouts with a start date", () => {
  it("stops at the first page that is entirely before the date", async () => {
    h.pages = [
      [w("a", "2026-12-09"), w("b", "2026-12-07"), w("c", "2026-12-01")],
      [w("d", "2026-11-30"), w("e", "2026-11-20")],
      [w("f", "2026-10-01")],
    ];
    const got = await fetchAllWorkouts("k", { stopBefore: START });
    expect(h.getWorkouts).toHaveBeenCalledTimes(2);
    // The boundary page's older workouts come back; the caller's window filter drops them.
    expect(got.map((x) => x.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("reads every page when the whole history is inside the window", async () => {
    h.pages = [[w("a", "2026-12-09")], [w("b", "2026-12-08")]];
    const got = await fetchAllWorkouts("k", { stopBefore: START });
    expect(h.getWorkouts).toHaveBeenCalledTimes(2);
    expect(got.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("keeps paging when a page is not newest-first, so nothing is hidden", async () => {
    h.pages = [[w("a", "2026-11-01"), w("b", "2026-11-05")], [w("c", "2026-12-09")]];
    const got = await fetchAllWorkouts("k", { stopBefore: START });
    expect(got.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps paging past a workout with no readable start time", async () => {
    h.pages = [[{ id: "a", start_time: null }, w("b", "2026-11-01")], [w("c", "2026-10-01")]];
    const got = await fetchAllWorkouts("k", { stopBefore: START });
    expect(got.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("walks the full history without a date, as before", async () => {
    expect(await fetchAllWorkouts("k")).toEqual([{ id: "everything" }]);
    expect(await fetchAllWorkouts("k", { stopBefore: null })).toEqual([{ id: "everything" }]);
    expect(h.getWorkouts).not.toHaveBeenCalled();
  });
});

describe("pageIsBefore", () => {
  it("is true for an empty page, which ends paging anyway", () => {
    expect(pageIsBefore([], START)).toBe(true);
  });

  it("is false when any workout is on or after the date", () => {
    expect(pageIsBefore([w("a", "2026-12-07"), w("b", "2026-12-01")] as never, START)).toBe(false);
  });
});
