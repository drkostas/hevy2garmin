import { describe, expect, it } from "vitest";

import { workoutBadge, workoutLine } from "./workout-text";

describe("workoutLine", () => {
  it("says the day and the calories", () => {
    expect(workoutLine({ synced_at: "2026-03-20T12:00:00Z", calories: 412 })).toBe("Mar 20 · 412 kcal");
  });
  it("leaves out what the server does not know", () => {
    expect(workoutLine({ synced_at: "2026-03-20T12:00:00Z", calories: 0 })).toBe("Mar 20");
    expect(workoutLine({ synced_at: null, calories: 412 })).toBe("412 kcal");
    expect(workoutLine({ synced_at: "not a date", calories: null })).toBe("—");
  });
});

describe("workoutBadge", () => {
  it("names every status, and a new one by its own word", () => {
    expect(["success", "manual", "skipped", "failed"].map((s) => workoutBadge(s).label)).toEqual(["Uploaded", "Marked synced", "Skipped", "Failed"]);
    expect(workoutBadge("paused")).toEqual({ label: "paused", tone: "neutral" });
  });
});
