/**
 * The pictures as shapes with colours, before anybody draws them.
 *
 * The website (components/look/pictures.tsx) and the phone app (universal/src/look/pictures.tsx) draw
 * the same shapes, so this file and mountains.ts import nothing from either of them.
 *
 * A picture has a fixed size, `box`, and is stretched to the place it gets. Nothing with a round
 * shape or with letters stands inside one. Those are laid over it.
 */
import { highest, hill, mountainPath, mountains, outlinePath, platesOf, scaleOf, share as at, snowPath, type DrawnSet, type Mountain, type Scale } from "./mountains";

/**
 * garmin   it is on Garmin, and its mountains have snow
 * waits    it is in Hevy, and a sync will bring it, or is bringing it now
 * failed   an upload went wrong and somebody has to decide
 * left     the user left it out
 * next     a routine in Garmin's calendar
 * plan     a workout of the gym plan: snow where the weight is the one of last time, yellow where it is more
 */
export type DrawnState = "garmin" | "waits" | "failed" | "left" | "next" | "plan";

/** The colours of globals.css that a picture uses. */
export type Paint = "m1" | "m2" | "m3" | "hot" | "hot-2" | "hot-3" | "red" | "red-2" | "red-3" | "far-1" | "far-2" | "snow" | "sky" | "ink" | "next" | "cabin";

export interface Shape {
  d: string;
  fill: Paint | "none";
  /** The colour of a line that has the same width at every size. */
  stroke?: Paint;
  width?: number;
  /** A line of round dots: how long one is, and the free part after it. */
  dots?: string;
}

export interface Drawing {
  box: readonly [number, number];
  /** A drawing with round shapes keeps its shape, and stands at the foot of its place. */
  round?: true;
  shapes: Shape[];
}

/** A workout with everything the chain and the towers say about it. */
export interface Column {
  id: string;
  /** Where a press on it goes. A planned workout has no page of its own. */
  href: string | null;
  name: string;
  fullName: string;
  day: string;
  state: DrawnState;
  /** Under the name, such as "on Garmin". */
  word: string;
  sets: DrawnSet[];
  /** The number under it, "82.5 kg", or null when nobody knows it. */
  value: string | null;
  lifted: number | null;
  liftedText: string | null;
}

/** One exercise as one mountain. */
export interface ExercisePeak {
  name: string;
  best: DrawnSet;
  value: string | null;
  /** The name Garmin has for it, or null. */
  garmin: string | null;
}

const BLUE: Paint[] = ["m1", "m2", "m3"];
/** Snow says that a workout is on Garmin, yellow that it waits, red that it did not arrive. */
const PAINT: Record<DrawnState, Paint[]> = {
  garmin: BLUE,
  waits: ["hot", "hot-2", "hot-3"],
  failed: ["red", "red-2", "red-3"],
  left: BLUE,
  next: BLUE,
  plan: BLUE,
};

/** Mountains from the highest to the lowest, so the lower ones stand in front. */
export function range(all: readonly Mountain[], base: number, state: DrawnState): Shape[] {
  const colours = PAINT[state];
  return [...all]
    .sort((a, b) => b.h - a.h)
    .flatMap((m): Shape[] => [
      { d: mountainPath(m, base), fill: colours[m.e % colours.length] },
      ...(state === "garmin" || state === "plan" ? [{ d: snowPath(m, base), fill: m.more ? ("hot" as const) : ("snow" as const) }] : []),
    ]);
}

/** The columns of a picture: the past, then at least one place for what comes. */
export function split(columns: readonly Column[], most: number): { shown: Column[]; past: number; places: number } {
  const next = columns.filter((c) => c.state === "next").slice(0, Math.max(1, Math.floor(most * 0.4)));
  const past = columns.filter((c) => c.state !== "next").slice(-(most - Math.max(1, next.length)));
  const shown = [...past, ...next];
  // A new user has one workout or two. The picture keeps room for the next ones.
  return { shown, past: past.length, places: Math.max(shown.length + (next.length ? 0 : 1), Math.min(5, most)) };
}

/** Where nobody has a workout yet, this shape stands for the first one. It is an outline, like every workout ahead. */
const FIRST: DrawnSet[] = [60, 100, 75].map((kg, e) => ({ e, kg, reps: 1, secs: null }));

/** The chain of mountains of the start page, from the oldest workout to the ones ahead. */
export function chainDrawing(columns: readonly Column[], wide: boolean): Drawing & { past: number; places: number } {
  const [most, w, height, slope] = wide ? [8, 168, 390, 0.16] : [6, 66, 190, 0.13];
  const { shown, past, places } = split(columns, most);
  const scale = scaleOf(shown.map((c) => c.sets));
  const top = height * 0.91;
  const ahead = (all: readonly Mountain[]): Shape => ({ d: outlinePath(all, height), fill: "sky", stroke: "next", width: wide ? 3 : 1.8 });
  const draw = (c: Column, i: number): Mountain[] => {
    const next = c.state === "next";
    const at = { x0: (i + (next ? 0.2 : 0.04)) * w, x1: (i + (next ? 0.96 : 0.86)) * w, height: top };
    return c.sets.length ? mountains(highest(c.sets, scale), { ...at, slope, scale }) : hill(at);
  };
  const highestOf = (all: readonly Mountain[]) => Math.max(...all.map((m) => m.h));
  // Lower workouts stand in front, and what is ahead stands behind what is done.
  const shapes = shown
    .map((c, i) => ({ c, all: draw(c, i) }))
    .sort((a, b) => Number(b.c.state === "next") - Number(a.c.state === "next") || highestOf(b.all) - highestOf(a.all))
    .flatMap(({ c, all }) => (c.state === "next" ? [ahead(all)] : range(all, height, c.state)));
  if (shown.length === 0) {
    shapes.push(ahead(mountains(FIRST, { x0: w * 1.2, x1: w * 3.8, height: top * 0.86, slope: slope * 1.6, scale: scaleOf([FIRST]) })));
  }
  return { box: [places * w, height], shapes, past, places };
}

/** The other workouts of a plan, pale and far away behind this one, each with a scale of its own. */
function far(behind: readonly DrawnSet[][], { x0, x1, height }: { x0: number; x1: number; height: number }, base: number, wide: boolean): Shape[] {
  const layers = [0.94, 0.66];
  return layers.flatMap((share, i): Shape[] => {
    const sets = behind.filter((_, j) => j % layers.length === i).flatMap((all) => { const scale = scaleOf([all]); return highest(all, scale).map((s): DrawnSet => ({ e: s.e, kg: 100 * at(s, scale), reps: null, secs: null })); });
    if (!sets.length) return [];
    const all = mountains(sets, { x0: x0 - (x1 - x0) * 0.05, x1: x1 + (x1 - x0) * 0.05, height: height * share, slope: wide ? 0.4 : 0.17, scale: { kg: 100, reps: 0, secs: 0 } });
    return [{ d: outlinePath(all, base) + "Z", fill: i ? "far-2" : "far-1" }];
  });
}

/** One workout, a mountain for each set from the first to the last. `top` is the highest point as shares of the box. */
export function oneDrawing(sets: DrawnSet[], state: DrawnState, wide: boolean, scale: Scale = scaleOf([sets]), behind: readonly DrawnSet[][] = []): Drawing & { top: { left: number; up: number } } {
  const [w, height] = wide ? [1440, 440] : [390, 330];
  const at = { x0: wide ? 60 : 10, x1: wide ? 1380 : 380, height: height * 0.95 };
  const all = sets.length ? mountains(sets, { ...at, slope: wide ? 0.32 : 0.14, scale }) : hill(at);
  const top = [...all].sort((a, b) => b.h - a.h || b.x - a.x)[0];
  return {
    box: [w, height],
    // On its own page a workout that waits keeps its blue. The cloud over it says that the snow is still to come.
    shapes: state === "next" ? [{ d: outlinePath(all, height), fill: "none", stroke: "next", width: 3 }] : [...far(behind, at, height, wide), ...range(all, height, state === "waits" ? "left" : state)],
    top: { left: top.x / w, up: top.h / height },
  };
}

/** The exercises as a chain. A yellow one has no name on Garmin. */
export function peaksDrawing(peaks: readonly ExercisePeak[], wide: boolean): Drawing {
  const [most, height, slope] = wide ? [8, 390, 0.2] : [6, 300, 0.34];
  const w = 168;
  const shown = peaks.slice(0, most);
  const scale = scaleOf([shown.map((p) => p.best)]);
  const shapes = shown
    .map((p, i) => ({ p, m: mountains([{ ...p.best, e: i }], { x0: (i + 0.02) * w, x1: (i + 0.98) * w, height: height * 0.94, slope, scale })[0] }))
    .sort((a, b) => b.m.h - a.m.h)
    .flatMap(({ p, m }) => range([m], height, p.garmin ? "garmin" : "waits"));
  return { box: [Math.max(shown.length, Math.min(4, most)) * w, height], shapes };
}

/** The plates of one tower, the highest first. A hand that stacks plates is never exact, so each has its own place. */
export function towerOf(c: Column, i: number, plate: number, newest: string | undefined): { paint: Paint; known: boolean; plates: Array<{ n: number; off: number }> } {
  const count = c.lifted ? platesOf(c.lifted, plate) : 1;
  return {
    paint: c.state === "waits" ? "hot" : c.state === "failed" ? "red" : c.id === newest && c.state === "garmin" ? "hot" : "m1",
    known: c.lifted !== null,
    plates: Array.from({ length: count }, (_, j) => ({ n: count - j, off: (((7 * (i + 3) * (count - j + 4)) % 11) - 5) * 0.6 })),
  };
}

const CLOUD = [[-0.95, 0.12, 0.4], [-0.4, -0.22, 0.58], [0.3, -0.1, 0.5], [0.92, 0.14, 0.38]] as const;
const FLAKES = [[-0.9, 0.8], [-0.55, 1.15], [-0.2, 0.78], [0.1, 1.3], [0.42, 0.86], [0.8, 1.12], [-0.75, 1.5], [0.55, 1.55], [-0.1, 1.7]] as const;

const circle = (x: number, y: number, r: number): string => `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
const box = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${x + r},${y}h${w - 2 * r}a${r},${r} 0 0,1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0,1 ${-r},${r}h${2 * r - w}a${r},${r} 0 0,1 ${-r},${-r}v${2 * r - h}a${r},${r} 0 0,1 ${r},${-r}Z`;

/** What hangs over one workout. Snow falls from the one that waits, and lightning from the one that failed. */
export interface Weather {
  kind: "snow" | "thunder";
  /** Two lines of words, which stand in the cloud with their feet at 92 and 122. */
  lines: [string, string];
}

export function cloudDrawing(kind: Weather["kind"]): Drawing {
  const [x, y] = [160, 90];
  return {
    box: [320, 290],
    round: true,
    shapes: [
      ...(kind === "thunder"
        ? [{ d: `M${x - 12},${y + 48}l44,0l-20,54l36,0l-76,88l20,-66l-32,0z`, fill: "hot" as const }]
        : FLAKES.map(([a, b]) => ({ d: circle(x + a * 110, y + b * 110, 5), fill: "snow" as const }))),
      ...CLOUD.map(([a, b, r]) => ({ d: circle(x + a * 110, y + b * 110, r * 110), fill: "snow" as const })),
      { d: box(x - 104.5, y - 11, 205.7, 68.2, 0), fill: "snow" },
    ],
  };
}

function peak(x: number, base: number, h: number, half: number, dark: boolean, snow: boolean): Shape[] {
  const a = 0.3;
  const y = base - h * (1 - a);
  const top = base - h;
  return [
    { d: `M${x - half},${base}L${x},${top}L${x + half},${base}Z`, fill: dark ? "m1" : "m2" },
    { d: `M${x},${top}L${x + half},${base}H${x + half * 0.16}Z`, fill: dark ? "m3" : "m1" },
    ...(snow
      ? [{ d: `M${x},${top}L${x + half * a},${y}L${x + half * 0.14},${y - h * 0.06}L${x + half * 0.03},${y + h * 0.06}L${x - half * 0.13},${y - h * 0.05}L${x - half * a},${y}Z`, fill: "snow" as const }]
      : []),
  ];
}

/**
 * Hevy and Garmin as two mountains. The cable between them is a row of dots until both are
 * connected, a mountain gets its snow when its own side is, and then the cable car goes.
 */
export function cableDrawing(hevy: boolean, garmin: boolean, wide: boolean): Drawing {
  const on = hevy && garmin;
  const [w, base, xa, xb, h, half, dip, pole] = wide ? [1440, 290, 330, 1110, 236, 250, 70, 26] : [390, 176, 78, 312, 150, 84, 34, 14];
  const y = base - h - pole;
  const f = 0.44;
  const x = xa + (xb - xa) * f;
  const cy = y + 4 * dip * f * (1 - f);
  const [cw, ch, gap] = wide ? [74, 50, 18] : [34, 24, 9];
  return {
    box: [w, base],
    round: true,
    shapes: [
      ...peak(xa - (wide ? 150 : 44), base, h * 0.56, half * 0.62, false, hevy),
      ...peak(xb + (wide ? 170 : 44), base, h * 0.62, half * 0.66, false, garmin),
      ...peak(xa, base, h, half, true, hevy),
      ...peak(xb, base, h, half, true, garmin),
      ...[xa, xb].map((p): Shape => ({ d: `M${p},${base - h + 2}v${-pole}`, fill: "none", stroke: "ink", width: wide ? 5 : 3 })),
      { d: `M${xa},${y}Q${(xa + xb) / 2},${y + 2 * dip} ${xb},${y}`, fill: "none", stroke: "ink", width: wide ? 3 : 2, ...(!on && { dots: wide ? "2 13" : "2 8" }) },
      ...(on
        ? [
            { d: `M${x},${cy}v${gap}`, fill: "none" as const, stroke: "ink" as const, width: wide ? 4 : 2 },
            { d: box(x - cw / 2, cy + gap, cw, ch, wide ? 10 : 5), fill: "hot" as const },
            ...[0, 1, 2].map((i) => ({ d: box(x - cw / 2 + cw * (0.1 + i * 0.28), cy + gap + ch * 0.18, cw * 0.22, ch * 0.36, 2), fill: "cabin" as const })),
          ]
        : []),
    ],
  };
}
