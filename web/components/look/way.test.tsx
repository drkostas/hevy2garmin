import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MOVES } from "@/lib/look/way";
import { Way } from "./way";

describe("Way", () => {
  const html = renderToStaticMarkup(<Way names={458} />);

  it("has a place in the drawing for every part that moves, and moves every part", () => {
    const drawn = [...html.matchAll(/data-way="([^"]+)"/g)].map((m) => m[1]);
    expect([...new Set(drawn)].sort()).toEqual(Object.keys(MOVES).sort());
  });

  it("says each step in words, for those who do not see the picture", () => {
    for (const words of ["You finish a workout in Hevy", "hevy2garmin fetches it", "458 names", "90 beats a minute", "hevy2garmin puts it on Garmin"]) {
      expect(html).toContain(words);
    }
    expect(html).toContain('role="img"');
  });
});
