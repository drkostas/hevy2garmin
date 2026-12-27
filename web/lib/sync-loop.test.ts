import { describe, it, expect } from "vitest";
import {
  initialLoopState,
  stepLoop,
  classifyError,
  loopPercent,
  errorHint,
  errorText,
  sendAll,
  type LoopState,
} from "./sync-loop";

function ok(result: Record<string, unknown>) {
  return { httpStatus: 200, result };
}

/** Drive a full sequence of responses through the reducer. */
function drive(seq: Array<{ httpStatus: number; result: Record<string, unknown> }>): LoopState {
  let s = { ...initialLoopState };
  for (const step of seq) {
    const { state, cont } = stepLoop(s, step);
    s = state;
    if (!cont) break;
  }
  return s;
}

describe("classifyError", () => {
  it("maps error strings to branches", () => {
    expect(classifyError("Garmin requires upload consent")).toBe("consent");
    expect(classifyError("Your Hevy API key is invalid")).toBe("hevy_key");
    expect(classifyError("Login failed: bad token")).toBe("garmin_auth");
    expect(classifyError("OAuth expired")).toBe("garmin_auth");
    expect(classifyError("kaboom")).toBe("generic");
  });
});

describe("stepLoop — clean 3-workout run", () => {
  it("counts 3 synced, seeds total, ends caught-up at 100%", () => {
    const final = drive([
      ok({ status: "synced", remaining: 2, workout: { title: "Push A" } }),
      ok({ status: "synced", remaining: 1, workout: { title: "Pull B" } }),
      ok({ status: "synced", remaining: 0, workout: { title: "Legs C" } }),
      ok({ status: "none", remaining: 0, dedupDecision: "no_candidates" }),
    ]);
    expect(final.synced).toBe(3);
    expect(final.total).toBe(3);
    expect(final.remaining).toBe(0);
    expect(final.done).toBe(true);
    expect(final.message).toBe("All caught up.");
    expect(loopPercent(final)).toBe(100);
  });

  it("finishes without a trailing none when remaining hits 0", () => {
    const final = drive([
      ok({ status: "synced", remaining: 1, workout: { title: "A" } }),
      ok({ status: "synced", remaining: 0, workout: { title: "B" } }),
    ]);
    expect(final.synced).toBe(2);
    expect(final.done).toBe(true);
  });
});

describe("stepLoop — termination branches", () => {
  it("busy (claim_lost) stops immediately", () => {
    const { state, cont } = stepLoop(initialLoopState, ok({ status: "deferred", dedupDecision: "claim_lost", remaining: 5 }));
    expect(cont).toBe(false);
    expect(state.message).toMatch(/already running/);
  });

  it("error stops and classifies the branch", () => {
    const { state, cont } = stepLoop(initialLoopState, ok({ status: "error", error: "Garmin requires upload consent" }));
    expect(cont).toBe(false);
    expect(state.errorKind).toBe("consent");
    expect(errorHint(state.errorKind!)).toMatch(/consent/i);
  });

  it("401 stops with an unauthorized prompt before any work", () => {
    const { state, cont } = stepLoop(initialLoopState, { httpStatus: 401, result: {} });
    expect(cont).toBe(false);
    expect(state.errorKind).toBe("unauthorized");
    expect(state.message).toMatch(/Sign in/);
  });

  it("nothing to sync (immediate none) → caught up, 0 synced", () => {
    const { state, cont } = stepLoop(initialLoopState, ok({ status: "none", remaining: 0, dedupDecision: "no_candidates" }));
    expect(cont).toBe(false);
    expect(state.synced).toBe(0);
    expect(state.message).toBe("All caught up.");
  });

  it("a mid-run error after one synced keeps the synced count", () => {
    const final = drive([
      ok({ status: "synced", remaining: 2, workout: { title: "A" } }),
      ok({ status: "error", error: "Login failed" }),
      ok({ status: "synced", remaining: 0 }), // never reached
    ]);
    expect(final.synced).toBe(1);
    expect(final.errorKind).toBe("garmin_auth");
  });
});

describe("loopPercent", () => {
  it("is 0 before the total is known", () => {
    expect(loopPercent(initialLoopState)).toBe(0);
  });
});

describe("errorText", () => {
  // #715: the generic hint used to replace the server message, so a failed
  // run said only "Something went wrong" and nobody could tell what failed.
  it("keeps the server message for a generic error", () => {
    const { state } = stepLoop(initialLoopState, { httpStatus: 504, result: {} });
    expect(errorText(state.errorKind!, state.message)).toBe(
      "Something went wrong during the sync. Sync failed (504).",
    );
  });

  it("keeps the engine's error text for a generic error", () => {
    const { state } = stepLoop(initialLoopState, ok({ status: "error", error: "Hevy API returned 429" }));
    expect(errorText(state.errorKind!, state.message)).toBe(
      "Something went wrong during the sync. Hevy API returned 429",
    );
  });

  it("shows only the actionable hint for the known kinds", () => {
    const { state } = stepLoop(initialLoopState, ok({ status: "error", error: "Garmin requires upload consent" }));
    expect(errorText(state.errorKind!, state.message)).toBe(errorHint("consent"));
  });

  it("falls back to the hint when there is no message", () => {
    expect(errorText("generic", null)).toBe(errorHint("generic"));
  });
});

describe("sendAll", () => {
  /** Answers one after the other, and what was asked. */
  const server = (...said: Array<{ status: number; data: unknown } | Error>) => {
    const asked: Array<[string, object]> = [];
    const post = async (path: string, body: object) => {
      asked.push([path, body]);
      const next = path.startsWith("/api/sync-one") ? said.shift() : { status: 200, data: { ok: true } };
      if (next instanceof Error) throw next;
      return next ?? { status: 200, data: { status: "none" } };
    };
    return { post, asked };
  };
  const sent = (remaining: number, title: string) => ({ status: 200, data: { status: "synced", remaining, workout: { title } } });

  it("sends one after the other, shows each step and writes one row for all", async () => {
    const { post, asked } = server(sent(1, "Push A"), sent(0, "Pull A"));
    const shown: LoopState[] = [];
    const end = await sendAll({ post, show: (s) => shown.push(s), stopped: () => false });
    expect(end).toMatchObject({ synced: 2, remaining: 0, done: true, message: "All caught up." });
    expect(shown.map((s) => s.synced)).toEqual([0, 1, 2, 2]);
    expect(asked.map(([path]) => path)).toEqual(["/api/sync-one?live=1&batch=1", "/api/sync-one?live=1&batch=1", "/api/sync-run"]);
    expect(asked.at(-1)?.[1]).toEqual({ synced: 2, skipped: 0, failed: 0 });
  });

  it("stops before the next one when it is asked to", async () => {
    let stop = false;
    const { post, asked } = server(sent(5, "Push A"), sent(4, "Pull A"));
    const end = await sendAll({ post, show: (s) => (stop = s.synced === 1), stopped: () => stop });
    expect(end.message).toBe("Stopped after 1. The others still wait.");
    expect(asked).toHaveLength(2);
  });

  it("ends with the reason when the network or the answer is broken", async () => {
    const cut = server(sent(5, "Push A"), new Error("Network request failed"));
    expect(await sendAll({ post: cut.post, show: () => {}, stopped: () => false })).toMatchObject({ synced: 1, errorKind: "generic", message: "Network request failed" });
    expect(cut.asked.at(-1)).toEqual(["/api/sync-run", { synced: 1, skipped: 0, failed: 1 }]);
    const empty = server({ status: 502, data: null });
    expect(await sendAll({ post: empty.post, show: () => {}, stopped: () => false })).toMatchObject({ errorKind: "generic", message: "Sync failed (502)." });
  });

  it("does not go on for ever with a server that never says none", async () => {
    let asked = 0;
    const post = async () => (asked++, { status: 200, data: { status: "synced", remaining: 1 } });
    expect((await sendAll({ post, show: () => {}, stopped: () => false })).synced).toBe(500);
    expect(asked).toBe(501);
  });
});
