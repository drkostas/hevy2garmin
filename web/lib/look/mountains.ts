/**
 * The geometry of the pictures.
 *
 * A workout is drawn as mountains, one for each set or one for each exercise, and the height of a
 * mountain is the weight. Every number here is in the pixels of one drawing of a fixed size. The
 * page stretches the drawing to the width of the screen, which keeps a triangle a triangle.
 */

/** What one set was. Null means that nobody knows the value, and never 0. */
export interface DrawnSet {
  /** The number of the exercise in its workout, from 0. It chooses the colour. */
  e: number;
  kg: number | null;
  reps: number | null;
  /** Seconds, for a plank or a run. */
  secs: number | null;
  /** More weight than the last time, in a plan. */
  more?: boolean;
}

/** The largest value of each kind, so workouts in one picture share one scale. */
export interface Scale {
  kg: number;
  reps: number;
  secs: number;
}

export interface Mountain {
  e: number;
  /** The middle, the height and half of the width at the foot. */
  x: number;
  h: number;
  b: number;
  more?: boolean;
}

type Point = readonly [number, number];

const positive = (n: number | null): number => (n !== null && Number.isFinite(n) && n > 0 ? n : 0);

export function scaleOf(workouts: ReadonlyArray<readonly DrawnSet[]>): Scale {
  const scale = { kg: 0, reps: 0, secs: 0 };
  for (const sets of workouts) {
    for (const s of sets) {
      if (positive(s.kg)) scale.kg = Math.max(scale.kg, positive(s.kg));
      else if (positive(s.reps)) scale.reps = Math.max(scale.reps, positive(s.reps));
      else scale.secs = Math.max(scale.secs, positive(s.secs));
    }
  }
  return scale;
}

/**
 * How high a set stands, from 0 to 1. A set without a weight (a pull-up, a plank) takes its
 * repetitions or its seconds. Beside sets with a weight it reaches half of the height at most, so a
 * plank of 60 seconds never looks heavier than a squat.
 */
export function share(s: DrawnSet, scale: Scale): number {
  const kg = positive(s.kg);
  if (kg) return kg / scale.kg;
  const most = scale.kg > 0 ? 0.5 : 1;
  const reps = positive(s.reps);
  if (reps) return (most * reps) / scale.reps;
  const secs = positive(s.secs);
  return secs ? (most * secs) / scale.secs : 0;
}

/** The highest set of every exercise, for a picture with several workouts. */
export function highest(sets: readonly DrawnSet[], scale: Scale): DrawnSet[] {
  const best = new Map<number, DrawnSet>();
  for (const s of sets) {
    const now = best.get(s.e);
    if (!now || share(s, scale) > share(now, scale)) best.set(s.e, s);
  }
  return [...best.values()];
}

/** The mountains of `sets` between `x0` and `x1`. `slope` is how much wider a higher one is. */
export function mountains(
  sets: readonly DrawnSet[],
  { x0, x1, height, slope, scale }: { x0: number; x1: number; height: number; slope: number; scale: Scale },
): Mountain[] {
  const step = (x1 - x0) / Math.max(1, sets.length);
  return sets.map((s, i) => {
    const h = height * (0.09 + 0.91 * share(s, scale));
    return { ...(s.more && { more: true }), e: s.e, x: x0 + (i + 0.5) * step, h, b: Math.min(step, 60) * 0.6 + h * slope };
  });
}

/** A workout whose sets are not known is one plain hill. */
export function hill({ x0, x1, height }: { x0: number; x1: number; height: number }): Mountain[] {
  return [{ e: 0, x: (x0 + x1) / 2, h: height * 0.42, b: (x1 - x0) * 0.52 }];
}

const n = (v: number): string => String(+v.toFixed(1));
const path = (points: readonly Point[], close = true): string =>
  `M${points.map(([x, y]) => `${n(x)},${n(y)}`).join("L")}${close ? "Z" : ""}`;

export function mountainPath(m: Mountain, base: number): string {
  return path([[m.x - m.b, base], [m.x, base - m.h], [m.x + m.b, base]]);
}

/** Snow on the upper quarter, with a jagged edge. */
export function snowPath(m: Mountain, base: number): string {
  const d = m.h * 0.24;
  const w = (m.b * d) / m.h;
  const top = base - m.h;
  return path([
    [m.x - w, top + d],
    [m.x, top],
    [m.x + w, top + d],
    [m.x + w * 0.4, top + d * 0.76],
    [m.x, top + d * 1.06],
    [m.x - w * 0.45, top + d * 0.78],
  ]);
}

/** The line along the top of all mountains together, for a workout that is still ahead. */
export function outlinePath(all: readonly Mountain[], base: number): string {
  if (all.length === 0) return "";
  const from = Math.min(...all.map((m) => m.x - m.b));
  const to = Math.max(...all.map((m) => m.x + m.b));
  const at = (x: number) => Math.max(0, ...all.map((m) => m.h * (1 - Math.abs(x - m.x) / m.b)));
  // The line can only turn at a foot, at a top, or where two sides cross.
  const turns = new Set<number>([from, to]);
  const sides = all.flatMap((m) => [
    { a: m.h / m.b, c: m.h - (m.h / m.b) * m.x, from: m.x - m.b, to: m.x },
    { a: -m.h / m.b, c: m.h + (m.h / m.b) * m.x, from: m.x, to: m.x + m.b },
  ]);
  for (const m of all) turns.add(m.x - m.b).add(m.x).add(m.x + m.b);
  sides.forEach((p, i) => {
    for (const q of sides.slice(i + 1)) {
      if (p.a === q.a) continue;
      const x = (q.c - p.c) / (p.a - q.a);
      if (x > Math.max(p.from, q.from) && x < Math.min(p.to, q.to)) turns.add(x);
    }
  });
  // The same place counted in two ways can differ in the last digit, and two such points would remove each other below.
  const points = [...new Set([...turns].map((x) => +x.toFixed(3)))].sort((a, b) => a - b).map((x): Point => [x, base - at(x)]);
  // Points on a straight piece say nothing.
  const kept = points.filter((p, i) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    if (!before || !after) return true;
    return Math.abs((p[0] - before[0]) * (after[1] - before[1]) - (p[1] - before[1]) * (after[0] - before[0])) > 0.5;
  });
  return path(kept, false);
}

/** The plates of a tower. */
const STEPS = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000];

/** How much one plate stands for, so the highest tower has at most `most` plates. */
export function plateOf(lifted: readonly number[], most = 24): number {
  const top = Math.max(0, ...lifted);
  return STEPS.find((s) => top / s <= most) ?? Math.ceil(top / most / 10000) * 10000;
}

/** At least one plate for a workout in which something was lifted. */
export const platesOf = (lifted: number, plate: number): number => (lifted > 0 ? Math.max(1, Math.round(lifted / plate)) : 0);
