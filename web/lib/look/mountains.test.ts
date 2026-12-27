import { describe, expect, it } from "vitest";
import { highest, hill, mountains, outlinePath, plateOf, platesOf, scaleOf, share, snowPath, type DrawnSet } from "./mountains";

const set = (over: Partial<DrawnSet>): DrawnSet => ({ e: 0, kg: null, reps: null, secs: null, ...over });
const box = { x0: 0, x1: 100, height: 200, slope: 0.2 };

describe("how high a set stands", () => {
  const sets = [set({ kg: 50, reps: 8 }), set({ kg: 100, reps: 3 }), set({ e: 1, reps: 10 }), set({ e: 2, secs: 60 })];
  const scale = scaleOf([sets]);

  it("is its weight, and the heaviest one is 1", () => expect(sets.slice(0, 2).map((s) => share(s, scale))).toEqual([0.5, 1]));
  it("beside weights, repetitions and seconds reach half of the height at most", () => expect(sets.slice(2).map((s) => share(s, scale))).toEqual([0.5, 0.5]));
  it("without any weight in the picture they reach the top", () => {
    const own = scaleOf([[set({ reps: 5 }), set({ reps: 10 })]]);
    expect(share(set({ reps: 10 }), own)).toBe(1);
  });
  it("a set that says nothing is 0, and no number breaks", () => {
    for (const s of [set({}), set({ kg: 0 }), set({ kg: NaN }), set({ kg: -5 })]) expect(share(s, scaleOf([[s]]))).toBe(0);
  });
  it("one mountain for each exercise is its best set", () => {
    expect(highest(sets, scale).map((s) => [s.e, s.kg ?? s.reps ?? s.secs])).toEqual([[0, 100], [1, 10], [2, 60]]);
  });
});

describe("the mountains", () => {
  it("stand beside each other from left to right, the heavier one higher and wider", () => {
    const sets = [set({ kg: 40 }), set({ kg: 80 })];
    const [a, b] = mountains(sets, { ...box, scale: scaleOf([sets]) });
    expect([a.x, b.x]).toEqual([25, 75]);
    expect(b.h).toBe(200);
    expect(b.h).toBeGreaterThan(a.h);
    expect(b.b).toBeGreaterThan(a.b);
  });
  it("a set of nothing is still a small one, so no set is lost", () => {
    const sets = [set({}), set({ kg: 80 })];
    expect(mountains(sets, { ...box, scale: scaleOf([sets]) })[0].h).toBeCloseTo(18);
  });
  it("no path has a number that is not one", () => {
    for (const sets of [[], [set({})], [set({ kg: 80 }), set({ kg: 80 })], Array.from({ length: 60 }, (_, i) => set({ e: i % 4, kg: i }))]) {
      const all = mountains(sets, { ...box, scale: scaleOf([sets]) });
      expect([outlinePath(all, 200), ...all.map((m) => snowPath(m, 200))].join(" ")).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
  it("the line over a planned workout begins and ends on the ground", () => {
    const line = outlinePath(hill({ x0: 0, x1: 100, height: 200 }), 200);
    const points = line.slice(1).split("L").map((p) => p.split(",").map(Number));
    expect(points[0][1]).toBe(200);
    expect(points.at(-1)![1]).toBe(200);
    expect(Math.min(...points.map((p) => p[1]))).toBe(116);
    expect(outlinePath([], 200)).toBe("");
  });
  it("the line over them has every peak, at any width", () => {
    const sets = Array.from({ length: 11 }, (_, i) => set({ e: Math.floor(i / 3), kg: [66, 18, 12, 45][Math.floor(i / 3)] }));
    for (const x1 of [350, 380, 1380]) {
      const all = mountains(sets, { x0: 10, x1, height: 313.5, slope: 0.14, scale: scaleOf([sets]) });
      const peaks = outlinePath(all, 330).slice(1).split("L").map(Number.parseFloat);
      const free = all.filter((m) => all.every((o) => o === m || o.h * (1 - Math.abs(m.x - o.x) / o.b) < m.h));
      expect(free.length).toBeGreaterThan(6);
      for (const m of free) expect(peaks.some((x) => Math.abs(x - m.x) < 0.2), `${m.x} of ${x1}`).toBe(true);
    }
  });
});

describe("the plates", () => {
  it.each([
    [[], 10],
    [[180], 10],
    [[5200, 8000], 500],
    [[900000], 40000],
  ])("%j has plates of %i", (lifted, plate) => expect(plateOf(lifted)).toBe(plate));
  it("no tower has more plates than fit", () => {
    for (let kg = 1; kg < 400_000; kg = Math.ceil(kg * 1.3)) expect(platesOf(kg, plateOf([kg])), `${kg} kg`).toBeLessThanOrEqual(24);
  });
  it("something lifted is at least one plate, and nothing lifted is none", () => expect([platesOf(3, 500), platesOf(0, 500)]).toEqual([1, 0]));
});
