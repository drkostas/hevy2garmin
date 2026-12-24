import type { HevyStatus, MappingsData, WorkoutsData } from "../src/lib/api";

/**
 * The answers of the example server behind the pictures (pictures-on-android.mjs). Everything here is
 * invented. The dates are fixed, so two runs show the same text and only the look can differ. The
 * type check compares each answer with the type the app reads it as.
 */
const status = {
  hevyConnected: true,
  garminConnected: true,
  totalSynced: 128,
  syncedThisWeek: 3,
  recent: [
    { title: "Push day", date: "2026-03-20T12:00:00Z", kcal: 412, exercises: 6, sets: 21, synced: true, status: "success" },
    { title: "Pull day", date: "2026-03-18T12:00:00Z", kcal: 387, exercises: 5, sets: 18, synced: true, status: "success" },
    { title: "Leg day with a long name that does not fit on one line", date: "2026-03-16T12:00:00Z", kcal: 524, exercises: 7, sets: 24, synced: false, status: "pending" },
    { title: "Upper body", date: "2026-03-13T12:00:00Z", kcal: 356, exercises: 5, sets: 16, synced: true, status: "success" },
    { title: "Full body", date: "2026-03-11T12:00:00Z", kcal: 478, exercises: 8, sets: 22, synced: true, status: "success" },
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
