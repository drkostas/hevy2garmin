/**
 * The engine's app_cache writes through postgres.js, the driver the web app uses.
 *
 * postgres.js asks Postgres for each parameter's type. A bare `${text}::jsonb`
 * is typed jsonb, so the driver encodes the JSON text a second time and the row
 * holds a JSON string instead of an object. The engine's own readers parse it
 * back, which hides the fault, but any other reader of the row (the web app's
 * own code, or `value->>'token'` in SQL) sees nothing. node-postgres sends text,
 * so the Postgres tests beside this one cannot see it.
 *
 * These run only when H2G_TEST_DATABASE_URL is set, in a schema of their own
 * that is dropped at the end.
 */
import pg from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appCacheLockBackend, LOCK_ROW_PREFIX, type TaggedSql } from "../src/sync/lock";
import { clearSignInCooldown, recordSignInRateLimit, SIGN_IN_COOLDOWN_KEY, signInCooldownRemaining } from "../src/sign-in";

const url = process.env.H2G_TEST_DATABASE_URL;
const T0 = Date.parse("2026-12-05T10:00:00.000Z");

describe.skipIf(!url)("app_cache writes through postgres.js", () => {
  const schema = `h2g_pgjs_test_${process.pid}_${Date.now()}`;
  let admin: pg.Client;
  let pgjs: ReturnType<typeof postgres>;
  let sql: TaggedSql;
  const stored = async (key: string) =>
    (
      await admin.query(`SELECT jsonb_typeof(value) AS type, value FROM ${schema}.app_cache WHERE key = $1`, [key])
    ).rows[0] as { type: string; value: Record<string, unknown> } | undefined;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(
      `CREATE TABLE ${schema}.app_cache (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())`,
    );
    // The web app's settings: prepare off, for a pooled connection.
    pgjs = postgres(url!, { prepare: false, max: 2, onnotice: () => {}, connection: { search_path: schema } });
    sql = pgjs as unknown as TaggedSql;
  });
  afterAll(async () => {
    await pgjs?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin?.end();
  });
  beforeEach(async () => {
    await admin.query(`TRUNCATE ${schema}.app_cache`);
  });

  it("stores the sign-in cooldown as an object", async () => {
    await recordSignInRateLimit(sql, T0);
    const row = await stored(SIGN_IN_COOLDOWN_KEY);
    expect(row?.type).toBe("object");
    expect(row?.value).toEqual({ until: new Date(T0 + 7200 * 1000).toISOString(), hits: 1, seconds: 7200 });
    expect(await signInCooldownRemaining(sql, T0)).toBe(7200);

    await clearSignInCooldown(sql);
    expect(await stored(SIGN_IN_COOLDOWN_KEY)).toEqual({ type: "object", value: { until: null, hits: 0, seconds: 0 } });
  });

  it("stores the sync lock as an object, so a run can take it and give it back", async () => {
    const backend = appCacheLockBackend(sql);
    const token = await backend.acquire("sync", 60_000, T0);
    expect(token).toEqual(expect.any(String));
    const row = await stored(LOCK_ROW_PREFIX + "sync");
    expect(row?.type).toBe("object");
    expect(row?.value.token).toBe(token);
    expect(await backend.acquire("sync", 60_000, T0 + 1000)).toBeNull();
    await backend.release("sync", token!);
    expect(await stored(LOCK_ROW_PREFIX + "sync")).toBeUndefined();
  });
});
