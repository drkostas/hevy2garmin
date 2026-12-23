import { describe, it, expect } from "vitest";
import { editedSinceSync, timestampSeconds } from "../src";

describe("timestampSeconds", () => {
  it("reads a string with no zone as UTC", () => {
    expect(timestampSeconds("2026-09-20T12:00:00")).toBe(Date.UTC(2026, 8, 20, 12) / 1000);
  });

  it("reads Postgres's text form with its zone", () => {
    expect(timestampSeconds("2026-09-20 14:00:00+02")).toBe(Date.UTC(2026, 8, 20, 12) / 1000);
  });

  it("reads a Date and drops the milliseconds", () => {
    expect(timestampSeconds(new Date("2026-09-20T12:00:00.987Z"))).toBe(Date.UTC(2026, 8, 20, 12) / 1000);
  });

  it("answers null for nothing or for text that is not a time", () => {
    expect(timestampSeconds(null)).toBeNull();
    expect(timestampSeconds(undefined)).toBeNull();
    expect(timestampSeconds("yesterday")).toBeNull();
  });
});

describe("editedSinceSync", () => {
  const synced = "2026-09-20T12:00:00.000Z";

  it("is true when Hevy's version is later than the synced one", () => {
    expect(editedSinceSync("2026-09-21T08:15:00Z", synced)).toBe(true);
  });

  it("is false for the same version, with or without milliseconds", () => {
    expect(editedSinceSync("2026-09-20T12:00:00Z", synced)).toBe(false);
    expect(editedSinceSync("2026-09-20T12:00:00.450Z", synced)).toBe(false);
  });

  it("is false for an older version", () => {
    expect(editedSinceSync("2026-09-19T12:00:00Z", synced)).toBe(false);
  });

  it("is false when either version was never recorded or cannot be read", () => {
    expect(editedSinceSync("2026-09-21T08:15:00Z", null)).toBe(false);
    expect(editedSinceSync(null, synced)).toBe(false);
    expect(editedSinceSync("garbage", synced)).toBe(false);
  });
});
