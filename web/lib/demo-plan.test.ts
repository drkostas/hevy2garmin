import { expect, it } from "vitest";
import { demoPlan, demoQuestions } from "./demo-plan";

it("shows a whole plan without a database, with legs that wait for a run", () => {
  const v = demoPlan();
  expect(v.moved).toMatchObject({ did: "ran", minutes: 42, legs: 1 });
  expect(v.today.name).toBe("Upper body, lat pulldown and shoulder press");
  expect(v.today.lifts.length).toBeGreaterThan(2);
  for (const l of v.today.lifts) expect(l.kg, l.title).toBeGreaterThan(0);
  expect(v.today.lifts.some((l) => l.change === "up")).toBe(true);
  expect(v.hevy).toMatchObject({ gone: [], old: [], failed: false });
  expect(v.hevy!.ready).toHaveLength(6);
  expect(demoPlan({ workout: 1, minutes: 30 }).today.name).toMatch(/^Legs/);
  expect(demoQuestions().exercises).toContain("Squat (Barbell)");
});
