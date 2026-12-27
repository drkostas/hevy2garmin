/**
 * How a workout gets from Hevy to Garmin, as shapes and words, before anybody draws them.
 *
 * The three sets checked in Hevy become three mountains in the cable car. At hevy2garmin the exercise
 * gets the name that Garmin uses, and the heart rate of the watch and the calories come in. On
 * Garmin the workout gets its snow. The story and the order are those of the program, so change them
 * together: fetch, map the exercises, heart rate and calories, upload.
 *
 * Everything stands here as it does without movement, which is what somebody sees whose device asks
 * for less motion. way.ts says when each part moves. The website (components/look/way.tsx) and the
 * phone app (universal/src/look/way.tsx) draw the same parts, so this file imports nothing from them.
 */
import type { Paint } from "./drawings";
import { HEART_WAY, HEARTS } from "./way";

/** A colour of globals.css, or one that is the same by day and by night. */
export type WayPaint = Paint | "floor" | "on" | "on-soft" | `#${string}`;

export interface Line {
  d: string;
  fill?: WayPaint;
  stroke?: WayPaint;
  width?: number;
  /** Round ends and corners. */
  round?: true;
  /** How much of it shows, 1 when it is absent. */
  see?: number;
}

export interface Letters {
  words: string;
  x: number;
  y: number;
  size: number;
  /** "hill" is the darkest blue there is, because the mountain under it is light by night. */
  fill: WayPaint | "hill";
  /** How heavy the letters are. The plain ones when it is absent. */
  weight?: 650 | 700;
  anchor?: "middle" | "end";
}

export type Drawn = Line | Letters;

export interface Part {
  /** Its name in MOVES. */
  move: string;
  /** Where it stands: left, top, width and height. */
  box: readonly [number, number, number, number];
  shapes: Drawn[];
  /** What moves inside it, over its shapes. */
  parts?: Part[];
  /** Not there when nothing moves. */
  moving?: true;
}

/** The size of the whole picture. */
export const WIDE = 1440;
export const HIGH = 470;

const CABLE = 92;
/** The middle of the three stations. */
const [A, M, B] = [424, 720, 1016];
const SETS = [
  { kg: 80, reps: 8, h: 36 },
  { kg: 85, reps: 6, h: 46 },
  { kg: 90, reps: 4, h: 58 },
];
const IN_HEVY = "Bench Press (Barbell)";
const ON_GARMIN = "Barbell Bench Press";

const n = (v: number) => +v.toFixed(2);
/** A box with round corners. */
const box = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${x + r},${y}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${2 * r - w}a${r},${r} 0 0 1 ${-r},${-r}v${2 * r - h}a${r},${r} 0 0 1 ${r},${-r}Z`;
const ring = (x: number, y: number, r: number): string => `M${n(x - r)},${n(y)}a${r},${r} 0 1 0 ${2 * r},0a${r},${r} 0 1 0 ${-2 * r},0Z`;
/** A heart with its middle at x, y. */
const heart = (x: number, y: number, s: number): string => {
  const p = (dx: number, dy: number) => `${n(x + dx * s)},${n(y + dy * s)}`;
  return `M${p(0, 9)}C${p(-11, 1)} ${p(-9, -8)} ${p(-4, -8)}C${p(-1, -8)} ${p(0, -5)} ${p(0, -4)}C${p(0, -5)} ${p(1, -8)} ${p(4, -8)}C${p(9, -8)} ${p(11, 1)} ${p(0, 9)}Z`;
};
/** Three beats of a heart, 161 wide and 26 high before they are stretched. */
const beats = (x: number, y: number, sx = 1, sy = 1): string => {
  const beat = [[5, -8], [5, 14], [6, -22], [7, 26], [6, -10]].map(([dx, dy]) => `l${n(dx! * sx)},${n(dy! * sy)}`).join("");
  return `M${x},${y}h${n(22 * sx)}${beat}h${n(16 * sx)}${beat}h${n(16 * sx)}${beat}h${n(20 * sx)}`;
};
/** Snow on the top of a mountain, `w` to each side and `d` down, with a jagged edge. */
export const cap = (x: number, top: number, w: number, d: number): string =>
  `M${x},${n(top)}l${w},${n(d)}l${n(-w * 0.6)},${n(-d * 0.25)}l${n(-w * 0.4)},${n(d * 0.35)}l${n(-w * 0.4)},${n(-d * 0.35)}l${n(-w * 0.6)},${n(d * 0.25)}Z`;

const TOP = HIGH - 204;
const station = (x: number): Drawn[] => [
  { d: `M${x},${TOP + 4}V${CABLE}`, stroke: "ink", width: 6 },
  { d: `M${x - 236},${HIGH}L${x},${TOP}L${x + 236},${HIGH}Z`, fill: "m1" },
  { d: `M${x},${TOP}L${x + 236},${HIGH}H${x + 38}Z`, fill: "m3" },
];

/** A telephone with the name of its app. */
const phone = (x: number, name: string): Drawn[] => [
  { d: box(x, 108, 210, 346, 28), fill: "#ffffff" },
  { d: box(x + 8, 116, 194, 330, 21), fill: "floor" },
  { words: name, x: x + 22, y: 160, size: 28, fill: "on", weight: 700 },
];

const row = (i: number) => 229 + i * 42;
const FINISH: Letters = { words: "Finish", x: 179, y: 408, size: 20, fill: "cabin", weight: 650, anchor: "middle" };
const hevy: Drawn[] = [
  ...phone(74, "Hevy"),
  { words: IN_HEVY, x: 96, y: 198, size: 17, fill: "on" },
  ...SETS.flatMap((s, i): Drawn[] => [
    { words: `${s.kg} kg \u00d7 ${s.reps}`, x: 96, y: row(i) + 7, size: 20, fill: "on", weight: 650 },
    { d: ring(248, row(i), 12.5), stroke: "on-soft", width: 2 },
  ]),
  { d: box(96, 378, 166, 46, 12), fill: "on" },
  FINISH,
];
const checks = SETS.map((_, i): Part => ({
  move: `check${i + 1}`,
  box: [234, row(i) - 14, 28, 28],
  shapes: [
    { d: ring(248, row(i), 14), fill: "hot" },
    { d: `M242,${row(i)}l5,5l8,-10`, stroke: "cabin", width: 3, round: true },
  ],
}));

const arrived: Part = {
  move: "arrived",
  box: [1164, 182, 190, 246],
  shapes: [
    { words: ON_GARMIN, x: 1178, y: 198, size: 17, fill: "on" },
    ...SETS.flatMap((s, i): Drawn[] => {
      const [x, h] = [1204 + i * 54, s.h * 1.75];
      return [
        { d: `M${x - 34},322L${x},${n(322 - h)}L${x + 34},322Z`, fill: "#35b0f5" },
        { d: cap(x, 322 - h, 11, h * 0.32), fill: "#ffffff" },
        { words: `${s.kg}`, x, y: 344, size: 16, fill: "on", weight: 650, anchor: "middle" },
      ];
    }),
    { d: beats(1178, 370), stroke: "#ffffff", width: 2.5, round: true },
    { words: "312 kcal", x: 1178, y: 422, size: 28, fill: "on", weight: 700 },
  ],
};

const watch: Drawn[] = [
  { d: box(887, 326, 50, 136, 12), fill: "next", see: 0.55 },
  { d: box(872, 350, 80, 88, 24), fill: "#ffffff" },
  { d: box(879, 357, 66, 74, 18), fill: "floor" },
  { d: heart(912, 384, 1.5), fill: "#ffffff" },
  { words: "128", x: 912, y: 418, size: 20, fill: "on", weight: 700, anchor: "middle" },
];
/** The hearts that go from the watch to the cable car. */
const hearts = HEARTS.map((f, i): Part => {
  const [x, y] = [908 + HEART_WAY[0] * f, 321 + HEART_WAY[1] * f];
  return { move: `heart${i + 1}`, box: [n(x - 14), n(y - 14), 28, 28], shapes: [{ d: heart(x, y, 1.35), fill: "#ffffff" }] };
});

/** The two names of the exercise, on a sign over the middle station. */
const sign: Part = {
  move: "sign",
  box: [M - 226, 14, 452, CABLE - 14],
  shapes: [
    { d: `M${M},${CABLE}V60`, stroke: "ink", width: 6 },
    { d: box(M - 226, 14, 452, 50, 12), fill: "floor" },
    { words: IN_HEVY, x: M - 210, y: 45, size: 18, fill: "on", weight: 650 },
    { d: `M${M - 10},39h24m-8,-8l8,8l-8,8`, stroke: "hot", width: 3.5, round: true },
    { words: ON_GARMIN, x: M + 210, y: 45, size: 18, fill: "hot", weight: 650, anchor: "end" },
  ],
};

const FLAKES = [[-196, 40], [-160, 96], [-142, 6], [-92, 118], [-40, 132], [28, 124], [72, 138], [104, 108], [-118, 60], [-176, 150]] as const;
const flakes: Part = {
  move: "flakes",
  box: [B - 202, 130, 312, 156],
  moving: true,
  shapes: [{ d: FLAKES.map(([x, y]) => ring(B + x, 130 + y, 5.5)).join(""), fill: "#ffffff" }],
};

/** The cable car. What it carries comes in one part after the other. */
const cabin = (x: number): Drawn[] => [
  { d: `M${x},${CABLE}v28`, stroke: "ink", width: 5 },
  { d: ring(x, CABLE, 7), fill: "ink" },
  { d: box(x - 118, 118, 236, 154, 20), fill: "hot" },
  { d: box(x - 108, 156, 216, 106, 12), fill: "floor" },
];
const named = (x: number, words: string): Letters => ({ words, x, y: 145, size: 19, fill: "cabin", weight: 650, anchor: "middle" });
/** A set as a mountain with its weight. */
const setPeak = (x: number, i: number): Drawn[] => {
  const { h, kg } = SETS[i]!;
  return [
    { d: `M${x - 103 + i * 38},218l25,${-h}l25,${h}Z`, fill: i === 1 ? "#ffffff" : "#cfe2ff" },
    { words: `${kg}`, x: x - 78 + i * 38, y: 235, size: 16, fill: "on", weight: 650, anchor: "middle" },
  ];
};

const ride: Part = {
  move: "ride",
  box: [M - 118, CABLE - 7, 236, 187],
  shapes: [],
  parts: [
    {
      move: "sag",
      box: [M - 118, CABLE - 7, 236, 187],
      shapes: cabin(M),
      parts: [
        { move: "before", box: [M - 112, 128, 224, 22], moving: true, shapes: [named(M, IN_HEVY)] },
        { move: "after", box: [M - 112, 128, 224, 22], shapes: [named(M, ON_GARMIN)] },
        // A set comes out of the row in which it was checked.
        ...SETS.map((s, i): Part => ({ move: `peak${i + 1}`, box: [M - 103 + i * 38, 218 - s.h, 50, s.h + 21], shapes: setPeak(M, i) })),
        { move: "line", box: [M - 92, 239, 184, 24], shapes: [{ d: beats(M - 92, 252, 1.14, 0.68), stroke: "#ffffff", width: 2.2, round: true }] },
        {
          move: "kcal",
          box: [M + 32, 173, 68, 48],
          shapes: [
            { words: "312", x: M + 66, y: 196, size: 26, fill: "hot", weight: 700, anchor: "middle" },
            { words: "kcal", x: M + 66, y: 216, size: 17, fill: "hot", weight: 700, anchor: "middle" },
          ],
        },
      ],
    },
  ],
};

const between = (from: number, to: number) => `Q${(from + to) / 2},${CABLE + 68} ${to},${CABLE}`;

/** What never moves. It lies under everything else. */
export const STANDS: Drawn[] = [
  ...[A, B, M].flatMap(station),
  { d: `M${A - 250},${HIGH}L${A},${CABLE}${between(A, M)}${between(M, B)}L${B + 250},${HIGH}`, stroke: "ink", width: 4 },
  { d: [(A + M) / 2, (M + B) / 2].map((x) => `M${x - 7},${CABLE + 23}l12,11l-12,11`).join(""), stroke: "ink", width: 5, round: true },
  { words: "hevy2garmin", x: M, y: 418, size: 32, fill: "hill", weight: 700, anchor: "middle" },
  ...hevy,
  ...phone(1156, "Garmin"),
  ...watch,
];

/** What moves, from the lowest to the highest. */
export const PARTS: Part[] = [
  { move: "snow", box: [B - 74, TOP, 148, 71], shapes: [{ d: cap(B, TOP, 74, 64), fill: "snow" }] },
  ...checks,
  { move: "finish", box: [96, 378, 166, 46], shapes: [{ d: box(96, 378, 166, 46, 12), fill: "hot" }, FINISH] },
  arrived,
  ...hearts,
  sign,
  flakes,
  ride,
];

/** When nothing moves, the cable car stands at Hevy too, with the names from there. */
export const STANDS_STILL: Drawn[] = [...cabin(A), named(A, IN_HEVY), ...SETS.flatMap((_, i) => setPeak(A, i))];

/** The three places that a narrow screen shows below each other when nothing moves. */
export const PLACES = [
  [70, 80, 474, 390],
  [492, 0, 474, 470],
  [896, 80, 474, 390],
] as const;

export const WAY_LABEL =
  "Three sets checked in Hevy become three mountains in a cable car. It goes to hevy2garmin, where the exercise gets the name that Garmin uses, and where the heart rate of the watch and the calories come in. Then it goes to Garmin, where the workout stands with snow on it.";

export interface WayWords {
  title: string;
  steps: Array<{ title: string; text: string }>;
  /** What the three colours of a mountain say. */
  states: Array<{ state: "waits" | "garmin" | "failed"; text: string }>;
}

/**
 * What stands under the picture. `names` is how many exercises of Hevy come with a name of Garmin. The
 * phone app changes nothing, so there the words name the website as the place of a button.
 */
export const wayWords = (names: number, inApp = false): WayWords => ({
  title: "How a workout gets to Garmin",
  steps: [
    { title: "You finish a workout in Hevy", text: "Every set becomes a mountain, and more weight makes it higher." },
    { title: "hevy2garmin fetches it", text: `It does that on its schedule, or when you press Sync now${inApp ? " on the website" : ""}.` },
    { title: "The exercises get Garmin's names", text: `It knows ${names} names from Hevy.` },
    { title: "Heart rate and calories come in", text: "Your watch has the heart rate, and hevy2garmin counts the calories from it. Without one it takes 90 beats a minute." },
    { title: "hevy2garmin puts it on Garmin", text: "There the workout gets its snow." },
  ],
  states: [
    { state: "waits", text: "Yellow means that it waits in Hevy." },
    { state: "garmin", text: "Snow means that it is on Garmin." },
    { state: "failed", text: `Red means that it did not arrive. Open it${inApp ? " on the website" : ""} and send it again.` },
  ],
});
