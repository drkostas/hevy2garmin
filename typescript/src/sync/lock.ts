/**
 * The sync lock: stop two runs working the same workouts at the same time.
 *
 * Ported from `acquire_sync_lock` / `release_sync_lock` in
 * `src/hevy2garmin/syncstate.py`, keeping the behaviour that matters:
 *
 *   - taking the lock never blocks. A second run gives up immediately rather
 *     than queueing, because a queued run would do the same work twice.
 *   - a lock held longer than the timeout is taken over. Without that, one
 *     crashed run would stop every later run for good.
 *
 * What is NOT ported is the mechanism. Python uses a `threading.Lock` held in
 * module state, which works because its dashboard is one long-lived process.
 * The TypeScript path runs on serverless request handlers, where each request
 * can be a fresh process, so a lock in memory would look like a lock while
 * guaranteeing nothing. So the lock is behind `LockBackend`: the built-in
 * backend is in-process, which is right for a CLI or a daemon, and a consumer
 * whose runs span processes supplies a backend backed by its own database.
 *
 * The other difference is deliberate. Python force-releases a stale lock, which
 * can release a lock a new run has since taken. Here every holder gets a token
 * and a release only removes the lock when the token still matches, so a run
 * that wakes up after being taken over cannot cut the new holder loose.
 */

/** Python's `_SYNC_LOCK_TIMEOUT`, 5 minutes, in milliseconds. */
export const SYNC_LOCK_TIMEOUT_MS = 300_000;

/** The default lock name. One name per thing being guarded. */
export const SYNC_LOCK_KEY = "sync";

/**
 * Where a lock actually lives.
 *
 * `acquire` returns a token when the caller won the lock and null when someone
 * else holds it. `release` must ignore a token that is no longer the holder's.
 */
export interface LockBackend {
  acquire(key: string, staleAfterMs: number, now: number): Promise<string | null>;
  release(key: string, token: string): Promise<void>;
  /**
   * Mark the lock as taken now, if `token` still holds it. Returns false when
   * the lock was lost. Optional: a backend without it cannot keep a long run's
   * lock fresh, so `withSyncLock` then leaves it to go stale as before.
   */
  renew?(key: string, token: string, now: number): Promise<boolean>;
}

let tokenCounter = 0;

/** A token unique to one acquisition. */
function newToken(): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  tokenCounter += 1;
  return `${Date.now().toString(36)}-${tokenCounter}-${rand}`;
}

/**
 * A lock held in this process's memory.
 *
 * Correct for a CLI run or a long-lived daemon, and worth nothing across
 * processes. A serverless consumer must pass its own durable backend.
 */
export function createMemoryLockBackend(): LockBackend {
  const held = new Map<string, { token: string; takenAt: number }>();
  return {
    async acquire(key, staleAfterMs, now) {
      const current = held.get(key);
      const stale = current != null && staleAfterMs > 0 && now - current.takenAt >= staleAfterMs;
      if (current && !stale) return null;
      const token = newToken();
      held.set(key, { token, takenAt: now });
      return token;
    },
    async release(key, token) {
      const current = held.get(key);
      if (current && current.token === token) held.delete(key);
    },
    async renew(key, token, now) {
      const current = held.get(key);
      if (!current || current.token !== token) return false;
      current.takenAt = now;
      return true;
    },
  };
}

/**
 * Any tagged-template SQL function: postgres.js's `sql`, Neon's, or a wrapper
 * over `pg`. Only the rows a statement returns are read.
 */
export type TaggedSql = (strings: TemplateStringsArray, ...values: any[]) => PromiseLike<readonly any[]>;

/** The `app_cache` key a lock is kept under, as the web app has always named it. */
export const LOCK_ROW_PREFIX = "sync_lock:";

/**
 * A lock kept in the `app_cache` table (key text primary key, value jsonb,
 * updated_at), which hevy2garmin's Postgres schema already has.
 *
 * Taking the lock is one statement: insert the row, or replace it only when
 * the holder's last mark is older than the stale cut-off. Two runs starting in
 * the same instant therefore cannot both win, which a read followed by a write
 * allows. Release and renew match on the token, so a run that was taken over
 * cannot touch the new holder's lock.
 */
export function appCacheLockBackend(sql: TaggedSql): LockBackend {
  return {
    async acquire(key, staleAfterMs, now) {
      const rowKey = LOCK_ROW_PREFIX + key;
      const token = newToken();
      const value = JSON.stringify({ token, takenAt: now });
      // Passed as text and cast in SQL. postgres.js types a bare `::jsonb` parameter as
      // jsonb and encodes the string a second time, which stores a JSON string, not an object.
      // With takeover off, no held lock is ever stale: the cut-off is before any mark.
      const cutoff = staleAfterMs > 0 ? now - staleAfterMs : -1;
      const rows = await sql`
        INSERT INTO app_cache (key, value, updated_at)
        VALUES (${rowKey}, ${value}::text::jsonb, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
        WHERE COALESCE((app_cache.value->>'takenAt')::bigint, 0) <= ${cutoff}
           OR app_cache.value->>'token' IS NULL
        RETURNING value->>'token' AS token`;
      return rows[0]?.token === token ? token : null;
    },
    async release(key, token) {
      await sql`DELETE FROM app_cache WHERE key = ${LOCK_ROW_PREFIX + key} AND value->>'token' = ${token}`;
    },
    async renew(key, token, now) {
      const rows = await sql`
        UPDATE app_cache SET value = jsonb_set(value, '{takenAt}', to_jsonb(${now}::bigint)), updated_at = NOW()
        WHERE key = ${LOCK_ROW_PREFIX + key} AND value->>'token' = ${token}
        RETURNING key`;
      return rows.length > 0;
    },
  };
}

/**
 * The backend used when a caller names none.
 *
 * Module-level on purpose, so every sync entry point in one process sees the
 * same lock. That is the same reason Python keeps its lock in module state.
 */
const processLockBackend = createMemoryLockBackend();

export interface SyncLockOptions {
  /** Which lock to take. Default `sync`. */
  key?: string;
  /** Where the lock lives. Default: this process's memory. */
  backend?: LockBackend;
  /** Take over a lock held at least this long. Default 5 minutes; 0 disables. */
  staleAfterMs?: number;
  /** Injectable clock, for tests. */
  now?: () => number;
}

/** A held lock. Releasing twice is safe and releasing a lost lock is a no-op. */
export interface SyncLockHandle {
  key: string;
  token: string;
  release(): Promise<void>;
  /** Mark the lock as taken now. False when it was lost or the backend cannot renew. */
  renew(): Promise<boolean>;
}

/**
 * Try to take the sync lock. Returns null when another run holds it.
 *
 * Never waits. A caller that gets null should report that a sync is already
 * running, not retry in a loop.
 */
export async function acquireSyncLock(options: SyncLockOptions = {}): Promise<SyncLockHandle | null> {
  const key = options.key ?? SYNC_LOCK_KEY;
  const backend = options.backend ?? processLockBackend;
  const staleAfterMs = options.staleAfterMs ?? SYNC_LOCK_TIMEOUT_MS;
  const now = options.now ?? Date.now;

  const token = await backend.acquire(key, staleAfterMs, now());
  if (!token) return null;

  let released = false;
  return {
    key,
    token,
    async release() {
      if (released) return;
      released = true;
      await backend.release(key, token);
    },
    async renew() {
      if (released || !backend.renew) return false;
      return backend.renew(key, token, now());
    },
  };
}

/** The outcome of `withSyncLock`: either the work ran, or the lock was busy. */
export type SyncLockRun<T> = { ran: true; value: T } | { ran: false; value: null };

export interface WithSyncLockOptions extends SyncLockOptions {
  /**
   * Keep the lock fresh while `fn` runs, for at most this long. A run longer
   * than the stale period would otherwise be taken over while it still works.
   * Past the cap the refreshing stops, so a run that hangs can still be taken
   * over, and a run that crashes stops refreshing at once. Default 0, no
   * refreshing. Needs a backend with `renew` and a stale period above 0.
   */
  maxHoldMs?: number;
  /** Injectable timer, for tests. Default: unref'd `setTimeout`. */
  schedule?: (fn: () => void, ms: number) => { cancel(): void };
  /**
   * Called when the lock could not be released after `fn` finished. The run's
   * own result or error is still what `withSyncLock` returns, and the lock frees
   * itself after the stale period. Default: a console warning.
   */
  onReleaseError?: (err: unknown) => void;
}

const warnReleaseError = (err: unknown) =>
  console.warn(
    `[sync-lock] the lock could not be released (${err instanceof Error ? err.message : String(err)}); it frees itself after the stale period`,
  );

const unrefTimer = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms);
  (t as { unref?: () => void }).unref?.();
  return { cancel: () => clearTimeout(t) };
};

/**
 * Run `fn` while holding the sync lock, or report that it was busy.
 *
 * The lock is released in a `finally`, so a throwing `fn` cannot leave it held
 * for the whole timeout. The error still propagates: a failed sync is the
 * caller's to handle, and swallowing it here would hide it.
 *
 * A release that fails does not change the outcome. `fn` has finished by then,
 * so its result or its error is returned, and the failed release goes to
 * `onReleaseError` (#836).
 *
 * With `maxHoldMs`, the lock is renewed three times per stale period while
 * `fn` runs, until `maxHoldMs` has passed since it was taken.
 */
export async function withSyncLock<T>(
  fn: () => Promise<T>,
  options: WithSyncLockOptions = {},
): Promise<SyncLockRun<T>> {
  const handle = await acquireSyncLock(options);
  if (!handle) return { ran: false, value: null };
  const staleAfterMs = options.staleAfterMs ?? SYNC_LOCK_TIMEOUT_MS;
  const maxHoldMs = options.maxHoldMs ?? 0;
  const schedule = options.schedule ?? unrefTimer;
  const now = options.now ?? Date.now;
  const takenAt = now();
  let timer: { cancel(): void } | null = null;
  let stopped = false;
  const beat = () => {
    timer = null;
    if (stopped || now() - takenAt >= maxHoldMs) return;
    void handle.renew().then(
      (held) => {
        if (held && !stopped) timer = schedule(beat, staleAfterMs / 3);
      },
      // A failed renew is retried at the next beat; the lock is not given up.
      () => {
        if (!stopped) timer = schedule(beat, staleAfterMs / 3);
      },
    );
  };
  if (maxHoldMs > 0 && staleAfterMs > 0) timer = schedule(beat, staleAfterMs / 3);
  try {
    return { ran: true, value: await fn() };
  } finally {
    stopped = true;
    (timer as { cancel(): void } | null)?.cancel();
    try {
      await handle.release();
    } catch (err) {
      (options.onReleaseError ?? warnReleaseError)(err);
    }
  }
}
