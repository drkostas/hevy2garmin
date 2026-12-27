import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sql } from "./pending-store";

const { state, stop, wait, linked } = vi.hoisted(() => ({
  state: vi.fn(async (): Promise<"active" | "off" | "absent" | "unknown"> => "absent"),
  stop: vi.fn(async (): Promise<{ ok: true } | { ok: false; why: string }> => ({ ok: true })),
  wait: vi.fn(async () => ({ did: "ran", ran: 0, synced: 0, skipped: 0, failed: 0, outOfTime: false }) as const),
  linked: { hevy: true, garmin: true },
}));
vi.mock("./github", () => ({ getGithubRepo: () => "someone/hevy2garmin", getGithubPat: async () => "token-1", syncWorkflowState: state, stopSyncWorkflow: stop }));
vi.mock("./connections", () => ({
  loadHevyConnection: async () => ({ connected: linked.hevy, connectedAt: null }),
  loadGarminConnection: async () => ({ connected: linked.garmin, connectedAt: null }),
}));
vi.mock("./sync-waiting", () => ({ syncWaiting: wait }));

import { autoSyncSwitchedOff, firstMoment, isDue, runScheduledSync } from "./scheduled-sync";

const NOW = new Date("2026-12-25T12:00:00.000Z");
const before = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
const rows = new Map<string, unknown>();
let lastAutomatic: Date | null = null;

const sql = (() => {
  const tag = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?");
    if (query.includes("SELECT value FROM app_cache")) return rows.has(String(values[0])) ? [{ value: rows.get(String(values[0])) }] : [];
    if (query.includes("INSERT INTO app_cache")) {
      rows.set(String(values[0]), values[1]);
      return [];
    }
    if (query.includes("FROM sync_log")) return lastAutomatic ? [{ time: lastAutomatic }] : [];
    throw new Error(`unexpected query: ${query}`);
  }) as unknown as { json: (v: unknown) => unknown };
  tag.json = (v) => v;
  return tag as unknown as Sql;
})();
const kept = () => rows.get("auto_sync_state") as { from: string | null; lastRun: string | null; oldWay: { state: string; why?: string } | null };
const run = () => runScheduledSync(sql, { now: NOW });
/** The moment the last run was told to begin at. */
const begun = () => (wait.mock.calls.at(-1) as unknown as [Sql, string, { endedAfter: Date }])[2].endedAfter;

beforeEach(() => {
  rows.clear();
  rows.set("auto_sync", { enabled: true, interval_minutes: 120 });
  lastAutomatic = null;
  linked.hevy = linked.garmin = true;
  for (const f of [state, stop, wait]) f.mockClear();
  state.mockResolvedValue("absent");
  stop.mockResolvedValue({ ok: true });
  vi.stubEnv("VERCEL", "1");
});
afterEach(() => vi.unstubAllEnvs());

describe("firstMoment", () => {
  it("is where the last automatic run ended, less the time a workout waits for the watch", () => {
    expect(firstMoment(before(60), NOW)).toEqual(before(180));
  });
  it("is now when there was no run, or none for two days", () => {
    expect(firstMoment(null, NOW)).toEqual(NOW);
    expect(firstMoment(before(48 * 60 + 1), NOW)).toEqual(NOW);
    expect(firstMoment(before(-5), NOW)).toEqual(NOW);
  });
});

describe("isDue", () => {
  const due = (minutes: number, interval = 120) => isDue({ from: null, lastRun: before(minutes).toISOString(), oldWay: null }, interval, NOW);
  it("waits for the interval, and does not lose a turn because the timer came early or late", () => {
    expect(due(90)).toBe(false);
    expect(due(104)).toBe(false);
    expect(due(105)).toBe(true);
    expect(due(16, 30)).toBe(true);
    expect(due(14, 30)).toBe(false);
  });
  it("runs at once the first time, and when the stored time has not come yet", () => {
    expect(isDue({ from: null, lastRun: null, oldWay: null }, 120, NOW)).toBe(true);
    expect(due(-60)).toBe(true);
  });
});

describe("runScheduledSync", () => {
  it("does nothing while the switch is off", async () => {
    rows.set("auto_sync", { enabled: false });
    expect(await run()).toEqual({ did: "off" });
    expect(state).not.toHaveBeenCalled();
    expect(wait).not.toHaveBeenCalled();
  });

  it("does nothing before both accounts are connected, and does not count that as a run", async () => {
    linked.garmin = false;
    expect(await run()).toEqual({ did: "not-connected" });
    expect(rows.has("auto_sync_state")).toBe(false);
  });

  it("begins the first time with what ends from now on, never with a back catalogue", async () => {
    expect(await run()).toMatchObject({ did: "ran" });
    expect(begun()).toEqual(NOW);
    expect(kept()).toEqual({ from: NOW.toISOString(), lastRun: NOW.toISOString(), oldWay: null });
  });

  it("goes on where the old way stopped, and keeps that beginning", async () => {
    lastAutomatic = before(60);
    await run();
    expect(begun()).toEqual(before(180));
    rows.set("auto_sync_state", { ...kept(), lastRun: before(120).toISOString() });
    lastAutomatic = before(1);
    await run();
    expect(begun()).toEqual(before(180));
  });

  it("switches the old workflow off before its first run and remembers the day", async () => {
    state.mockResolvedValue("active");
    lastAutomatic = before(30);
    expect(await run()).toMatchObject({ did: "ran" });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(kept().oldWay).toEqual({ state: "stopped", at: NOW.toISOString() });
    // The next run finds it off, asks for nothing more and still knows the day.
    state.mockResolvedValue("off");
    rows.set("auto_sync_state", { ...kept(), lastRun: before(120).toISOString() });
    await run();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(kept().oldWay?.state).toBe("stopped");
  });

  it("leaves the old workflow in charge while it runs and cannot be switched off, and says why", async () => {
    state.mockResolvedValue("active");
    stop.mockResolvedValue({ ok: false, why: "GitHub does not accept the saved token any more" });
    lastAutomatic = before(120);
    expect(await run()).toEqual({ did: "old-way" });
    expect(wait).not.toHaveBeenCalled();
    expect(kept()).toMatchObject({ lastRun: null, oldWay: { state: "runs", why: "GitHub does not accept the saved token any more" } });
  });

  it("takes over from a workflow that is on and has not run for two days", async () => {
    state.mockResolvedValue("active");
    stop.mockResolvedValue({ ok: false, why: "no GitHub token is saved here" });
    lastAutomatic = before(3 * 24 * 60);
    expect(await run()).toMatchObject({ did: "ran" });
    expect(begun()).toEqual(NOW);
  });

  it("runs when GitHub gives no answer, because both ways claim a workout before they send it", async () => {
    state.mockResolvedValue("unknown");
    expect(await run()).toMatchObject({ did: "ran" });
    expect(stop).not.toHaveBeenCalled();
  });

  it("counts an attempt that broke, so a broken account is not asked every half hour", async () => {
    wait.mockRejectedValueOnce(new Error("Garmin refused"));
    await expect(run()).rejects.toThrow("Garmin refused");
    expect(kept().lastRun).toBe(NOW.toISOString());
    expect(await run()).toEqual({ did: "not-due" });
  });
});

describe("autoSyncSwitchedOff", () => {
  it("ends the old workflow too, and forgets where the automatic sync began", async () => {
    rows.set("auto_sync_state", { from: before(9000).toISOString(), lastRun: before(10).toISOString(), oldWay: null });
    state.mockResolvedValue("active");
    await autoSyncSwitchedOff(sql, NOW);
    expect(stop).toHaveBeenCalled();
    expect(kept()).toEqual({ from: null, lastRun: null, oldWay: { state: "stopped", at: NOW.toISOString() } });
    // Switched on again a month later, it begins there.
    await runScheduledSync(sql, { now: new Date(NOW.getTime() + 30 * 86_400_000) });
    expect(begun()).toEqual(new Date(NOW.getTime() + 30 * 86_400_000));
  });

  it("asks GitHub nothing on a server of your own", async () => {
    vi.stubEnv("VERCEL", "");
    await autoSyncSwitchedOff(sql, NOW);
    expect(state).not.toHaveBeenCalled();
  });
});
