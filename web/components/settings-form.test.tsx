import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { SettingsForm } from "./settings-form";

/** The Settings form's "Send photos" switch (#237). */
const props = (photosEnabled: boolean): Parameters<typeof SettingsForm>[0] => ({
  hasTimer: true,
  autoSyncSays: { text: "Workouts wait until you press Sync now.", link: null },
  autoSyncEnabled: false,
  autoSyncInterval: 120,
  hrFusionEnabled: true,
  photosEnabled,
  mergeWatchStrategy: "merge",
  weightKg: null,
  birthYear: null,
  sex: null,
  vo2max: null,
  timezone: null,
  mergeMode: true,
  descriptionEnabled: true,
  mergeOverlapPct: null,
  mergeMaxDriftMin: null,
  mergeActivityTypes: ["strength_training"],
  workingSetSeconds: null,
  warmupSetSeconds: null,
  restBetweenSetsSeconds: null,
  restBetweenExercisesSeconds: null,
  syncStartDate: null,
});

/** The checkbox that belongs to the label `text`. */
function checkbox(html: string, text: string): string {
  const at = html.indexOf(`>${text}<`);
  expect(at).toBeGreaterThan(-1);
  return html.slice(at).match(/<input type="checkbox"[^>]*>/)![0];
}

describe("SettingsForm: the photos of a workout", () => {
  it("shows the switch, on, with what it does", () => {
    const html = renderToStaticMarkup(<SettingsForm {...props(true)} />);
    expect(checkbox(html, "Send photos")).toMatch(/checked=""/);
    expect(html).toContain("Videos are not synced.");
  });

  it("shows it off when the user turned it off", () => {
    const html = renderToStaticMarkup(<SettingsForm {...props(false)} />);
    expect(checkbox(html, "Send photos")).not.toMatch(/checked/);
  });
});

describe("SettingsForm: weight units", () => {
  // Every sync honours the saved unit now, the scheduled one too (#874).
  it("says the unit applies to future syncs, with no exception for a schedule", () => {
    const html = renderToStaticMarkup(<SettingsForm {...props(true)} />);
    expect(html).toContain("Save to apply to future syncs and resyncs.");
    expect(html).not.toContain("kilograms.");
  });
});

describe("Sync by itself", () => {
  const html = (more: Partial<Parameters<typeof SettingsForm>[0]>) => renderToStaticMarkup(<SettingsForm {...props(true)} {...more} />);

  it("says what the automatic sync did, with the way to GitHub's switch when that is needed", () => {
    const page = html({ autoSyncEnabled: true, autoSyncSays: { text: "GitHub still does this for you.", link: { href: "https://github.com/someone/hevy2garmin/actions/workflows/sync.yml", label: "Switch it off on GitHub" } } });
    expect(page).toContain("GitHub still does this for you.");
    expect(page).toContain('href="https://github.com/someone/hevy2garmin/actions/workflows/sync.yml"');
  });

  it("offers no switch where nothing would read it", () => {
    const page = html({ hasTimer: false });
    expect(page).toContain("This server has no timer of its own");
    expect(page).not.toContain("How often");
  });
});
