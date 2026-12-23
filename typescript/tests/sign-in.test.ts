/**
 * The sign-in cooldown and the sign-in replies (#838).
 *
 * The first block runs against an in-memory `app_cache`. The second runs the
 * real statements against Postgres, only when H2G_TEST_DATABASE_URL is set (CI
 * sets it for its Postgres service), in a schema of its own that is dropped at
 * the end.
 */
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaggedSql } from "../src/sync/lock";
import {
  SIGN_IN_COOLDOWN_BASE_SECONDS,
  SIGN_IN_COOLDOWN_KEY,
  SIGN_IN_COOLDOWN_MAX_SECONDS,
  clearSignInCooldown,
  formatCooldown,
  recordSignInRateLimit,
  signInCooldownRemaining,
  signInReply,
  signInWithCooldown,
  type SignInResult,
} from "../src/sign-in";

const T0 = Date.parse("2026-12-05T10:00:00.000Z");
const HOUR = 3600;

function fakeAppCache(opts: { failRead?: boolean; failWrite?: boolean; asText?: boolean } = {}) {
  const rows = new Map<string, unknown>();
  let writes = 0;
  const sql: TaggedSql = async (strings, ...values) => {
    const text = strings.join("?");
    if (/^\s*SELECT value FROM app_cache WHERE key = \?/.test(text)) {
      if (opts.failRead) throw new Error("connection refused");
      const v = rows.get(values[0]);
      if (v === undefined) return [];
      return [{ value: opts.asText ? JSON.stringify(v) : v }];
    }
    if (/^\s*INSERT INTO app_cache \(key, value, updated_at\)/.test(text) && /ON CONFLICT \(key\) DO UPDATE/.test(text)) {
      if (opts.failWrite) throw new Error("disk full");
      writes++;
      rows.set(values[0], JSON.parse(values[1]));
      return [];
    }
    throw new Error(`unexpected statement: ${text}`);
  };
  return { sql, rows, writes: () => writes, state: () => rows.get(SIGN_IN_COOLDOWN_KEY) as Record<string, unknown> | undefined };
}

describe("signInCooldownRemaining", () => {
  it("is 0 with no row", async () => {
    expect(await signInCooldownRemaining(fakeAppCache().sql, T0)).toBe(0);
  });

  it("counts the seconds to the stored until, rounding a part second up", async () => {
    const db = fakeAppCache();
    db.rows.set(SIGN_IN_COOLDOWN_KEY, { until: new Date(T0 + 90_500).toISOString(), hits: 1, seconds: 7200 });
    expect(await signInCooldownRemaining(db.sql, T0)).toBe(91);
  });

  it("is 0 once the until has passed, or was cleared", async () => {
    const db = fakeAppCache();
    db.rows.set(SIGN_IN_COOLDOWN_KEY, { until: new Date(T0 - 1000).toISOString(), hits: 1, seconds: 7200 });
    expect(await signInCooldownRemaining(db.sql, T0)).toBe(0);
    db.rows.set(SIGN_IN_COOLDOWN_KEY, { until: null, hits: 0, seconds: 0 });
    expect(await signInCooldownRemaining(db.sql, T0)).toBe(0);
  });

  it("reads a row a driver hands back as text", async () => {
    const db = fakeAppCache({ asText: true });
    db.rows.set(SIGN_IN_COOLDOWN_KEY, { until: new Date(T0 + 60_000).toISOString() });
    expect(await signInCooldownRemaining(db.sql, T0)).toBe(60);
  });

  it("counts an unreadable cooldown as none, so it never locks anyone out", async () => {
    expect(await signInCooldownRemaining(fakeAppCache({ failRead: true }).sql, T0)).toBe(0);
    const db = fakeAppCache();
    db.rows.set(SIGN_IN_COOLDOWN_KEY, { until: "not a date" });
    expect(await signInCooldownRemaining(db.sql, T0)).toBe(0);
  });
});

describe("a cooldown row this code could not have written", () => {
  it("counts as none when it runs past the cap, so a wrong clock or a hand edit never blocks sign-in", async () => {
    for (const until of ["9999-12-31T00:00:00Z", 12345, "12345", new Date(T0 + 30 * HOUR * 1000).toISOString()]) {
      const db = fakeAppCache();
      db.rows.set(SIGN_IN_COOLDOWN_KEY, { until, hits: 1, seconds: 7200 });
      expect(await signInCooldownRemaining(db.sql, T0)).toBe(0);
      const attempt = vi.fn(async (): Promise<SignInResult> => ({ status: "needs_mfa", session_id: "s" }));
      await signInWithCooldown(db.sql, attempt, () => T0);
      expect(attempt).toHaveBeenCalledOnce();
    }
  });

  it("keeps a cooldown at the cap", async () => {
    const db = fakeAppCache();
    db.rows.set(SIGN_IN_COOLDOWN_KEY, { until: new Date(T0 + SIGN_IN_COOLDOWN_MAX_SECONDS * 1000).toISOString(), hits: 5 });
    expect(await signInCooldownRemaining(db.sql, T0)).toBe(SIGN_IN_COOLDOWN_MAX_SECONDS);
  });
});

describe("recordSignInRateLimit", () => {
  it("starts at 2 hours, doubles each time, and stops at 24 hours", async () => {
    const db = fakeAppCache();
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) seen.push(await recordSignInRateLimit(db.sql, T0));
    expect(seen).toEqual([2 * HOUR, 4 * HOUR, 8 * HOUR, 16 * HOUR, 24 * HOUR, 24 * HOUR]);
    expect(db.state()).toEqual({ until: new Date(T0 + 24 * HOUR * 1000).toISOString(), hits: 6, seconds: 24 * HOUR });
  });

  it("is what signInCooldownRemaining then reads", async () => {
    const db = fakeAppCache();
    await recordSignInRateLimit(db.sql, T0);
    expect(await signInCooldownRemaining(db.sql, T0 + 1000)).toBe(2 * HOUR - 1);
  });

  it("throws when the row cannot be written", async () => {
    await expect(recordSignInRateLimit(fakeAppCache({ failWrite: true }).sql, T0)).rejects.toThrow("disk full");
  });

  it("records a fresh cooldown when the old row cannot be read", async () => {
    const db = fakeAppCache({ failRead: true });
    expect(await recordSignInRateLimit(db.sql, T0)).toBe(2 * HOUR);
    expect(db.state()).toEqual({ until: new Date(T0 + 2 * HOUR * 1000).toISOString(), hits: 1, seconds: 2 * HOUR });
  });

  it("reads a negative or fractional hit count as a whole count of at least 0", async () => {
    for (const [hits, next] of [[-3, 2 * HOUR], [1.5, 4 * HOUR], ["2", 8 * HOUR]] as const) {
      const db = fakeAppCache();
      db.rows.set(SIGN_IN_COOLDOWN_KEY, { until: null, hits, seconds: 0 });
      expect(await recordSignInRateLimit(db.sql, T0)).toBe(next);
    }
  });
});

describe("clearSignInCooldown", () => {
  afterEach(() => vi.restoreAllMocks());

  it("ends the cooldown and resets the doubling", async () => {
    const db = fakeAppCache();
    await recordSignInRateLimit(db.sql, T0);
    await recordSignInRateLimit(db.sql, T0);
    await clearSignInCooldown(db.sql);
    expect(db.state()).toEqual({ until: null, hits: 0, seconds: 0 });
    expect(await signInCooldownRemaining(db.sql, T0)).toBe(0);
    expect(await recordSignInRateLimit(db.sql, T0)).toBe(2 * HOUR);
  });

  it("does not throw when the clear does not land, and says so", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(clearSignInCooldown(fakeAppCache({ failWrite: true }).sql)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("could not be cleared (disk full)"));
  });
});

describe("signInWithCooldown", () => {
  afterEach(() => vi.restoreAllMocks());

  it("does not call Garmin while a cooldown runs", async () => {
    const db = fakeAppCache();
    await recordSignInRateLimit(db.sql, T0);
    const attempt = vi.fn(async (): Promise<SignInResult> => ({ status: "success" }));
    const result = await signInWithCooldown(db.sql, attempt, () => T0 + 600_000);
    expect(attempt).not.toHaveBeenCalled();
    expect(result).toEqual({ status: "rate_limited", retry_after_seconds: 2 * HOUR - 600 });
    expect(db.state()?.hits).toBe(1);
  });

  it("records a rate limit in the same call and answers with the longer wait", async () => {
    const db = fakeAppCache();
    const short = await signInWithCooldown(db.sql, async () => ({ status: "rate_limited", retry_after_seconds: 600 }), () => T0);
    expect(short).toEqual({ status: "rate_limited", retry_after_seconds: 2 * HOUR });
    expect(db.state()?.hits).toBe(1);

    const later = T0 + 3 * HOUR * 1000;
    const long = await signInWithCooldown(
      db.sql,
      async () => ({ status: "rate_limited", retry_after_seconds: 30 * HOUR, message: "slow down" }),
      () => later,
    );
    expect(long).toEqual({ status: "rate_limited", retry_after_seconds: 30 * HOUR, message: "slow down" });
    expect(db.state()?.hits).toBe(2);
  });

  it("still answers when the rate limit cannot be recorded", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = fakeAppCache({ failWrite: true });
    const result = await signInWithCooldown(db.sql, async () => ({ status: "rate_limited", retry_after_seconds: 600 }), () => T0);
    expect(result).toEqual({ status: "rate_limited", retry_after_seconds: 600 });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("could not be recorded (disk full)"));
  });

  it("clears the cooldown after a sign-in that works and passes its tokens on untouched", async () => {
    const db = fakeAppCache();
    await recordSignInRateLimit(db.sql, T0);
    const ok = { status: "success" as const, di_token: "a", di_refresh_token: "b", di_client_id: "c" };
    const result = await signInWithCooldown(db.sql, async () => ok, () => T0 + 3 * HOUR * 1000);
    expect(result).toBe(ok);
    expect(db.state()).toEqual({ until: null, hits: 0, seconds: 0 });
  });

  it("writes nothing for the other outcomes", async () => {
    for (const status of ["needs_mfa", "needs_captcha", "invalid_credentials", "mfa_failed", "error"]) {
      const db = fakeAppCache();
      const r = await signInWithCooldown(db.sql, async () => ({ status, session_id: "s" }), () => T0);
      expect(r).toEqual({ status, session_id: "s" });
      expect(db.writes()).toBe(0);
    }
  });

  it("lets an attempt that throws reach the caller, and records nothing", async () => {
    const db = fakeAppCache();
    await expect(
      signInWithCooldown(db.sql, async () => {
        throw new Error("socket hang up");
      }, () => T0),
    ).rejects.toThrow("socket hang up");
    expect(db.writes()).toBe(0);
  });

  it("signs in when the cooldown cannot be read", async () => {
    const attempt = vi.fn(async (): Promise<SignInResult> => ({ status: "needs_mfa", session_id: "s" }));
    const result = await signInWithCooldown(fakeAppCache({ failRead: true }).sql, attempt, () => T0);
    expect(attempt).toHaveBeenCalledOnce();
    expect(result.status).toBe("needs_mfa");
  });

  it("starts the cooldown when Garmin answered, not when the attempt began", async () => {
    const db = fakeAppCache();
    const times = [T0, T0 + 8_000];
    await signInWithCooldown(db.sql, async () => ({ status: "rate_limited", retry_after_seconds: 7200 }), () => times.shift()!);
    expect(db.state()?.until).toBe(new Date(T0 + 8_000 + 2 * HOUR * 1000).toISOString());
  });

  it("ignores a wait from the service that is not a number, and keeps its own", async () => {
    for (const wait of [Number.NaN, "abc", Number.POSITIVE_INFINITY, null]) {
      const db = fakeAppCache();
      const r = await signInWithCooldown(db.sql, async () => ({ status: "rate_limited", retry_after_seconds: wait as never }), () => T0);
      expect(r.retry_after_seconds).toBe(2 * HOUR);
      expect(signInReply(r).body.error).toContain("about 2h");
    }
  });
});

describe("signInReply", () => {
  it("answers each outcome with its status and words", () => {
    expect(signInReply({ status: "success", di_token: "secret" } as SignInResult)).toEqual({
      httpStatus: 200,
      body: { status: "connected" },
    });
    expect(signInReply({ status: "needs_mfa", session_id: "abc", mfa_method: "email" })).toEqual({
      httpStatus: 200,
      body: { status: "needs_mfa", session_id: "abc", mfa_method: "email" },
    });
    expect(signInReply({ status: "needs_mfa" }).body).toEqual({ status: "needs_mfa", session_id: "", mfa_method: "" });
    expect(signInReply({ status: "needs_captcha" }).httpStatus).toBe(409);
    expect(signInReply({ status: "needs_captcha" }).body.error).toContain("Garmin's own page");
    expect(signInReply({ status: "invalid_credentials" })).toEqual({
      httpStatus: 401,
      body: { status: "invalid_credentials", error: "Incorrect Garmin email or password." },
    });
    expect(signInReply({ status: "mfa_failed", message: "Garmin rejected the code (email)" })).toEqual({
      httpStatus: 401,
      body: { status: "mfa_failed", error: "Garmin did not accept that code. Check it and try again, or ask for a new one." },
    });
  });

  it("gives the wait for a rate limit when it is known", () => {
    expect(signInReply({ status: "rate_limited", retry_after_seconds: 6300 })).toEqual({
      httpStatus: 429,
      body: {
        status: "rate_limited",
        retry_after_seconds: 6300,
        error:
          "Garmin is limiting sign-ins for this account. Try again in about 1h 45m. Signing in again before then makes the wait longer.",
      },
    });
    expect(signInReply({ status: "rate_limited" }).body).toEqual({
      status: "rate_limited",
      retry_after_seconds: null,
      error: "Garmin is limiting sign-ins for this account. Try again later.",
    });
  });

  it("says try again later for a wait that is not a positive number", () => {
    for (const wait of [-5, 0, Number.NaN, "abc"]) {
      const reply = signInReply({ status: "rate_limited", retry_after_seconds: wait as never });
      expect(reply.body.retry_after_seconds).toBeNull();
      expect(reply.body.error).toBe("Garmin is limiting sign-ins for this account. Try again later.");
    }
  });

  it("passes the service's message on for an error, and answers 502 for anything unknown", () => {
    expect(signInReply({ status: "error", message: "Could not reach the Garmin login service: timeout" })).toEqual({
      httpStatus: 502,
      body: { status: "error", error: "Could not reach the Garmin login service: timeout" },
    });
    expect(signInReply({ status: "something_new" })).toEqual({
      httpStatus: 502,
      body: { status: "error", error: "Garmin sign-in failed." },
    });
  });

  it("never puts a token in the body", () => {
    const body = JSON.stringify(
      signInReply({ status: "success", di_token: "tok", di_refresh_token: "ref" } as SignInResult).body,
    );
    expect(body).not.toContain("tok");
    expect(body).not.toContain("ref");
  });
});

describe("formatCooldown", () => {
  it("words a wait in hours and minutes", () => {
    expect(formatCooldown(2 * HOUR)).toBe("about 2h");
    expect(formatCooldown(6300)).toBe("about 1h 45m");
    expect(formatCooldown(1800)).toBe("about 30m");
    expect(formatCooldown(59)).toBe("about 1m");
    expect(formatCooldown(0)).toBe("about 1m");
  });
});

it("keeps the cooldown bounds the web app has always used", () => {
  expect(SIGN_IN_COOLDOWN_KEY).toBe("garmin_ratelimit");
  expect(SIGN_IN_COOLDOWN_BASE_SECONDS).toBe(2 * HOUR);
  expect(SIGN_IN_COOLDOWN_MAX_SECONDS).toBe(24 * HOUR);
});

const url = process.env.H2G_TEST_DATABASE_URL;

describe.skipIf(!url)("the sign-in cooldown on Postgres", () => {
  const schema = `h2g_signin_test_${process.pid}_${Date.now()}`;
  let admin: pg.Client;
  let client: pg.Pool;
  const sql: TaggedSql = async (strings, ...values) => {
    let text = strings[0];
    for (let i = 1; i < strings.length; i++) text += "$" + i + strings[i];
    return (await client.query(text, values)).rows;
  };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(
      `CREATE TABLE ${schema}.app_cache (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())`,
    );
    client = new pg.Pool({ connectionString: url, max: 4, options: `-c search_path=${schema}` });
  });
  afterAll(async () => {
    await client?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin?.end();
  });
  beforeEach(async () => {
    await client.query("TRUNCATE app_cache");
  });

  it("records, reads, doubles and clears through the real statements", async () => {
    expect(await signInCooldownRemaining(sql, T0)).toBe(0);
    expect(await recordSignInRateLimit(sql, T0)).toBe(2 * HOUR);
    expect(await signInCooldownRemaining(sql, T0)).toBe(2 * HOUR);
    expect(await recordSignInRateLimit(sql, T0)).toBe(4 * HOUR);
    const stored = (await client.query("SELECT value FROM app_cache WHERE key = $1", [SIGN_IN_COOLDOWN_KEY])).rows[0].value;
    expect(stored).toEqual({ until: new Date(T0 + 4 * HOUR * 1000).toISOString(), hits: 2, seconds: 4 * HOUR });
    await clearSignInCooldown(sql);
    expect(await signInCooldownRemaining(sql, T0)).toBe(0);
    expect((await client.query("SELECT count(*)::int AS n FROM app_cache")).rows[0].n).toBe(1);
  });

  it("reads the row the web app writes", async () => {
    await client.query("INSERT INTO app_cache (key, value) VALUES ($1, $2::jsonb)", [
      SIGN_IN_COOLDOWN_KEY,
      JSON.stringify({ until: new Date(T0 + 600_000).toISOString(), hits: 1, seconds: 7200 }),
    ]);
    expect(await signInCooldownRemaining(sql, T0)).toBe(600);
    expect(await recordSignInRateLimit(sql, T0)).toBe(4 * HOUR);
  });
});
