/**
 * Whether a synced workout was edited in Hevy after it synced (#701).
 *
 * The host records Hevy's `updated_at` for the version it synced, and later
 * compares it with the workout's current `updated_at`, from a fresh read or from
 * Hevy's workout events. Built to fail towards "not edited": a wrong answer
 * sends the user to resync a workout that has not changed, while a missed one
 * only leaves things as they were.
 *
 * The web app kept this comparison in `web/lib/edited-workouts.ts`. It moved
 * here when a second host needed it (#825).
 */
import { toUtcDate } from "../match";

/**
 * A timestamp as whole seconds since the epoch, or null when it cannot be read.
 *
 * Read through `toUtcDate`, which takes a string with no zone as UTC rather than
 * as the server's local time. Postgres's own text form, `2026-09-20 12:00:00+00`,
 * is beyond it and carries its zone, so a string with an explicit zone falls back
 * to `Date`. Whole seconds, because the same instant is stored with and without
 * its milliseconds depending on what wrote it, and comparing milliseconds would
 * flag an unchanged workout whenever the stored copy had lost them. Only an edit
 * within the same second as the synced version goes unseen.
 */
export function timestampSeconds(value: Date | string | null | undefined): number | null {
  if (value == null) return null;
  const d =
    value instanceof Date
      ? value
      : toUtcDate(value) ?? (/(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(value) ? new Date(value) : null);
  const ms = d?.getTime();
  return ms == null || Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

/**
 * True when the workout's current `updated_at` is later than the one recorded
 * when it synced. False when either cannot be read, so a workout whose synced
 * version was never recorded is never reported as edited.
 */
export function editedSinceSync(
  updatedAt: Date | string | null | undefined,
  syncedUpdatedAt: Date | string | null | undefined,
): boolean {
  const now = timestampSeconds(updatedAt);
  const synced = timestampSeconds(syncedUpdatedAt);
  return now != null && synced != null && now > synced;
}
