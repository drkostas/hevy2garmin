import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Safety + behaviour tests for POST /api/sync (batch).
 *
 * The engine, auth and cookies are all mocked, so no network/DB/Garmin is
 * touched. We assert the dry-run/auth gate, and the inline loop's aggregation,
 * cap and time limit.
 */

const syncOneWorkout = vi.fn();
vi.mock("@/lib/sync-one", () => ({
  syncOneWorkout: (...a: unknown[]) => syncOneWorkout(...a),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
// The batch now takes the sync lock and scans for duplicates afterwards. Both
// are wiring this file does not exercise, so they are stubbed to their
// "nothing in the way, nothing found" answers (#604, #608).
vi.mock("@/lib/sync-lock-store", () => ({ postgresLockBackend: () => ({}) }));
vi.mock("hevy2garmin", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  acquireSyncLock: async () => ({ key: "sync", token: "t", release: async () => {} }),
}));
vi.mock("@/lib/garmin-activities", () => ({
  detectDuplicates: async () => [],
  garminClient: async () => ({}),
}));
vi.mock("@/lib/hevy-sync", () => ({ getHevyClient: async () => ({ getAllWorkouts: async () => [] }) }));

const authEnabled = vi.fn();
const verifySession = vi.fn();
vi.mock("@/lib/auth", () => ({
  authEnabled: (...a: unknown[]) => authEnabled(...a),
  verifySession: (...a: unknown[]) => verifySession(...a),
  SESSION_COOKIE: "h2g_session",
}));

const cookieGet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (...a: unknown[]) => cookieGet(...a) }),
}));

import { POST } from "./route";

function req(url: string, body: unknown = {}, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const DRY = { status: "dry_run", dryRun: true, remaining: 4, wouldUpload: true, dedupDecision: "would_upload" };

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.CRON_SECRET;
  delete process.env.GITHUB_PAT;
  delete process.env.GITHUB_REPO;
  authEnabled.mockReturnValue(true);
  verifySession.mockReturnValue(false);
  cookieGet.mockReturnValue(undefined);
  syncOneWorkout.mockResolvedValue(DRY);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/sync — batch", () => {
  it("no live → dry-run preview with the candidate count", async () => {
    const res = await POST(req("http://h/api/sync", {}));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.dryRun).toBe(true);
    expect(json.mode).toBe("preview");
    expect(json.candidates).toBe(4);
    expect(syncOneWorkout).toHaveBeenCalledWith(expect.anything(), { dryRun: true });
  });

  it("live but unauthorized → 401, engine never called", async () => {
    const res = await POST(req("http://h/api/sync", { live: 1 }));
    expect(res.status).toBe(401);
    expect(syncOneWorkout).not.toHaveBeenCalled();
  });

  it("a saved GitHub token changes nothing, the sync runs here", async () => {
    authEnabled.mockReturnValue(false); // authorized
    process.env.GITHUB_PAT = "pat";
    process.env.GITHUB_REPO = "drkostas/hevy2garmin";
    const fetchMock = vi.fn(async (..._a: unknown[]) => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    syncOneWorkout.mockResolvedValueOnce({ status: "none", remaining: 0 });
    const res = await POST(req("http://h/api/sync?live=1", {}));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ mode: "inline", more: false });
    expect(syncOneWorkout).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("on Vercel it starts no further workout after 200 seconds and says that some still wait", async () => {
    authEnabled.mockReturnValue(false);
    vi.stubEnv("VERCEL", "1");
    let now = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    let n = 0;
    syncOneWorkout.mockImplementation(async () => {
      now += 90_000;
      n += 1;
      return { status: "synced", remaining: 9 - n, workout: { hevy_id: `w${n}` } };
    });
    const json = await (await POST(req("http://h/api/sync?live=1", {}))).json();
    clock.mockRestore();
    vi.unstubAllEnvs();
    expect(json).toMatchObject({ totalSynced: 3, more: true });
  });

  it("live + authorized + no PAT → inline loop until 'none', aggregates", async () => {
    authEnabled.mockReturnValue(false); // authorized
    syncOneWorkout
      .mockResolvedValueOnce({ status: "synced", remaining: 1 })
      .mockResolvedValueOnce({ status: "synced", remaining: 0 })
      .mockResolvedValueOnce({ status: "none", remaining: 0 });
    const res = await POST(req("http://h/api/sync?live=1", {}));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.mode).toBe("inline");
    expect(json.ran).toBe(2);
    expect(json.totalSynced).toBe(2);
    expect(syncOneWorkout).toHaveBeenCalledTimes(3); // 2 synced + the terminating 'none'
    expect(syncOneWorkout).toHaveBeenCalledWith(expect.anything(), { dryRun: false });
  });

  it("inline loop stops on a hard error", async () => {
    authEnabled.mockReturnValue(false);
    syncOneWorkout
      .mockResolvedValueOnce({ status: "synced", remaining: 2 })
      .mockResolvedValueOnce({ status: "error", remaining: 1, error: "boom" });
    const res = await POST(req("http://h/api/sync?live=1", {}));
    const json = await res.json();
    expect(json.mode).toBe("inline");
    expect(json.totalSynced).toBe(1);
    expect(json.totalError).toBe(1);
    expect(syncOneWorkout).toHaveBeenCalledTimes(2); // stopped after the error
  });

  it("inline loop stops when a deferred workout comes back", async () => {
    authEnabled.mockReturnValue(false);
    syncOneWorkout
      .mockResolvedValueOnce({ status: "synced", remaining: 2, workout: { hevy_id: "a" } })
      .mockResolvedValue({ status: "deferred", remaining: 1, workout: { hevy_id: "b" } });
    const json = await (await POST(req("http://h/api/sync?live=1", {}))).json();
    expect(json.ran).toBe(2);
    expect(json.totalSynced).toBe(1);
    expect(syncOneWorkout).toHaveBeenCalledTimes(3); // a, b, and b again, which ends the run
  });

  it("invalid JSON → 400", async () => {
    const bad = new Request("http://h/api/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{nope",
    });
    const res = await POST(bad);
    expect(res.status).toBe(400);
    expect(syncOneWorkout).not.toHaveBeenCalled();
  });
});
