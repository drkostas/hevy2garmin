import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WhenText } from "./when-text";

const render = (value: string | null, timeZone?: string) =>
  renderToStaticMarkup(<WhenText value={value} timeZone={timeZone} />);

describe("WhenText", () => {
  it("keeps the day and the time each in a piece that cannot break (#883)", () => {
    expect(render("2026-12-23T15:30:00Z", "Europe/Berlin")).toBe(
      '<span class="whitespace-nowrap">Dec 23,</span> <span class="whitespace-nowrap">04:30 PM</span>',
    );
  });

  it("uses the zone it is given (#882)", () => {
    expect(render("2026-12-23T15:30:00Z", "Pacific/Kiritimati")).toContain("Dec 24,");
  });

  it("shows a dash when there is no time", () => {
    expect(render(null, "Europe/Berlin")).toBe("\u2014");
  });
});
