import { NO_DATE, whenParts } from "@/lib/display-time";

/**
 * A day and a time that may break between the two and never inside either (#883).
 *
 * In a narrow table cell the plain text broke wherever it could, so the sync
 * log on a phone showed one date on four lines. Each piece keeps its own words
 * together, and the one place left to break is the space between them.
 */
export function WhenText({ value, timeZone }: { value: string | Date | null; timeZone?: string }) {
  const parts = whenParts(value, timeZone);
  if (!parts) return <>{NO_DATE}</>;
  return (
    <>
      <span className="whitespace-nowrap">{parts.date},</span>{" "}
      <span className="whitespace-nowrap">{parts.time}</span>
    </>
  );
}
