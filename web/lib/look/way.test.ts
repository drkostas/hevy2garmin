import { describe, expect, it } from "vitest";
import { MOVES, STEPS, wayStyle } from "./way";

describe("the clock of the picture that shows the way to Garmin", () => {
  it.each(Object.entries(MOVES))("%s goes once around and ends as it began", (_name, { frames }) => {
    const at = frames.map(([time]) => time);
    expect(at[0]).toBe(0);
    expect(at.at(-1)).toBe(100);
    expect(at).toEqual([...new Set(at)].sort((a, b) => a - b));
    const place = (css: string) => css.replace(/;animation-timing-function.*/, "");
    // The hearts and the flakes end somewhere else, where nobody sees them.
    const [first, last] = [place(frames[0]![1]), place(frames.at(-1)![1])];
    if (first !== last) expect([first, last].every((css) => css.includes("opacity:0"))).toBe(true);
  });

  it("moves nothing that makes a browser lay out or paint the page again", () => {
    for (const { frames } of Object.values(MOVES)) {
      for (const [, css] of frames) {
        for (const rule of css.split(";")) expect(rule).toMatch(/^(transform|opacity|animation-timing-function):/);
      }
    }
  });

  it("shows the words of one step at a time, and of every step", () => {
    const gone = (css: string) => css.includes("opacity:0");
    const shows = (i: number, time: number) => {
      const frames = MOVES[`words${i + 1}`]!.frames;
      return !gone(frames.filter(([at]) => at <= time).at(-1)![1]) || !gone(frames.find(([at]) => at >= time)![1]);
    };
    const all = [0, 1, 2, 3, 4];
    for (let time = 0.5; time < 100; time += 1) expect(all.filter((i) => shows(i, time)).length).toBeLessThanOrEqual(1);
    for (const i of all) expect(shows(i, (STEPS[i]! + Math.min(STEPS[i + 1]!, 90)) / 2)).toBe(true);
  });

  it("stands still for a visitor whose device asks for less motion", () => {
    expect(wayStyle()).toMatch(/^@media \(prefers-reduced-motion:no-preference\)\{.*\}$/);
  });
});
