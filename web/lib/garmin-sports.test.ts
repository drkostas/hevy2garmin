import { afterEach, expect, it, vi } from "vitest";
import { garminSessions, sessionsFrom } from "./garmin-sports";

const run = { activityType: { typeKey: "trail_running" }, startTimeGMT: "2026-03-20 06:30:00", duration: 1800, activityName: "Invented" };
const session = { sport: "trail_running", start: "2026-03-20T06:30:00.000Z", end: "2026-03-20T07:00:00.000Z" };

/** A stand-in for the database with one kept value and one connection. */
function database(kept: unknown, connected = true) {
  const saved: unknown[] = [];
  const sql = Object.assign(async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const q = parts.join("?");
    if (q.includes("INSERT")) { saved.push(values[1]); return []; }
    if (q.includes("platform_credentials")) return connected ? [{}] : [];
    return kept ? [{ value: kept }] : [];
  }, { json: (x: unknown) => x });
  return { sql: sql as never, saved };
}
const garmin = (answer: unknown) => { const connectapi = vi.fn(async () => { if (answer instanceof Error) throw answer; return answer; }); return { connectapi, client: async () => ({ connectapi }) as never }; };
afterEach(() => vi.restoreAllMocks());

it("keeps the sport, the start and the length of what tires the legs, and nothing else", () => {
  expect(sessionsFrom([run, { ...run, activityType: { typeKey: "strength_training" } }, { ...run, duration: 0 }, { ...run, startTimeGMT: undefined }, {}])).toEqual([session]);
});

it("asks Garmin once an hour", async () => {
  const now = Date.parse("2026-03-20T10:00:00Z"), fresh = database({ at: now - 50 * 60_000, sessions: [session] }), old = database({ at: now - 70 * 60_000, sessions: [] }), g = garmin([run]);
  expect(await garminSessions(fresh.sql, g.client, now)).toEqual([session]);
  expect(g.connectapi).not.toHaveBeenCalled();
  expect(await garminSessions(old.sql, g.client, now)).toEqual([session]);
  expect(old.saved).toEqual([{ at: now, sessions: [session] }]);
});

it("knows no runs without a Garmin account, and says so when Garmin does not answer", async () => {
  const now = Date.parse("2026-03-21T10:00:00Z"), g = garmin([run]), broken = garmin(new Error("a text with a secret")), log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await garminSessions(database(null, false).sql, g.client, now)).toEqual([]);
  expect(g.connectapi).not.toHaveBeenCalled();
  expect(await garminSessions(database(null).sql, broken.client, now)).toBeNull();
  expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
  expect(await garminSessions(database(null).sql, g.client, now + 60_000)).toBeNull(); // it waits ten minutes
  expect(await garminSessions(database(null).sql, g.client, now + 11 * 60_000)).toEqual([session]);
});
