import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { later, pushAfterWorkout, run, demo } = vi.hoisted(() => ({ later: [] as unknown[], pushAfterWorkout: vi.fn(), run: vi.fn(async (): Promise<Record<string, unknown>> => ({ did: "not-due" })), demo: vi.fn(() => false) }));
vi.mock("@/lib/scheduled-sync", () => ({ runScheduledSync: run }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/demo", () => ({ demoMode: demo }));
vi.mock("@/lib/gym-plan", () => ({ pushAfterWorkout }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: (work: unknown) => void later.push(work) }));

import { maxDuration, POST } from "./route";

const timer = (type = "com.vercel.schedule.v1beta") => new Request("http://h/api/scheduled-sync", { method: "POST", headers: type ? { "ce-type": type } : {} });

beforeEach(() => {
  later.length = 0;
  run.mockClear();
  demo.mockReturnValue(false);
  vi.stubEnv("VERCEL", "1");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/scheduled-sync", () => {
  it("runs for the timer and answers what it did", async () => {
    const res = await POST(timer());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ did: "not-due" });
  });

  it("moves the gym plan on after a sync, and not when nothing was due", async () => {
    await POST(timer());
    expect(later).toEqual([]);
    run.mockResolvedValueOnce({ did: "ran", ran: 1, synced: 1, skipped: 0, failed: 0, outOfTime: false });
    await POST(timer());
    expect(later).toEqual([pushAfterWorkout]);
  });

  it("does not exist off Vercel, where the address would be public", async () => {
    vi.stubEnv("VERCEL", "");
    expect((await POST(timer())).status).toBe(404);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses a call that is not the timer's, and does nothing on the demo", async () => {
    expect((await POST(timer(""))).status).toBe(400);
    demo.mockReturnValue(true);
    expect(await (await POST(timer())).json()).toEqual({ did: "demo" });
    expect(run).not.toHaveBeenCalled();
  });

  it("answers 500 for a run that broke, so Vercel's list of runs shows it", async () => {
    run.mockResolvedValueOnce({ did: "broke", ran: 0, error: "Garmin refused" });
    expect((await POST(timer())).status).toBe(500);
    run.mockRejectedValueOnce(new Error("no database"));
    expect((await POST(timer())).status).toBe(500);
  });
});

describe("vercel.json", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8")) as { functions: Record<string, unknown>; schedules: Record<string, { schedule: string; function: string }>; crons?: unknown };

  it("lets the timer call this route, and nothing else starts it", () => {
    expect(config.schedules.sync).toEqual({ schedule: "*/30 * * * *", function: "api/scheduled-sync" });
    expect(config.functions["app/api/scheduled-sync/route.ts"]).toEqual({ experimentalTriggers: [{ type: "schedule/v1beta" }] });
    expect(config.crons).toBeUndefined();
  });

  it("leaves the last workout time to finish before the host ends the request", () => {
    expect(maxDuration).toBe(300);
  });
});
