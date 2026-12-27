import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Chain } from "./pictures";
import type { Column } from "@/lib/look/drawings";

const workout = (state: Column["state"]): Column => ({
  id: state,
  href: null,
  name: "Push",
  fullName: "Push day",
  day: "Fri 25 Dec",
  state,
  word: "",
  sets: [{ e: 0, kg: 80, reps: 8, secs: null }],
  value: "80 kg",
  lifted: 640,
  liftedText: "640 kg",
});
const render = (columns: Column[]) => renderToStaticMarkup(<Chain columns={columns} label="the chain" />);
const count = (html: string, what: string) => html.split(what).length - 1;

describe("Chain", () => {
  it("shows an outline where the first workout will stand", () => {
    const html = render([]);
    // The picture is there twice, for a wide screen and for a phone.
    expect(count(html, 'stroke="var(--next)"')).toBe(2);
    expect(html).toContain("Today");
    expect(html).not.toContain("NaN");
  });

  it("shows only what is there as soon as there is a workout", () => {
    expect(count(render([workout("garmin")]), 'stroke="var(--next)"')).toBe(0);
    expect(count(render([workout("next")]), 'stroke="var(--next)"')).toBe(2);
  });
});
