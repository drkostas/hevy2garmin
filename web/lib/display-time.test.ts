import { describe, expect, it } from "vitest";
import { NO_DATE, displayZone, formatWhen, loadDisplayZone, whenParts } from "./display-time";
import type { Sql } from "./pending-store";

/**
 * The server pages showed every time in the zone of the server process (#882).
 *
 * The instant below is 15:30 in UTC, 16:30 in Berlin and 05:30 on the next day
 * on Kiritimati, so a formatter that ignores the zone cannot pass all three,
 * whatever zone the test itself runs in.
 */
const INSTANT = "2026-12-23T15:30:00Z";

/** A stand-in for the database that answers every query with `rows`, or fails. */
const fakeSql = (rows: unknown[] | Error): Sql =>
  ((() => (rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows))) as unknown) as Sql;

describe("formatWhen", () => {
  it("formats the same instant in the zone it is given", () => {
    expect(formatWhen(INSTANT, "UTC", "short")).toBe("Dec 23, 03:30 PM");
    expect(formatWhen(INSTANT, "Europe/Berlin", "short")).toBe("Dec 23, 04:30 PM");
    expect(formatWhen(INSTANT, "Pacific/Kiritimati", "short")).toBe("Dec 24, 05:30 AM");
  });

  it("keeps the earlier output when there is no zone", () => {
    const d = new Date(INSTANT);
    expect(formatWhen(INSTANT, undefined, "short")).toBe(
      d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }),
    );
    expect(formatWhen(INSTANT, undefined)).toBe(
      d.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    );
  });

  it("adds the year in the full style and drops the time in the date style", () => {
    expect(formatWhen(INSTANT, "Europe/Berlin")).toBe("Dec 23, 2026, 04:30 PM");
    expect(formatWhen(INSTANT, "Pacific/Kiritimati", "date")).toBe("Dec 24, 2026");
  });

  it("takes a Date as well as text", () => {
    expect(formatWhen(new Date(INSTANT), "Europe/Berlin", "short")).toBe("Dec 23, 04:30 PM");
  });

  it("shows a dash for a missing or unreadable value", () => {
    expect(formatWhen(null, "Europe/Berlin")).toBe(NO_DATE);
    expect(formatWhen(undefined, undefined)).toBe(NO_DATE);
    expect(formatWhen("", "Europe/Berlin")).toBe(NO_DATE);
    expect(formatWhen("not a date", "Europe/Berlin")).toBe(NO_DATE);
  });
});

describe("whenParts", () => {
  it("gives the day and the time of the zone as two pieces", () => {
    expect(whenParts(INSTANT, "Pacific/Kiritimati")).toEqual({ date: "Dec 24", time: "05:30 AM" });
    expect(whenParts(INSTANT, "UTC")).toEqual({ date: "Dec 23", time: "03:30 PM" });
  });

  it("gives nothing for a missing or unreadable value", () => {
    expect(whenParts(null, "UTC")).toBeNull();
    expect(whenParts("not a date", undefined)).toBeNull();
  });
});

describe("displayZone", () => {
  it("keeps a zone the runtime knows", () => {
    expect(displayZone("Europe/Berlin")).toBe("Europe/Berlin");
    expect(displayZone("  Asia/Calcutta ")).toBe("Asia/Calcutta");
  });

  it("drops a typo, so a formatter never throws on it", () => {
    expect(displayZone("Europe/Berlni")).toBeUndefined();
    expect(() => formatWhen(INSTANT, displayZone("Europe/Berlni"))).not.toThrow();
  });

  it("drops what is not text or is empty", () => {
    expect(displayZone(undefined)).toBeUndefined();
    expect(displayZone(null)).toBeUndefined();
    expect(displayZone(120)).toBeUndefined();
    expect(displayZone("   ")).toBeUndefined();
  });
});

describe("loadDisplayZone", () => {
  it("reads the zone from the stored profile", async () => {
    expect(await loadDisplayZone(fakeSql([{ value: { timezone: "Europe/Berlin", weight_kg: 80 } }]))).toBe(
      "Europe/Berlin",
    );
  });

  it("has no zone when the profile has none, or holds a typo", async () => {
    expect(await loadDisplayZone(fakeSql([{ value: { weight_kg: 80 } }]))).toBeUndefined();
    expect(await loadDisplayZone(fakeSql([{ value: { timezone: "Europe/Berlni" } }]))).toBeUndefined();
    expect(await loadDisplayZone(fakeSql([]))).toBeUndefined();
  });

  it("has no zone when the query fails, and does not throw", async () => {
    expect(await loadDisplayZone(fakeSql(new Error("relation app_cache does not exist")))).toBeUndefined();
  });
});
