import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ledgerSql } from "@/lib/test-ledger-sql";

const db = vi.hoisted(() => ({ sql: null as unknown }));
vi.mock("@/lib/db", () => ({ getDb: () => db.sql }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error("not found");
  },
}));
// The page calls connection() off demo to force a dynamic render; it throws
// outside a request scope, so stub it to a no-op for this unit render.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

import WorkoutPage from "./page";

/** The page of a workout keeps the day it was sent, and says when it was sent again (#709). */
const row = (over: Record<string, unknown> = {}) => ({
  hevy_id: "w1",
  title: "Push",
  synced_at: new Date("2026-10-07T10:56:00Z"),
  resynced_at: null,
  garmin_activity_id: "4242",
  status: "success",
  ...over,
});
let queries: string[];
function withRows(rows: Array<Record<string, unknown>>) {
  const l = ledgerSql(rows);
  db.sql = l.sql;
  queries = l.queries;
}
const render = async () => renderToStaticMarkup(await WorkoutPage({ params: Promise.resolve({ hevyId: "w1" }) }));

beforeEach(() => withRows([row()]));

describe("one workout: sent again", () => {
  it("reads when it was sent again", async () => {
    await render();
    expect(queries.find((q) => q.includes("FROM synced_workouts s"))).toMatch(/resynced_at/);
  });

  it("says nothing about it on a workout that was sent once", async () => {
    const html = await render();
    expect(html).toContain("Sent to Garmin on");
    expect(html).not.toMatch(/resynced/);
  });

  it("says it after the first day", async () => {
    withRows([row({ resynced_at: new Date("2026-10-09T14:52:00Z") })]);
    const html = await render();
    expect(html.indexOf("Oct 7, 2026")).toBeGreaterThan(-1);
    expect(html.indexOf("Oct 7, 2026")).toBeLessThan(html.indexOf("resynced"));
  });

  it("a workout that nobody knows is not found", async () => {
    withRows([]);
    await expect(render()).rejects.toThrow("not found");
  });
});

describe("one workout: what went wrong", () => {
  const stuck = (over: Record<string, unknown>) => {
    const l = ledgerSql([], [{ hevy_id: "w1", phase: "failed", last_error: null, garmin_activity_id: null, created_at: "2026-10-07T10:56:00Z", payload: { title: "Push" }, ...over }]);
    db.sql = l.sql;
  };

  it("a failed upload says so in the title, and offers to try again", async () => {
    stuck({ last_error: "HTTP 429 Too Many Requests" });
    const html = await render();
    expect(html).toContain("Push did not reach Garmin");
    expect(html).toContain("Garmin takes no more uploads for now.");
    expect(html).toContain("HTTP 429 Too Many Requests");
    expect(html).toContain("Try again");
  });

  it("an upload that goes on by itself is on its way, and is no trouble", async () => {
    stuck({ phase: "processing" });
    const html = await render();
    expect(html).toContain("Push waits");
    expect(html).toContain("It is on its way to Garmin.");
    expect(html).not.toContain("did not reach Garmin");
  });
});
