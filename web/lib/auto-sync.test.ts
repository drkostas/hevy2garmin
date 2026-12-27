import { describe, expect, it } from "vitest";
import { autoSyncOf, autoSyncStateOf, NO_STATE } from "./auto-sync";

describe("autoSyncOf", () => {
  it("is off and every two hours before anything was saved", () => {
    expect(autoSyncOf(undefined)).toEqual({ enabled: false, intervalMinutes: 120 });
    expect(autoSyncOf({ enabled: true, interval_minutes: 60 })).toEqual({ enabled: true, intervalMinutes: 60 });
  });
});

describe("autoSyncStateOf", () => {
  it("reads back what the runs stored", () => {
    const state = { from: "2026-12-20T10:00:00.000Z", lastRun: "2026-12-25T10:00:00.000Z", oldWay: { state: "runs", at: "2026-12-25T10:00:00.000Z", why: "no GitHub token is saved here" } };
    expect(autoSyncStateOf(state)).toEqual(state);
  });

  it("leaves out what cannot be read, instead of starting a run at a wrong moment", () => {
    for (const stored of [undefined, null, "x", [], { from: "soon", lastRun: 5, oldWay: { state: "gone", at: "2026-12-25T10:00:00.000Z" } }]) {
      expect(autoSyncStateOf(stored)).toEqual(NO_STATE);
    }
  });
});
