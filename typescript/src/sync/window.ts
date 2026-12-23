/**
 * A sync start date, below which Hevy workouts are not sync candidates (#647).
 *
 * Anyone who used Hevy before finding this tool has a back catalogue that shows
 * as pending for ever. Many of those workouts are already on Garmin, entered by
 * hand, so the tool offers to upload things the user has already dealt with and
 * there is no way to say "start from here".
 *
 * Nothing is deleted or marked. Clearing the date brings the old workouts back
 * as candidates, which is why this filters rather than writes. The host applies
 * it where it lists candidates, so every path that reads them honours it.
 *
 * The web app kept these in `web/lib/sync-window.ts`, because putting them here
 * meant a release before its dashboard could use them. They moved here when a
 * second host needed the same rule (#825).
 */

/** A stored value that is not a date means "no window", never "drop everything". */
export function parseStartDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  // Compared against instants, so anchor at the start of that day in UTC. A
  // workout ON the start date is kept: the user picked the day they began.
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Whether one workout's start time is inside the window.
 *
 * A start time that cannot be read is INSIDE. Hiding something because its
 * timestamp could not be read would be a silent data loss, and the user would
 * have no way to discover it.
 */
export function isWithinSyncWindow(startTime: unknown, startDate: Date | null): boolean {
  if (!startDate) return true;
  if (typeof startTime !== "string" || !startTime.trim()) return true;
  const t = new Date(startTime);
  if (Number.isNaN(t.getTime())) return true;
  return t.getTime() >= startDate.getTime();
}

/** The workouts that started on or after the start date, in their order. */
export function withinSyncWindow<T>(workouts: readonly T[], startDate: Date | null): T[] {
  return workouts.filter((w) => isWithinSyncWindow((w as { start_time?: unknown }).start_time, startDate));
}
