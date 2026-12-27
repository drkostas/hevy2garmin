import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { didSport, recentSessions, untilText } from "./sport-sessions";

it("knows the sports for the legs, and one form of a time", () => {
  expect(["running", "treadmill_running", "kiteboarding_v2", "yoga", "strength_training"].map(didSport)).toEqual(["ran", "ran", "went kitesurfing", undefined, undefined]);
  expect(untilText("2026-03-21T06:40:00Z", "Europe/Rome")).toBe("21 Mar at 07:40");
});

it("knows no sessions without an address", async () => expect(await recentSessions("")).toEqual([]));

/** The view has a fixed name, so the test needs a database where nothing else uses the schema gym_planner. */
const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("the view with the sessions", () => {
  const db = url ? postgres(url, { onnotice: () => {} }) : null!;
  beforeAll(async () => {
    await db`CREATE SCHEMA gym_planner`;
    await db.unsafe(`CREATE VIEW gym_planner.sport_sessions AS SELECT * FROM (VALUES
      (3::bigint, 'strength_training', '2026-03-20T06:00Z'::timestamptz, 3000::numeric), (2, 'running', '2026-03-19T06:00Z', 1800.5), (1, 'running', '2026-03-18T06:00Z', NULL)) v (activity_id, sport, started_at, seconds)`);
  });
  afterAll(async () => { await db`DROP SCHEMA IF EXISTS gym_planner CASCADE`; await db.end(); });

  it("gives the runs with their end, and says when they cannot be read", async () => {
    expect(await recentSessions(url)).toEqual([{ sport: "running", start: "2026-03-19T06:00:00.000Z", end: "2026-03-19T06:30:00.500Z" }]);
    await db`DROP SCHEMA gym_planner CASCADE`;
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await recentSessions(url)).toBeNull();
    expect(said.mock.calls[0]![0]).toMatch(/: 42P01$/); // the code of a view that is not there, and no address
  });
});
