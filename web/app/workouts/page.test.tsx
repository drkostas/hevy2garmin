import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ledgerSql } from "@/lib/test-ledger-sql";

const db = vi.hoisted(() => ({ sql: null as unknown }));
vi.mock("@/lib/db", () => ({ getDb: () => db.sql }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
// The page calls connection() off demo to force a dynamic render; it throws
// outside a request scope, so stub it to a no-op for this unit render.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

import WorkoutsPage from "./page";

/** The page with all workouts, from the rows of the database. */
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
const render = async () => renderToStaticMarkup(await WorkoutsPage());

beforeEach(() => withRows([row()]));

describe("all workouts", () => {
  it("the newest one is first by the day it began, or by the day it was sent when that is all we know", async () => {
    await render();
    const select = queries.find((q) => q.includes("FROM synced_workouts s"))!;
    expect(select).toMatch(/ORDER BY COALESCE\(h\.start_time, s\.synced_at\) DESC/);
  });

  it("a row opens the page of its workout and says that it is on Garmin", async () => {
    const html = await render();
    expect(html).toContain('href="/workouts/w1"');
    expect(html).toContain("on Garmin");
  });

  it("a workout that was left out or added by hand says so", async () => {
    withRows([row({ status: "skipped", garmin_activity_id: null }), row({ hevy_id: "w2", status: "manual" })]);
    const html = await render();
    expect(html).toContain("left out");
    expect(html).toContain("added by you");
  });
});
