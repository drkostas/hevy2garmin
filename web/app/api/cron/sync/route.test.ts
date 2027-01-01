import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const syncOneWorkout = vi.fn();
vi.mock("@/lib/sync-one", () => ({ syncOneWorkout: (...a: unknown[]) => syncOneWorkout(...a) }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
// The cron run now takes the sync lock, so a scheduled tick and a user
// pressing Sync cannot walk the same backlog at once (#604). Stubbed to
// "nothing in the way" here.
vi.mock("@/lib/sync-lock-store", () => ({ postgresLockBackend: () => ({}) }));
vi.mock("hevy2garmin", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  acquireSyncLock: async () => ({ key: "sync", token: "t", release: async () => {} }),
}));

const later = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: (work: () => unknown) => void later.push(work) }));
const pushAfterWorkout = vi.hoisted(() => vi.fn());
vi.mock("@/lib/gym-plan", () => ({ pushAfterWorkout }));

import { GET } from "./route";

function req(headers: Record<string, string> = {}): Request {
  return new Request("http://h/api/cron/sync", { method: "GET", headers });
}

beforeEach(() => {
  later.length = 0;
  vi.clearAllMocks();
  delete process.env.CRON_SECRET;
  delete process.env.GITHUB_PAT;
  delete process.env.GITHUB_REPO;
});
afterEach(() => vi.unstubAllGlobals());

describe("GET /api/cron/sync", () => {
  it("no CRON_SECRET configured → 401", async () => {
    const res = await GET(req({ authorization: "Bearer whatever" }));
    expect(res.status).toBe(401);
    expect(syncOneWorkout).not.toHaveBeenCalled();
  });

  it("wrong Bearer → 401", async () => {
    process.env.CRON_SECRET = "s3cret";
    const res = await GET(req({ authorization: "Bearer nope" }));
    expect(res.status).toBe(401);
    expect(later).toEqual([]);
  });

  it("a saved GitHub token changes nothing, the sync runs here", async () => {
    process.env.CRON_SECRET = "s3cret";
    process.env.GITHUB_PAT = "pat";
    process.env.GITHUB_REPO = "drkostas/hevy2garmin";
    const fetchMock = vi.fn(async (..._a: unknown[]) => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    syncOneWorkout.mockResolvedValueOnce({ status: "none" });
    const res = await GET(req({ authorization: "Bearer s3cret" }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.mode).toBe("inline");
    expect(syncOneWorkout).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(later).toEqual([pushAfterWorkout]);
  });

  it("correct Bearer + no PAT → inline loop until none, counts synced", async () => {
    process.env.CRON_SECRET = "s3cret";
    syncOneWorkout
      .mockResolvedValueOnce({ status: "synced" })
      .mockResolvedValueOnce({ status: "skipped" })
      .mockResolvedValueOnce({ status: "none" });
    const res = await GET(req({ authorization: "Bearer s3cret" }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.mode).toBe("inline");
    expect(json.ran).toBe(2);
    expect(json.synced).toBe(1);
    // Unattended, so it waits out the grace period rather than beating the
    // watch's own activity to Garmin.
    expect(syncOneWorkout).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ dryRun: false, respectGrace: true }));
  });

  it("stops when a deferred workout comes back, instead of repeating it up to the cap", async () => {
    process.env.CRON_SECRET = "s3cret";
    // Inside the grace period the engine defers the newest workout and picks it again next call.
    const deferred = { status: "deferred", workout: { hevy_id: "w-new" } };
    syncOneWorkout.mockResolvedValue(deferred);
    const res = await GET(req({ authorization: "Bearer s3cret" }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ran).toBe(1);
    expect(syncOneWorkout).toHaveBeenCalledTimes(2);
  });

  it("keeps going while each call hands back a different workout", async () => {
    process.env.CRON_SECRET = "s3cret";
    syncOneWorkout
      .mockResolvedValueOnce({ status: "synced", workout: { hevy_id: "a" } })
      .mockResolvedValueOnce({ status: "failed", workout: { hevy_id: "b" } })
      .mockResolvedValueOnce({ status: "synced", workout: { hevy_id: "c" } })
      .mockResolvedValueOnce({ status: "none" });
    const json = await (await GET(req({ authorization: "Bearer s3cret" }))).json();
    expect(json.ran).toBe(3);
    expect(json.synced).toBe(2);
  });

  it("goes on behind a workout that waits for the watch", async () => {
    process.env.CRON_SECRET = "s3cret";
    // As the engine does: the first workout that the run does not ask to pass over.
    syncOneWorkout.mockImplementation(async (_sql: unknown, o: { skipHevyIds: ReadonlySet<string> }) => {
      if (!o.skipHevyIds.has("new")) return { status: "deferred", dedupDecision: "waiting_for_watch", workout: { hevy_id: "new" } };
      if (!o.skipHevyIds.has("old")) return { status: "synced", workout: { hevy_id: "old" } };
      return { status: "none" };
    });
    const json = await (await GET(req({ authorization: "Bearer s3cret" }))).json();
    expect(json.ran).toBe(2);
    expect(json.synced).toBe(1);
  });
});
