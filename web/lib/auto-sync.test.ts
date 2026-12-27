import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sql } from "./pending-store";

const { setup, disable } = vi.hoisted(() => ({
  setup: vi.fn(async () => ({ ok: true, message: "Auto-sync enabled! Workouts will sync every 2 hours." })),
  disable: vi.fn(async () => true),
}));
vi.mock("./github", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./github")>()),
  setupGithubActions: setup,
  disableGithubActions: disable,
}));

import { applyAutoSync, readAutoSync } from "./auto-sync";

function database({ token, stored }: { token?: string; stored?: unknown }): Sql {
  return (async (strings: TemplateStringsArray) => {
    const query = strings.join("?");
    if (query.includes("FROM platform_credentials")) return token ? [{ credentials: { pat: token } }] : [];
    if (query.includes("FROM app_cache")) return stored === undefined ? [] : [{ value: stored }];
    throw new Error(`unexpected query: ${query}`);
  }) as unknown as Sql;
}

beforeEach(() => {
  setup.mockClear();
  disable.mockClear();
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("GITHUB_PAT", "");
  vi.stubEnv("GITHUB_REPO", "someone/hevy2garmin");
  vi.stubEnv("DATABASE_URL", "postgres://db.example.org/h2g");
});
afterEach(() => vi.unstubAllEnvs());

describe("readAutoSync", () => {
  it("is off and every two hours before anything was saved", async () => {
    expect(await readAutoSync(database({}))).toEqual({ enabled: false, intervalMinutes: 120 });
  });

  it("reads what was saved", async () => {
    expect(await readAutoSync(database({ stored: { enabled: true, interval_minutes: 60 } }))).toEqual({ enabled: true, intervalMinutes: 60 });
  });
});

describe("applyAutoSync", () => {
  it("writes the workflow with the chosen interval when it is switched on", async () => {
    const applied = await applyAutoSync(database({ token: "token-1" }), { enabled: true, intervalMinutes: 60 });
    expect(applied.ok).toBe(true);
    expect(setup).toHaveBeenCalledWith({ pat: "token-1", repo: "someone/hevy2garmin", databaseUrl: "postgres://db.example.org/h2g", intervalMinutes: 60 });
  });

  it("refuses to switch on without a token", async () => {
    const applied = await applyAutoSync(database({}), { enabled: true, intervalMinutes: 120 });
    expect(applied).toMatchObject({ ok: false, status: 400 });
    expect(setup).not.toHaveBeenCalled();
  });

  it("passes on why GitHub refused", async () => {
    setup.mockResolvedValueOnce({ ok: false, message: "Failed to enable Actions: HTTP 403" });
    expect(await applyAutoSync(database({ token: "token-1" }), { enabled: true, intervalMinutes: 120 })).toEqual({
      ok: false,
      status: 502,
      error: "Failed to enable Actions: HTTP 403",
    });
  });

  it("deletes the workflow when it is switched off", async () => {
    expect(await applyAutoSync(database({ token: "token-1" }), { enabled: false, intervalMinutes: 120 })).toEqual({ ok: true, message: null });
    expect(disable).toHaveBeenCalledWith({ pat: "token-1", repo: "someone/hevy2garmin" });
  });

  it("does nothing on a server of your own", async () => {
    vi.stubEnv("VERCEL", "");
    expect(await applyAutoSync(database({}), { enabled: true, intervalMinutes: 120 })).toEqual({ ok: true, message: null });
    expect(setup).not.toHaveBeenCalled();
  });
});
