import type { HevyStatus, MappingsData, WorkoutsData } from "../src/lib/api";

/**
 * The example data behind the pictures of the app (.github/workflows/app-pictures.yml). Everything here
 * is invented. The dates are fixed, so two runs show the same text and only the look can differ.
 *
 * The type check compares each answer with the type the app reads it as, and
 * web/app/api/phone-app.test.ts with what the server really sends. What each field of `screens` means
 * stands in app-pictures/pictures.mjs of soma-style.
 */
const status = {
  hevyConnected: true,
  garminConnected: true,
  totalSynced: 128,
  syncedThisWeek: 3,
  recent: [
    { hevy_id: "example-2", title: "Push day", synced_at: "2026-03-20T12:00:00Z", calories: 412, status: "success" },
    { hevy_id: "example-3", title: "Pull day", synced_at: "2026-03-18T12:00:00Z", calories: 387, status: "manual" },
    { hevy_id: "example-6", title: "Leg day with a long name that does not fit on one line", synced_at: "2026-03-16T12:00:00Z", calories: 524, status: "success" },
    { hevy_id: "example-5", title: "Upper body", synced_at: "2026-03-13T12:00:00Z", calories: 356, status: "failed" },
    { hevy_id: "example-7", title: "Full body", synced_at: "2026-03-11T12:00:00Z", calories: 478, status: "success" },
  ],
} satisfies HevyStatus;

const workout = { resynced_at: null, garmin_activity_id: null, detail: null, kind: "terminal" as const };
const workouts = {
  dbConfigured: true,
  workouts: [
    { ...workout, hevy_id: "example-1", title: "Leg day", synced_at: null, calories: null, avg_hr: null, status: "uploading", kind: "pending" as const, detail: "Waiting for Garmin" },
    { ...workout, hevy_id: "example-2", title: "Push day", synced_at: "2026-03-20T13:05:00Z", calories: 412, avg_hr: 118, garmin_activity_id: "1001", status: "success" },
    { ...workout, hevy_id: "example-3", title: "Pull day", synced_at: "2026-03-18T13:10:00Z", calories: 387, avg_hr: 112, garmin_activity_id: "1002", status: "manual" },
    { ...workout, hevy_id: "example-4", title: "Stretching", synced_at: "2026-03-17T08:00:00Z", calories: null, avg_hr: null, status: "skipped" },
    { ...workout, hevy_id: "example-5", title: "Upper body", synced_at: "2026-03-13T13:20:00Z", calories: 356, avg_hr: 109, status: "failed", detail: "Garmin did not accept the file" },
  ],
} satisfies WorkoutsData;

const mappings = {
  dbConfigured: true,
  customCount: 2,
  builtinCount: 438,
  custom: [
    { hevy_name: "Sled Push", category: 32, subcategory: 5 },
    { hevy_name: "Landmine Press", category: 24, subcategory: 11 },
  ],
  sample: [
    { name: "Bench Press (Barbell)", category: 0, categoryName: "Bench Press" },
    { name: "Squat (Barbell)", category: 28, categoryName: "Squat" },
    { name: "Deadlift (Barbell)", category: 8, categoryName: "Deadlift" },
  ],
} satisfies MappingsData;

export const answers: Record<string, unknown> = {
  "/api/hevy/status": status,
  "/api/workouts": workouts,
  "/api/mappings": mappings,
};

export const screens = [
  { name: "1-sync", tab: "Sync", shows: ["Sync status", "Garmin connected", "128"] },
  { name: "2-workouts", tab: "Workouts", shows: ["Marked synced", "Garmin did not accept the file"] },
  { name: "3-history", tab: "History", shows: ["Total kcal", "Full body"] },
  { name: "4-mappings", tab: "Mappings", shows: ["438", "Sled Push", "Bench Press (Barbell)"] },
  { name: "5-settings", tab: "Settings", shows: ["Connections", "Refresh status", "128"] },
  { name: "6-back-from-settings", back: true, shows: [] },
];

export const failing = { name: "7-error", shows: ["HTTP 500"] };
