import { describe, expect, it } from "vitest";
import { addressOf } from "./address";

describe("addressOf", () => {
  it.each([
    ["my-hevy2garmin.vercel.app", "https://my-hevy2garmin.vercel.app"],
    ["  https://My-Hevy2garmin.vercel.app/ ", "https://my-hevy2garmin.vercel.app"],
    ["https://my-hevy2garmin.vercel.app/workouts/abc?x=1#top", "https://my-hevy2garmin.vercel.app"],
    ["https://example.org/h2g/login?next=%2Fdashboard", "https://example.org/h2g"],
    ["https://workouts.example.org", "https://workouts.example.org"],
    ["192.168.1.20:8123", "http://192.168.1.20:8123"],
    ["http://10.0.2.2:3472", "http://10.0.2.2:3472"],
    ["server.local:8123/dashboard", "http://server.local:8123"],
    ["localhost:3456", "http://localhost:3456"],
    ["https://server.local", "https://server.local"],
  ])("reads %s as %s", (typed, base) => {
    expect(addressOf(typed)).toEqual({ base });
  });

  it.each([
    ["", /Type the address/],
    ["   ", /Type the address/],
    ["my hevy2garmin", /not the address of a website/],
    ["ftp://example.org", /begins with https/],
    ["http://my-hevy2garmin.vercel.app", /read your password/],
    // They look like the inside of a home and are not.
    ["http://10.example.org", /read your password/],
    ["http://192.168.1.20.example.org", /read your password/],
    ["http://203.0.113.7", /read your password/],
  ])("refuses %j", (typed, words) => {
    expect(addressOf(typed)).toEqual({ error: expect.stringMatching(words) });
  });
});
