import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  lockoutRemaining,
  recordFailure,
  clearFailures,
  formatCooldown,
} from "./login-ratelimit";

/**
 * In-memory app_cache stub with the sql tag shape lib/db exposes. Handles the
 * statements the limiter uses: SELECT value ... WHERE key = $, the
 * INSERT ... ON CONFLICT upsert, and the DELETE of one key and of expired rows.
 * Each row keeps the time of its last write, as updated_at does. `json` is a passthrough.
 */
function fakeSql() {
  const store = new Map<string, unknown>();
  const writtenAt = new Map<string, number>();
  const tag = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const q = strings.join("?");
    if (q.startsWith("SELECT value FROM app_cache")) {
      const key = values[0] as string;
      return store.has(key) ? [{ value: store.get(key) }] : [];
    }
    if (q.includes("INSERT INTO app_cache")) {
      const key = values[0] as string;
      const value = values[1];
      store.set(key, value);
      writtenAt.set(key, Date.now());
      return [];
    }
    if (q.includes("DELETE FROM app_cache")) {
      const [alsoKey, prefixLength, prefix, seconds] = values as [string | null, number, string, number];
      for (const key of [...store.keys()]) {
        const expired =
          key.slice(0, prefixLength) === prefix && (writtenAt.get(key) ?? 0) < Date.now() - seconds * 1000;
        if (key === alsoKey || expired) {
          store.delete(key);
          writtenAt.delete(key);
        }
      }
      return [];
    }
    throw new Error("unexpected query: " + q);
  }) as unknown as ReturnType<typeof import("./db").getDb>;
  (tag as unknown as { json: <T>(v: T) => T }).json = (v) => v;
  /** Put a row in as it was `ageSeconds` ago, for rows the limiter did not write in this test. */
  const seed = (key: string, value: unknown, ageSeconds: number) => {
    store.set(key, value);
    writtenAt.set(key, Date.now() - ageSeconds * 1000);
  };
  return { tag, store, seed };
}

const IP = "1.2.3.4";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-31T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("login-ratelimit", () => {
  it("allows attempts until 5 failures, then locks out with backoff", async () => {
    const { tag } = fakeSql();
    expect(await lockoutRemaining(tag, IP)).toBe(0);
    for (let i = 0; i < 4; i++) await recordFailure(tag, IP);
    expect(await lockoutRemaining(tag, IP)).toBe(0); // 4 fails: still allowed
    await recordFailure(tag, IP); // 5th → first lockout (60s)
    const r = await lockoutRemaining(tag, IP);
    expect(r).toBeGreaterThan(0);
    expect(r).toBeLessThanOrEqual(60);
  });

  it("backs off exponentially on repeated lockouts, capped at 15 min", async () => {
    const { tag } = fakeSql();
    for (let i = 0; i < 5; i++) await recordFailure(tag, IP); // 60s
    for (let i = 0; i < 5; i++) await recordFailure(tag, IP); // more fails → longer
    const r = await lockoutRemaining(tag, IP);
    expect(r).toBeGreaterThan(60);
    expect(r).toBeLessThanOrEqual(15 * 60);
  });

  it("clearFailures resets the counter", async () => {
    const { tag } = fakeSql();
    for (let i = 0; i < 5; i++) await recordFailure(tag, IP);
    expect(await lockoutRemaining(tag, IP)).toBeGreaterThan(0);
    await clearFailures(tag, IP);
    expect(await lockoutRemaining(tag, IP)).toBe(0);
  });

  it("the rolling window resets stale counters", async () => {
    const { tag } = fakeSql();
    for (let i = 0; i < 4; i++) await recordFailure(tag, IP);
    vi.setSystemTime(new Date("2026-08-31T12:20:00Z")); // 20 min later > 15 min window
    await recordFailure(tag, IP); // counts as the 1st in a fresh window
    expect(await lockoutRemaining(tag, IP)).toBe(0);
  });

  it("a successful login removes the visitor's row", async () => {
    const { tag, store } = fakeSql();
    await recordFailure(tag, IP);
    expect(store.has("login_fail:" + IP)).toBe(true);
    await clearFailures(tag, IP);
    expect(store.has("login_fail:" + IP)).toBe(false);
  });

  it("a row is removed once its window has passed, at the next failure", async () => {
    const { tag, store } = fakeSql();
    await recordFailure(tag, IP);
    vi.setSystemTime(new Date("2026-08-31T12:15:01Z")); // 15 min and 1 s later
    await recordFailure(tag, "5.6.7.8");
    expect(store.has("login_fail:" + IP)).toBe(false);
    expect(store.has("login_fail:5.6.7.8")).toBe(true);
    expect(store.has("login_fail:__global__")).toBe(true);
  });

  it("a row inside its window stays, and so does its lockout", async () => {
    const { tag, store } = fakeSql();
    for (let i = 0; i < 9; i++) await recordFailure(tag, IP); // 5 fails lock 60 s, each more doubles it: 960 s, capped at 15 min
    expect(await lockoutRemaining(tag, IP)).toBe(15 * 60);
    vi.setSystemTime(new Date("2026-08-31T12:14:59Z")); // 1 s before the lockout ends
    await recordFailure(tag, "5.6.7.8");
    await clearFailures(tag, "9.9.9.9");
    expect(store.has("login_fail:" + IP)).toBe(true);
    expect(await lockoutRemaining(tag, IP)).toBeGreaterThan(0);
  });

  it("removes only its own rows, whatever their age", async () => {
    const { tag, store, seed } = fakeSql();
    seed("user_profile", { timezone: "Europe/Berlin" }, 90 * 24 * 3600);
    seed("login_failures_report", { note: "another feature's key with a similar name" }, 90 * 24 * 3600);
    seed("login_fail:203.0.113.7", { fails: 0, until: null, ts: null }, 90 * 24 * 3600);
    await recordFailure(tag, IP);
    await clearFailures(tag, IP);
    expect([...store.keys()].sort()).toEqual(["login_fail:__global__", "login_failures_report", "user_profile"]);
  });

  it("never throws when storage fails (best-effort)", async () => {
    const broken = (async () => {
      throw new Error("db down");
    }) as unknown as ReturnType<typeof import("./db").getDb>;
    (broken as unknown as { json: <T>(v: T) => T }).json = (v) => v;
    await expect(recordFailure(broken, IP)).resolves.toBeUndefined();
    await expect(clearFailures(broken, IP)).resolves.toBeUndefined();
    expect(await lockoutRemaining(broken, IP)).toBe(0);
  });
});

describe("formatCooldown", () => {
  it("formats minutes and seconds", () => {
    expect(formatCooldown(0)).toBe("0 sec");
    expect(formatCooldown(45)).toBe("45 sec");
    expect(formatCooldown(60)).toBe("1 min");
    expect(formatCooldown(90)).toBe("1 min 30 sec");
  });
});
