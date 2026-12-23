/**
 * Dates on the pages that render on the server (#882).
 *
 * `toLocaleString` with no zone uses the zone of the server process, which is
 * not where the person is. A server in UTC showed a sync at 16:30 in Berlin as
 * 03:30 PM, while the Workouts page, which formats in the browser, showed the
 * same instant as 04:30 PM. The profile already holds the person's zone, from
 * Settings or from the time zone step of Setup, so these pages format in it.
 *
 * With no saved zone, or one the runtime does not know, the zone is left out
 * and the output is what it was before.
 */
import { isValidTimeZone } from "./timezone";
import type { Sql } from "./pending-store";

/** What a missing or unreadable date shows as. */
export const NO_DATE = "\u2014";

/**
 * `short` is "Dec 23, 04:30 PM", for a list where the year is plain.
 * `full` adds the year. `date` is the day alone.
 */
export type WhenStyle = "short" | "full" | "date";

const STYLES: Record<WhenStyle, Intl.DateTimeFormatOptions> = {
  short: { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  full: { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  date: { year: "numeric", month: "short", day: "numeric" },
};

/**
 * The saved zone when the runtime knows it, else undefined.
 *
 * A zone saved before the settings route checked it (#640) can be a typo, and
 * `toLocaleString` throws on one, so nothing reaches a formatter unchecked.
 */
export function displayZone(saved: unknown): string | undefined {
  if (typeof saved !== "string") return undefined;
  const zone = saved.trim();
  return zone && isValidTimeZone(zone) ? zone : undefined;
}

/** The zone saved in the profile. Never throws: no table or no row means no zone. */
export async function loadDisplayZone(sql: Sql): Promise<string | undefined> {
  const rows = (await sql`SELECT value FROM app_cache WHERE key = 'user_profile' LIMIT 1`.catch(
    () => [] as Array<{ value: unknown }>,
  )) as Array<{ value: unknown }>;
  const value = rows[0]?.value;
  return displayZone(value && typeof value === "object" ? (value as { timezone?: unknown }).timezone : undefined);
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** One instant as text, in `timeZone` when given and in the server's zone when not. */
export function formatWhen(
  value: string | Date | null | undefined,
  timeZone: string | undefined,
  style: WhenStyle = "full",
): string {
  const d = toDate(value);
  return d ? d.toLocaleString(undefined, { ...STYLES[style], timeZone }) : NO_DATE;
}

/** The day and the time as two pieces, for a cell that may break between them and nowhere else (#883). */
export function whenParts(
  value: string | Date | null | undefined,
  timeZone: string | undefined,
): { date: string; time: string } | null {
  const d = toDate(value);
  if (!d) return null;
  return {
    date: d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone }),
    time: d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZone }),
  };
}
