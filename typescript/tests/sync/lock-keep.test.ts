/**
 * A long run keeps its lock, and the app_cache lock store (#832).
 *
 * The lock goes stale after 5 minutes whoever holds it, and a full sync can
 * take longer, so a live run must be able to renew it. A crashed or hung run
 * must still lose it, which is what the cap on the heartbeat is for.
 */
import { describe, expect, it, vi } from "vitest";
import {
  acquireSyncLock,
  appCacheLockBackend,
  createMemoryLockBackend,
  LOCK_ROW_PREFIX,
  withSyncLock,
  type LockBackend,
  type TaggedSql,
} from "../../src/sync/lock";

const MIN = 60_000;

function clock(start = 0) {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v) };
}

describe("renewing a lock", () => {
  it("keeps a renewed holder from being taken over", async () => {
    const backend = createMemoryLockBackend();
    const c = clock();
    const first = await acquireSyncLock({ backend, now: c.now });
    c.set(4 * MIN);
    expect(await first!.renew()).toBe(true);
    c.set(6 * MIN);
    expect(await acquireSyncLock({ backend, now: c.now })).toBeNull();
    c.set(9 * MIN + 1);
    expect(await acquireSyncLock({ backend, now: c.now })).not.toBeNull();
  });

  it("answers false once the lock was taken over or released", async () => {
    const backend = createMemoryLockBackend();
    const c = clock();
    const first = await acquireSyncLock({ backend, now: c.now });
    c.set(6 * MIN);
    const second = await acquireSyncLock({ backend, now: c.now });
    expect(second).not.toBeNull();
    expect(await first!.renew()).toBe(false);
    await second!.release();
    expect(await second!.renew()).toBe(false);
  });

  it("never renews once released, whatever the backend answers", async () => {
    const renew = vi.fn(async () => true);
    const always: LockBackend = { acquire: async () => "t", release: async () => {}, renew };
    const handle = await acquireSyncLock({ backend: always });
    expect(await handle!.renew()).toBe(true);
    await handle!.release();
    expect(await handle!.renew()).toBe(false);
    expect(renew).toHaveBeenCalledTimes(1);
  });

  it("answers false on a backend that cannot renew", async () => {
    const plain: LockBackend = { acquire: async () => "t", release: async () => {} };
    const handle = await acquireSyncLock({ backend: plain });
    expect(await handle!.renew()).toBe(false);
  });
});

/** Timers run by hand: `fire()` runs every due callback once. */
function manualTimers() {
  const pending: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
  return {
    schedule: (fn: () => void, ms: number) => {
      const t = { fn, ms, cancelled: false };
      pending.push(t);
      return { cancel: () => (t.cancelled = true) };
    },
    async fire() {
      const due = pending.splice(0).filter((t) => !t.cancelled);
      for (const t of due) t.fn();
      // Let the renew promise and its follow-up schedule settle.
      for (let i = 0; i < 5; i++) await Promise.resolve();
      return due.map((t) => t.ms);
    },
    get live() {
      return pending.filter((t) => !t.cancelled).length;
    },
  };
}

describe("withSyncLock with maxHoldMs", () => {
  it("renews three times per stale period while the work runs, up to the cap", async () => {
    const backend = createMemoryLockBackend();
    const renew = vi.spyOn(backend, "renew" as never) as unknown as ReturnType<typeof vi.fn>;
    const c = clock();
    const timers = manualTimers();
    let finish!: () => void;
    const work = new Promise<void>((r) => (finish = r));
    const run = withSyncLock(() => work.then(() => "done"), {
      backend,
      now: c.now,
      maxHoldMs: 12 * MIN,
      schedule: timers.schedule,
    });
    await Promise.resolve();
    await Promise.resolve();

    c.set(100_000);
    expect(await timers.fire()).toEqual([100_000]);
    c.set(4 * MIN);
    await timers.fire();
    c.set(11 * MIN);
    await timers.fire();
    expect(renew).toHaveBeenCalledTimes(3);
    // Past the cap the heartbeat stops, so a hung run can still be taken over.
    c.set(13 * MIN);
    await timers.fire();
    expect(renew).toHaveBeenCalledTimes(3);
    expect(timers.live).toBe(0);
    c.set(16 * MIN + 1);
    expect(await acquireSyncLock({ backend, now: c.now })).not.toBeNull();

    finish();
    expect(await run).toEqual({ ran: true, value: "done" });
  });

  it("stops the heartbeat and releases when the work ends or throws", async () => {
    const backend = createMemoryLockBackend();
    const timers = manualTimers();
    await expect(
      withSyncLock(async () => {
        throw new Error("boom");
      }, { backend, maxHoldMs: 30 * MIN, schedule: timers.schedule }),
    ).rejects.toThrow("boom");
    expect(timers.live).toBe(0);
    expect(await acquireSyncLock({ backend })).not.toBeNull();
  });

  it("does not renew without maxHoldMs, as before", async () => {
    const timers = manualTimers();
    let finish!: () => void;
    let scheduledWhileRunning = -1;
    const run = withSyncLock(
      () =>
        new Promise<number>((r) => {
          finish = () => r(1);
        }),
      { backend: createMemoryLockBackend(), schedule: timers.schedule },
    );
    await Promise.resolve();
    await Promise.resolve();
    scheduledWhileRunning = timers.live;
    finish();
    await run;
    expect(scheduledWhileRunning).toBe(0);
  });

  it("keeps beating after a renew that throws", async () => {
    const backend = createMemoryLockBackend();
    let calls = 0;
    backend.renew = async () => {
      calls += 1;
      if (calls === 1) throw new Error("database away");
      return true;
    };
    const timers = manualTimers();
    let finish!: () => void;
    const run = withSyncLock(() => new Promise<void>((r) => (finish = r)), {
      backend,
      maxHoldMs: 30 * MIN,
      schedule: timers.schedule,
    });
    await Promise.resolve();
    await Promise.resolve();
    await timers.fire();
    await timers.fire();
    expect(calls).toBe(2);
    finish();
    await run;
  });
});

/**
 * `app_cache` in memory, answering the three statements the store sends with
 * the rules Postgres applies to them.
 */
function fakeAppCache() {
  const rows = new Map<string, { token?: string; takenAt?: number }>();
  const sql: TaggedSql = async (strings, ...v) => {
    const text = strings.join("?").replace(/\s+/g, " ").trim();
    if (text.startsWith("INSERT INTO app_cache")) {
      const [key, value, cutoff] = v as [string, string, number];
      const current = rows.get(key);
      const replace = !current || current.token == null || (current.takenAt ?? 0) <= cutoff;
      if (!replace) return [];
      const next = JSON.parse(value);
      rows.set(key, next);
      return [{ token: next.token }];
    }
    if (text.startsWith("DELETE FROM app_cache")) {
      const [key, token] = v as [string, string];
      if (rows.get(key)?.token === token) rows.delete(key);
      return [];
    }
    if (text.startsWith("UPDATE app_cache")) {
      const [now, key, token] = v as [number, string, string];
      const current = rows.get(key);
      if (current?.token !== token) return [];
      current.takenAt = now;
      return [{ key }];
    }
    throw new Error(`unexpected statement: ${text}`);
  };
  return { sql, rows };
}

describe("appCacheLockBackend", () => {
  it("keeps the lock under the web app's key and refuses a second holder", async () => {
    const db = fakeAppCache();
    const backend = appCacheLockBackend(db.sql);
    const c = clock(1_000);
    const first = await acquireSyncLock({ backend, now: c.now });
    expect(first).not.toBeNull();
    expect([...db.rows.keys()]).toEqual([`${LOCK_ROW_PREFIX}sync`]);
    expect(await acquireSyncLock({ backend, now: c.now })).toBeNull();
  });

  it("takes over a stale lock, and the old holder can neither release nor renew it", async () => {
    const db = fakeAppCache();
    const backend = appCacheLockBackend(db.sql);
    const c = clock(1_000);
    const first = await acquireSyncLock({ backend, now: c.now });
    c.set(1_000 + 5 * MIN);
    const second = await acquireSyncLock({ backend, now: c.now });
    expect(second).not.toBeNull();
    expect(await first!.renew()).toBe(false);
    await first!.release();
    expect(db.rows.get(`${LOCK_ROW_PREFIX}sync`)?.token).toBe(second!.token);
  });

  it("never takes over when the stale period is 0", async () => {
    const db = fakeAppCache();
    const backend = appCacheLockBackend(db.sql);
    const c = clock(1_000);
    await acquireSyncLock({ backend, now: c.now, staleAfterMs: 0 });
    c.set(1_000 + 600 * MIN);
    expect(await acquireSyncLock({ backend, now: c.now, staleAfterMs: 0 })).toBeNull();
  });

  it("renews the holder's mark, so the lock stays fresh", async () => {
    const db = fakeAppCache();
    const backend = appCacheLockBackend(db.sql);
    const c = clock(1_000);
    const first = await acquireSyncLock({ backend, now: c.now });
    c.set(1_000 + 4 * MIN);
    expect(await first!.renew()).toBe(true);
    c.set(1_000 + 6 * MIN);
    expect(await acquireSyncLock({ backend, now: c.now })).toBeNull();
    await first!.release();
    expect(db.rows.size).toBe(0);
  });

  it("takes a row the web app's older store left without a token", async () => {
    const db = fakeAppCache();
    db.rows.set(`${LOCK_ROW_PREFIX}sync`, {});
    const backend = appCacheLockBackend(db.sql);
    expect(await acquireSyncLock({ backend, now: () => 5 })).not.toBeNull();
  });
});

describe("a lock that cannot be released (#836)", () => {
  function failingRelease(): LockBackend {
    const base = createMemoryLockBackend();
    return { ...base, release: async () => { throw new Error("connection reset"); } };
  }

  it("returns the work's result, and reports the release on its own", async () => {
    const errors: unknown[] = [];
    const run = await withSyncLock(async () => 42, { backend: failingRelease(), onReleaseError: (e) => errors.push(e) });
    expect(run).toEqual({ ran: true, value: 42 });
    expect(errors.map((e) => (e as Error).message)).toEqual(["connection reset"]);
  });

  it("keeps the work's own error rather than the release's", async () => {
    const errors: unknown[] = [];
    const run = withSyncLock(async () => { throw new Error("Garmin 503"); }, {
      backend: failingRelease(),
      onReleaseError: (e) => errors.push(e),
    });
    await expect(run).rejects.toThrow("Garmin 503");
    expect(errors).toHaveLength(1);
  });

  it("warns by default", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await withSyncLock(async () => "done", { backend: failingRelease() })).toEqual({ ran: true, value: "done" });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("connection reset"));
    } finally {
      warn.mockRestore();
    }
  });
});
