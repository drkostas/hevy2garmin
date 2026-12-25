import { describe, expect, it } from "vitest";
import { NO_STATE } from "../auto-sync";
import { autoSyncWords } from "./auto-sync-words";

const NOW = new Date("2026-12-25T12:00:00.000Z");
const on = { enabled: true, intervalMinutes: 120 };
const off = { enabled: false, intervalMinutes: 120 };
const REPO = "someone/hevy2garmin";
const at = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const say = (plan: typeof on, state: Partial<typeof NO_STATE> = {}) => autoSyncWords(plan, { ...NO_STATE, ...state }, REPO, "UTC", NOW);

describe("autoSyncWords", () => {
  it("says when it last looked", () => {
    expect(say(on, { lastRun: at(60) }).text).toMatch(/^It last looked on .* at 11:00\.$/);
  });

  it("does not call a timer that stopped a working one", () => {
    expect(say(on, { lastRun: at(120 + 91) }).text).toContain("longer ago than it should be");
    expect(say(on, { lastRun: at(120 + 89) }).text).not.toContain("longer ago");
  });

  it("says what the first run will take", () => {
    expect(say(on).text).toContain("starts within half an hour");
    expect(say(off).text).toBe("Workouts wait until you press Sync now.");
  });

  it("tells that hevy2garmin pressed the switch on GitHub, and when", () => {
    const { text, link } = say(on, { lastRun: at(5), oldWay: { state: "stopped", at: at(60 * 24 * 3) } });
    expect(text).toMatch(/hevy2garmin switched the old way on GitHub off on .*22/);
    expect(link).toBeNull();
  });

  it("says why the old way still runs and links to its switch, also while the setting is off", () => {
    const oldWay = { state: "runs", at: at(5), why: "no GitHub token is saved here" } as const;
    for (const plan of [on, off]) {
      const { text, link } = say(plan, { oldWay });
      expect(text).toContain("because no GitHub token is saved here");
      expect(link?.href).toBe("https://github.com/someone/hevy2garmin/actions/workflows/sync.yml");
    }
  });
});
