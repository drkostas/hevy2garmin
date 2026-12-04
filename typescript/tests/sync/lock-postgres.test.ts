/**
 * The app_cache lock against a real Postgres (#832).
 *
 * The in-memory fake in lock-keep.test.ts answers with the rules the SQL is
 * meant to follow, so it cannot catch a statement that breaks them. These run
 * the real statements. They need a database, so they run only when
 * H2G_TEST_DATABASE_URL is set (CI sets it for its Postgres service). They
 * work in a schema of their own, dropped at the end, so nothing else in that
 * database is touched. A pool of separate connections makes the races real:
 * one client would send the "racing" statements one after another.
 */
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { acquireSyncLock, appCacheLockBackend, LOCK_ROW_PREFIX, type TaggedSql } from "../../src/sync/lock";

const url = process.env.H2G_TEST_DATABASE_URL;
const MIN = 60_000;
const T0 = 1_000_000;

describe.skipIf(!url)("appCacheLockBackend on Postgres", () => {
  const schema = `h2g_lock_test_${process.pid}_${Date.now()}`;
  let admin: pg.Client;
  let client: pg.Pool;
  const sql: TaggedSql = async (strings, ...values) => {
    let text = strings[0];
    for (let i = 1; i < strings.length; i++) text += "$" + i + strings[i];
    return (await client.query(text, values)).rows;
  };
  const backend = () => appCacheLockBackend(sql);
  const row = async (key = "sync") =>
    (await client.query("SELECT value FROM app_cache WHERE key = $1", [LOCK_ROW_PREFIX + key])).rows[0]?.value ?? null;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(
      `CREATE TABLE ${schema}.app_cache (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())`,
    );
    client = new pg.Pool({ connectionString: url, max: 20, options: `-c search_path=${schema}` });
  });
  afterAll(async () => {
    await client?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin?.end();
  });
  beforeEach(async () => {
    await client.query("TRUNCATE app_cache");
  });

  it("lets exactly one of many runs take a free lock", async () => {
    const b = backend();
    const tokens = await Promise.all(Array.from({ length: 20 }, () => b.acquire("sync", 5 * MIN, T0)));
    const winners = tokens.filter(Boolean);
    expect(winners).toHaveLength(1);
    expect((await row())?.token).toBe(winners[0]);
  });

  it("lets exactly one of many runs take over a stale lock", async () => {
    const b = backend();
    await b.acquire("sync", 5 * MIN, T0);
    const tokens = await Promise.all(Array.from({ length: 20 }, () => b.acquire("sync", 5 * MIN, T0 + 5 * MIN)));
    expect(tokens.filter(Boolean)).toHaveLength(1);
  });

  it("refuses while fresh, keeps a renewed lock, and lets only the holder release it", async () => {
    const b = backend();
    const first = await acquireSyncLock({ backend: b, now: () => T0 });
    expect(first).not.toBeNull();
    expect(await acquireSyncLock({ backend: b, now: () => T0 + 4 * MIN })).toBeNull();
    expect(await b.renew!("sync", first!.token, T0 + 4 * MIN)).toBe(true);
    expect(Number((await row())?.takenAt)).toBe(T0 + 4 * MIN);
    expect(await acquireSyncLock({ backend: b, now: () => T0 + 6 * MIN })).toBeNull();

    const second = await acquireSyncLock({ backend: b, now: () => T0 + 9 * MIN });
    expect(second).not.toBeNull();
    expect(await b.renew!("sync", first!.token, T0 + 9 * MIN)).toBe(false);
    await b.release("sync", first!.token);
    expect((await row())?.token).toBe(second!.token);
    await second!.release();
    expect(await row()).toBeNull();
  });

  it("never takes over with takeover off", async () => {
    const b = backend();
    expect(await acquireSyncLock({ backend: b, now: () => 1, staleAfterMs: 0 })).not.toBeNull();
    expect(await acquireSyncLock({ backend: b, now: () => 10 ** 12, staleAfterMs: 0 })).toBeNull();
  });

  it("takes a row without a token, and respects the web app's {token, takenAt} rows", async () => {
    const b = backend();
    await client.query("INSERT INTO app_cache (key, value) VALUES ($1, '{}'::jsonb)", [LOCK_ROW_PREFIX + "sync"]);
    expect(await acquireSyncLock({ backend: b, now: () => 5 })).not.toBeNull();

    await client.query("TRUNCATE app_cache");
    await client.query("INSERT INTO app_cache (key, value) VALUES ($1, $2::jsonb)", [
      LOCK_ROW_PREFIX + "sync",
      JSON.stringify({ token: "webapp-1", takenAt: T0 }),
    ]);
    expect(await acquireSyncLock({ backend: b, now: () => T0 + MIN })).toBeNull();
    expect(await acquireSyncLock({ backend: b, now: () => T0 + 5 * MIN })).not.toBeNull();
  });
});
