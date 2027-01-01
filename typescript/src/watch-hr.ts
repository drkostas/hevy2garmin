/**
 * Garmin's daily heart rate around one workout, and whether the watch still has
 * to send it (#809).
 *
 * The feed is the last source of heart rate, and the only one for a workout the
 * watch never recorded as an activity. Two things about it are easy to miss.
 *
 * A day in the feed is the user's local day, while a Hevy workout carries UTC
 * times. For an evening workout in New York the UTC day is already the next
 * one, so asking for it returns the wrong readings or none.
 *
 * And the feed holds only what the watch has sent. An upload is made once, so a
 * workout uploaded before the watch has synced stays without heart rate.
 */

/** One reading: [epoch ms, bpm]. */
export type Reading = [number, number | null];

/** Reads one day of the feed. Null means that Garmin could not be asked. */
export type ReadDay = (date: string) => Promise<Reading[] | null>;

/** How long after its end a workout waits for the watch, in minutes. */
export const WATCH_WAIT_MINUTES = 24 * 60;

/** The feed has a reading about every two minutes, so the last one may sit just before the end. */
const SLACK_MS = 3 * 60_000;

const DAY_MS = 86_400_000;

function worn(readings: Reading[]): Reading[] {
  return readings.filter((r) => Array.isArray(r) && typeof r[0] === "number" && r[1] != null);
}

export interface WindowReadings {
  readings: Reading[];
  /** A day could not be read, so what is missing is not known to be missing. */
  failed: boolean;
}

/**
 * The readings that can belong to the workout.
 *
 * Asks for the UTC day of the start, and for the days beside it only when that
 * day does not cover the workout to its end. So a workout whose UTC day is also
 * the local day still costs one call.
 */
export async function readAroundWorkout(readDay: ReadDay, start: Date, end: Date): Promise<WindowReadings> {
  const day = (offset: number) => new Date(start.getTime() + offset * DAY_MS).toISOString().slice(0, 10);
  const first = await readDay(day(0));
  const own = worn(first ?? []);
  const inside = own.some(([t]) => t >= start.getTime() && t <= end.getTime());
  if (inside && !endsBefore(own, end)) return { readings: own, failed: false };

  const before = await readDay(day(-1));
  const after = await readDay(day(1));
  return {
    readings: [...worn(before ?? []), ...own, ...worn(after ?? [])].sort((a, b) => a[0] - b[0]),
    failed: first === null || before === null || after === null,
  };
}

function endsBefore(readings: Reading[], end: Date): boolean {
  const newest = readings.reduce((max, [t]) => Math.max(max, t), -Infinity);
  return newest < end.getTime() - SLACK_MS;
}

/**
 * Whether the watch has not sent the end of the workout yet.
 *
 * No reading at all means no watch to wait for, unless a day could not be read.
 */
export function watchStillToSend(found: WindowReadings, end: Date): boolean {
  if (!found.readings.length) return found.failed;
  return endsBefore(found.readings, end);
}
