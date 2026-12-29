import { describe, expect, it } from "vitest";
import { backFromHevy, NOBODY, offeredFacts, tryTitle, type OfferedWorkout, type Sent, type Visitor } from "./try-words";

const W: OfferedWorkout = { id: "w1", title: "Push day", start: "2026-08-01T10:00:00Z", end: "2026-08-01T10:56:00Z", exercises: 4, sets: 15 };
const hevyOnly: Visitor = { hevy: { username: "sam_lifts" }, garmin: false, workouts: [W] };
const both: Visitor = { ...hevyOnly, garmin: true };
const sent = (status: Sent["status"]): Sent => ({ status, url: null, title: "Push day" });

describe("tryTitle", () => {
  it("names the one thing to do next, and what became of the workout", () => {
    expect(tryTitle(NOBODY, false, null).title).toBe("Try it with your own workouts");
    expect(tryTitle(hevyOnly, false, null)).toEqual({ title: "Your workouts are here", under: "Hevy knows you as sam_lifts. Get a gym plan from what you did, or sign in to Garmin and send a workout there." });
    expect(tryTitle({ ...hevyOnly, hevy: { username: null } }, false, null).under).toContain("Hevy knows you. Get a gym plan");
    expect(tryTitle(both, false, null).title).toBe("Choose the workout to send");
    expect(tryTitle(both, true, null).title).toBe("On its way to Garmin");
    expect(tryTitle(both, false, sent("sent")).title).toBe("It is on Garmin");
  });
  it("claims an arrival only when the workout arrived", () => {
    for (const status of ["already_there", "processing"] as const) expect(tryTitle(both, false, sent(status)).title).not.toBe("It is on Garmin");
    expect(tryTitle(both, false, sent("already_there")).under).toContain("nothing was sent");
  });
});

describe("offeredFacts", () => {
  const facts = (w: OfferedWorkout) => offeredFacts(w, "en-GB", "UTC");
  it("says when it was and how much", () => {
    expect(facts(W)).toBe("Sat 1 Aug, 10:00, 4 exercises, 15 sets, 56 min");
    expect(facts({ ...W, exercises: 1, sets: 1 })).toContain("1 exercise, 1 set,");
  });
  it("leaves out what Hevy did not say", () => {
    expect(facts({ ...W, end: null })).toBe("Sat 1 Aug, 10:00, 4 exercises, 15 sets");
    expect(facts({ ...W, start: "soon", end: "later" })).toBe("4 exercises, 15 sets");
  });
});

it("backFromHevy knows its two words and nothing else", () => {
  expect(backFromHevy("refused")).toContain("nothing was read");
  expect(backFromHevy("failed")).toContain("did not work");
  expect(backFromHevy("<b>hello</b>")).toBeNull();
  expect(backFromHevy(null)).toBeNull();
});
