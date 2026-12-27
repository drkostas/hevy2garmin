import { describe, it, expect, vi, afterEach } from "vitest";
import {
  agoIso,
  demoDashboard,
  demoStatus,
  demoDrawn,
  demoPlanned,
  demoCounts,
  demoRoutines,
  demoMappings,
  demoSettings,
  demoSetup,
} from "./demo-data";

const DAY = 86_400_000;

describe("agoIso", () => {
  it("returns a timestamp the given number of days before now", () => {
    const delta = Date.now() - new Date(agoIso(3)).getTime();
    expect(delta).toBeGreaterThan(3 * DAY - 60_000);
    expect(delta).toBeLessThan(3 * DAY + 60_000);
  });
});

describe("demo data reads as current whenever it is read", () => {
  it("the newest dashboard workout is within two days of now", () => {
    const d = demoDashboard();
    const newest = Math.min(
      ...d.recent.map((r) => Date.now() - new Date(r.synced_at!).getTime()),
    );
    expect(newest).toBeLessThan(2 * DAY);
  });

  it("dashboard counts match the seed and the week is never empty", () => {
    const d = demoDashboard();
    expect(d.totalSynced).toBe(25);
    expect(d.syncedThisWeek).toBe(6);
    expect(d.recent).toHaveLength(10);
    expect(d.syncLog).toHaveLength(10);
    expect(d.hevyConnected).toBe(true);
    expect(d.garminConnected).toBe(true);
  });

  it("the dashboard's sync log is the ten newest runs, newest on top (#891)", () => {
    const log = demoDashboard().syncLog;
    const ages = log.map((e) => Date.now() - new Date(e.time!).getTime());
    // The newest sample run is one day back. A list that starts weeks back holds the oldest runs.
    expect(ages[0]).toBeLessThan(2 * DAY);
    expect(ages).toEqual([...ages].sort((a, b) => a - b));
    // Like rows of a real table, a later run has a higher id.
    const ids = log.map((e) => e.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
  });

  it("status holds 8 recent and a non-zero week", () => {
    const s = demoStatus();
    expect(s.recent).toHaveLength(8);
    expect(s.totalSynced).toBe(25);
    expect(s.syncedThisWeek).toBeGreaterThan(0);
  });

  it("the drawn workouts are all 25, newest first, on Garmin and with their sets", () => {
    const all = demoDrawn();
    expect(all).toHaveLength(25);
    const times = all.map((w) => new Date(w.when!).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(all.every((w) => w.kind === "terminal" && w.state === "garmin")).toBe(true);
    expect(all.every((w) => w.exercises.length > 0 && w.exercises.every((x) => x.sets.length > 0))).toBe(true);
    expect(demoCounts().onGarmin).toBe(25);
  });

  it("the planned workouts are ahead, soonest first", () => {
    const days = demoPlanned().map((w) => w.day);
    expect(days.length).toBeGreaterThan(0);
    expect(days).toEqual([...days].sort());
    expect(days[0] > new Date().toISOString().slice(0, 10)).toBe(true);
  });

  it("routines are five synced rows, two with a date that is still ahead", () => {
    const r = demoRoutines();
    expect(r.dbConfigured).toBe(true);
    expect(r.total).toBe(5);
    expect(r.rows).toHaveLength(5);
    expect(r.scheduled).toBe(2);
    const dates = r.rows.flatMap((row) => row.schedules.map((s) => s.date));
    expect(dates).toHaveLength(2);
    const today = new Date().toISOString().slice(0, 10);
    expect(dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d > today)).toBe(true);
    const times = r.rows.map((row) => new Date(row.synced_at!).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("mappings are the five custom rows, sorted by name", () => {
    const m = demoMappings();
    expect(m).toHaveLength(5);
    expect(m[0].hevy_name).toBe("Cable Lateral Raise");
  });

  it("settings shows both platforms active with config", () => {
    const s = demoSettings();
    expect(s.platforms.map((p) => p.platform)).toEqual(["garmin", "hevy"]);
    expect(s.platforms.every((p) => p.status === "active")).toBe(true);
    expect(s.config.length).toBeGreaterThanOrEqual(4);
    expect(s.syncedCount).toBe(25);
  });

  it("setup reads as connected", () => {
    const s = demoSetup();
    expect(s.hevy.connected).toBe(true);
    expect(s.garmin.connected).toBe(true);
  });
});

describe("one call reads the clock once (#877)", () => {
  // A clock that moves one millisecond forward on every read, which a real one does between
  // two rows now and then. NOW() in the seed SQL is one moment for the whole statement.
  const tickingClock = () => {
    let t = 1_800_000_000_000;
    return vi.spyOn(Date, "now").mockImplementation(() => t++);
  };
  const builders = { demoDashboard, demoStatus, demoDrawn, demoPlanned, demoRoutines, demoSettings, demoSetup };

  afterEach(() => vi.restoreAllMocks());

  for (const [name, build] of Object.entries(builders)) {
    it(`${name} makes every date from one reading`, () => {
      const now = tickingClock();
      build();
      expect(now).toHaveBeenCalledTimes(1);
    });
  }

  it("routines stay newest first, and two synced the same number of days ago share a time", () => {
    tickingClock();
    const times = demoRoutines().rows.map((row) => new Date(row.synced_at!).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(times[3]).toBe(times[4]);
  });
});

describe("the sample dates move with the day (#871)", () => {
  afterEach(() => void vi.useRealTimers());

  it("a page built a week later shows every date a week later", () => {
    const read = () => ({ dashboard: demoDashboard(), drawn: demoDrawn(), planned: demoPlanned(), routines: demoRoutines() });
    const dates = (v: unknown) => (JSON.stringify(v).match(/\d{4}-\d{2}-\d{2}/g) ?? []).map((d) => Date.parse(d));
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-02T12:00:00Z"));
    const before = dates(read());
    vi.setSystemTime(new Date("2026-03-09T12:00:00Z"));
    const after = dates(read());
    expect(before.length).toBeGreaterThan(50);
    expect(after.map((d, i) => (d - before[i]) / DAY)).toEqual(before.map(() => 7));
  });
});
