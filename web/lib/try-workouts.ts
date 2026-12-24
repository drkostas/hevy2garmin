import { HevyAuthError, HevyClient } from "hevy2garmin";

/** How many of the last workouts the page offers. */
export const OFFERED = 5;

interface Workout {
  id: string;
  title?: string | null;
  start_time: string;
  end_time?: string | null;
  exercises?: Array<{ sets?: unknown[] }>;
  [key: string]: unknown;
}

/** The visitor's last workouts, or "ended" when Hevy no longer takes the sign-in. Any other failure throws. */
export async function lastWorkouts(token: string): Promise<Workout[] | "ended"> {
  try {
    const page = await new HevyClient(undefined, undefined, { accessToken: token }).getWorkouts(1, OFFERED);
    return (page.workouts ?? []) as Workout[];
  } catch (err) {
    if (err instanceof HevyAuthError) return "ended";
    throw err;
  }
}

/** What the page shows of a workout. */
export const shown = (w: Workout) => ({
  id: String(w.id),
  title: w.title || "Workout",
  start: w.start_time,
  end: w.end_time ?? null,
  exercises: w.exercises?.length ?? 0,
  sets: (w.exercises ?? []).reduce((n, e) => n + (e.sets?.length ?? 0), 0),
});
