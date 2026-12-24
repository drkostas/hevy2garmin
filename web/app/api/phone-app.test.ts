import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * The phone app has types of its own for what these routes send, and its pictures show example data made
 * after those types. When the two differ, every check of the app stays green and a real phone shows
 * "undefined" (#913). So the example data is compared here with what the server really sends.
 */
const ROW = { hevy_id: "w1", title: "Push day", synced_at: "2026-03-20T12:00:00Z", resynced_at: null, calories: 412, avg_hr: 118, garmin_activity_id: "1", status: "success" };
vi.mock("@/lib/db", () => ({
  getDb: () => async (parts: TemplateStringsArray) => {
    const query = parts.join("?");
    if (query.includes("count(*)")) return [{ total: 128, week: 3 }];
    if (query.includes("FROM synced_workouts")) return [ROW];
    if (query.includes("FROM pending_uploads")) return [{ hevy_id: "w2", phase: "uploading", next_step: null, last_error: null, garmin_activity_id: null, created_at: ROW.synced_at, payload_title: "Leg day" }];
    if (query.includes("FROM custom_mappings")) return [{ hevy_name: "Sled Push", category: 32, subcategory: 5 }];
    return [];
  },
}));

import { GET as status } from "./hevy/status/route";
import { GET as mappings } from "./mappings/route";
import { GET as workouts } from "./workouts/route";

/** The names in an answer. The elements of a list count together, because one may leave a name out. */
function names(value: unknown): unknown {
  if (Array.isArray(value)) return [names(Object.assign({}, ...value))];
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, names(v)]));
  return "a value";
}

// Read by its path, so the type check of web/ does not follow it into the app and its packages.
const { answers } = await import(path.resolve(__dirname, "../../../universal/scripts/pictures-data.ts"));

describe("the example data of the phone app", () => {
  it.each([
    ["/api/hevy/status", status],
    ["/api/workouts", workouts],
    ["/api/mappings", mappings],
  ])("has the names that %s sends", async (route, GET) => {
    const sent = await (await GET()).json();
    expect(names(answers[route])).toEqual(names(sent));
  });

  it("covers every route the app reads", () => {
    expect(Object.keys(answers).sort()).toEqual(["/api/hevy/status", "/api/mappings", "/api/workouts"]);
  });
});
