import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/plan/replacements/route";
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

afterEach(() => vi.unstubAllEnvs());

it("offers other exercises in the demo, where no database is", async () => {
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("DATABASE_URL", "");
  const v = demoPlan(), ask = async (q: string) => (await GET(new Request(`http://x/api/plan/replacements?${q}`))).json();
  const got = await ask(`workout=2&from=${encodeURIComponent(v.today.lifts[0]!.name)}`);
  expect(got.ok).toBe(true);
  expect(got.replacements.length).toBeGreaterThan(1);
  expect(await ask("workout=9&from=Squat")).toEqual({ ok: true, replacements: [] });
});
