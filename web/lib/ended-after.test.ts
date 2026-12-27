import { describe, expect, it } from "vitest";
import { endedAfter } from "./sync-window";

describe("endedAfter", () => {
  const moment = new Date("2026-12-25T10:00:00.000Z");
  const w = (id: string, start_time?: string, end_time?: string) => ({ id, start_time, end_time });
  const ids = (list: ReturnType<typeof w>[]) => endedAfter(list, moment).map((x) => x.id);

  it("looks at the end, so a workout that was going on at the moment counts", () => {
    expect(ids([w("during", "2026-12-25T09:30:00Z", "2026-12-25T10:30:00Z"), w("before", "2026-12-25T08:00:00Z", "2026-12-25T09:59:00Z")])).toEqual(["during"]);
  });
  it("takes the start when Hevy gives no end, and keeps what has neither", () => {
    expect(ids([w("late", "2026-12-25T11:00:00Z"), w("early", "2026-12-25T09:00:00Z"), w("unknown")])).toEqual(["late", "unknown"]);
  });
  it("keeps everything without a moment", () => {
    expect(endedAfter([w("a", "2020-01-01T00:00:00Z")], null)).toHaveLength(1);
  });
});
