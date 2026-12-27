import { describe, expect, it } from "vitest";
import { MOVES, STEPS, wayStyle, type Frame } from "./way";
import { PARTS, type Part } from "./way-picture";

const place = ({ at: _at, wave: _wave, ...rest }: Frame) => rest;
const gone = (f: Frame) => f.see === 0;

describe("the clock of the picture that shows the way to Garmin", () => {
  it.each(Object.entries(MOVES))("%s goes once around and ends as it began", (_name, { frames }) => {
    const at = frames.map((f) => f.at);
    expect(at[0]).toBe(0);
    expect(at.at(-1)).toBe(100);
    expect(at).toEqual([...new Set(at)].sort((a, b) => a - b));
    // The hearts and the flakes end somewhere else, where nobody sees them.
    const [first, last] = [frames[0]!, frames.at(-1)!];
    if (!(gone(first) && gone(last))) expect(place(last)).toEqual(place(first));
  });

  it("moves nothing that makes a browser lay out or paint the page again", () => {
    for (const [, rules] of wayStyle().matchAll(/[\d.]+%\{([^}]*)\}/g)) {
      for (const rule of rules!.split(";")) expect(rule).toMatch(/^(transform|opacity|animation-timing-function):/);
    }
  });

  it("says the same kind of thing in every frame, so a browser goes evenly from one to the next", () => {
    for (const [, name] of wayStyle().matchAll(/@keyframes way-(\w+)/g)) {
      const block = wayStyle().split(`@keyframes way-${name}{`)[1]!.split("}}")[0]!;
      const kinds = [...block.matchAll(/\{([^}]*)/g)].map(([, css]) => css!.replace(/;?animation-timing-function.*/, "").replace(/-?[\d.]+/g, "0"));
      expect(new Set(kinds).size, name).toBe(1);
    }
  });

  it("shows the words of one step at a time, and of every step", () => {
    const shows = (i: number, time: number) => {
      const { frames } = MOVES[`words${i + 1}`]!;
      return !gone(frames.filter((f) => f.at <= time).at(-1)!) || !gone(frames.find((f) => f.at >= time)!);
    };
    const all = [0, 1, 2, 3, 4];
    for (let time = 0.5; time < 100; time += 1) expect(all.filter((i) => shows(i, time)).length).toBeLessThanOrEqual(1);
    for (const i of all) expect(shows(i, (STEPS[i]! + Math.min(STEPS[i + 1]!, 90)) / 2)).toBe(true);
  });

  it("stands still for a visitor whose device asks for less motion", () => {
    expect(wayStyle()).toMatch(/^@media \(prefers-reduced-motion:no-preference\)\{.*\}$/);
  });
});

describe("the parts of the picture", () => {
  const all = (parts: Part[]): Part[] => parts.flatMap((p) => [p, ...all(p.parts ?? [])]);

  it("have a move each, and every move of the picture has a part", () => {
    const words = /^(camera|step\d|words\d)$/;
    expect(all(PARTS).map((p) => p.move).sort()).toEqual(Object.keys(MOVES).filter((m) => !words.test(m)).sort());
  });

  it("stand inside their boxes, because the phone app cuts off what is outside", () => {
    for (const { move, box: [x, y, w, h], shapes } of all(PARTS)) {
      for (const s of shapes) {
        // The first point of a line is enough to find a box that stands in the wrong place.
        const [px, py] = "d" in s ? /^M(-?[\d.]+),(-?[\d.]+)/.exec(s.d)!.slice(1).map(Number) : [s.x, s.y];
        expect(px! >= x && px! <= x + w && py! >= y && py! <= y + h, `${move} ${px},${py}`).toBe(true);
      }
    }
  });
});
