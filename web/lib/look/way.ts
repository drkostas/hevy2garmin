/**
 * The clock of the picture that shows how a workout gets to Garmin (components/look/way.tsx).
 *
 * One round takes 18 seconds, and every number here is a share of it in percent. A part moves only by
 * its place, its size and how much it shows, which a browser hands to the graphics chip.
 */
export const SECONDS = 18;

/** When each step begins. The last number is the end of the round. */
export const STEPS = [0, 21, 33, 44, 65, 100] as const;

/** The empty cable car leaves Garmin, and everything stands as at the beginning when it is back. */
const AWAY = 91;
const BACK = 98.5;

type Frame = readonly [at: number, css: string];
const HIDDEN = "opacity:0";
const NO_SIZE = "transform:scale(.01);opacity:0";
const NO_HEIGHT = "transform:scaleY(.01);opacity:0";
const THERE = "transform:none;opacity:1";
/** A slow start and a slow end, in the shape of a wave, so a ride and the hanging cable fit together. */
const WAVE = "animation-timing-function:cubic-bezier(.37,0,.63,1)";

/** There from one moment to another, and gone before and after. */
const shown = (from: number, to: number, gone = HIDDEN, takes = 1.6): Frame[] => [
  [0, gone],
  [from, gone],
  [from + takes, THERE],
  [to, THERE],
  [to + 1, gone],
  [100, gone],
];

/** What the middle of a narrow screen shows, as the place in the picture. */
const HEVY = 308;
const MIDDLE = 728;
const GARMIN = 1132;
const look = (x: number) => `transform:translateX(calc(50vw - var(--wide)*${(x / 1440).toFixed(4)}))`;

/** How far the first and the last station are from the middle one, and how deep the cable hangs. */
export const RIDE = 296;
export const DEEP = 34;
const cabin = (x: number) => `transform:translateX(${x}px)`;
const low = `transform:translateY(${DEEP}px)`;
const high = "transform:none";

/** A set leaves the row in which it was checked, and lands as a mountain in the cable car. */
const peak = (i: number): Frame[] => {
  const from = 4.6 + i * 4;
  const row = (there: number) => `transform:translate(${-104 - i * 38}px,${32 + i * 42}px) scale(.35);opacity:${there}`;
  return [[0, row(0)], [from, row(0)], [from + 0.5, `${row(1)};${WAVE}`], [from + 3.2, THERE], [78, THERE], [79, HIDDEN], [79.1, row(0)], [100, row(0)]];
};

/** The way from the watch to the cable car, and where on it each heart stands when nothing moves. */
export const HEART_WAY = [-74, -104] as const;
export const HEARTS = [0.12, 0.46, 0.8] as const;
const heart = (i: 0 | 1 | 2): Frame[] => {
  const from = 45 + i * 3;
  const at = (f: number, there: number) => `transform:translate(${HEART_WAY.map((d) => `${(d * (f - HEARTS[i])).toFixed(1)}px`).join()});opacity:${there}`;
  return [[0, at(0, 0)], [from, at(0, 0)], [from + 1.5, at(0.2, 1)], [from + 6, at(0.8, 1)], [from + 7.5, at(1, 0)], [100, at(1, 0)]];
};

/** One step is gone before the next one comes, so their words never lie over each other. */
const step = (i: number): Frame[] => {
  const [from, to] = [STEPS[i]!, i === 4 ? AWAY : STEPS[i + 1]!];
  const first = i === 0;
  return [
    [0, first ? THERE : HIDDEN],
    ...((first ? [] : [[from, HIDDEN], [from + 0.8, THERE]]) as Frame[]),
    [to - 0.8, THERE],
    [to, HIDDEN],
    ...((first ? [[BACK, HIDDEN]] : []) as Frame[]),
    [100, first ? THERE : HIDDEN],
  ];
};

export const MOVES: Record<string, { frames: Frame[]; origin?: string; narrow?: boolean }> = {
  camera: {
    narrow: true,
    frames: [
      [0, `${look(HEVY)};${WAVE}`],
      [21, `${look(HEVY)};${WAVE}`],
      [33, `${look(MIDDLE)};${WAVE}`],
      [65, `${look(MIDDLE)};${WAVE}`],
      [76, `${look(GARMIN)};${WAVE}`],
      [AWAY + 1, `${look(GARMIN)};${WAVE}`],
      [100, look(HEVY)],
    ],
  },
  ride: {
    frames: [
      [0, cabin(-RIDE)],
      [21, `${cabin(-RIDE)};${WAVE}`],
      [33, cabin(0)],
      [65, `${cabin(0)};${WAVE}`],
      [76, cabin(RIDE)],
      [AWAY, `${cabin(RIDE)};${WAVE}`],
      [100, cabin(-RIDE)],
    ],
  },
  sag: {
    frames: [
      [0, high],
      [21, `${high};${WAVE}`],
      [27, `${low};${WAVE}`],
      [33, high],
      [65, `${high};${WAVE}`],
      [70.5, `${low};${WAVE}`],
      [76, high],
      [100, high],
    ],
  },
  check1: { frames: shown(4, BACK - 1, NO_SIZE, 1) },
  check2: { frames: shown(8, BACK - 1, NO_SIZE, 1) },
  check3: { frames: shown(12, BACK - 1, NO_SIZE, 1) },
  ...Object.fromEntries([0, 1, 2].map((i) => [`peak${i + 1}`, { frames: peak(i) }])),
  finish: { frames: shown(16.5, BACK - 1, HIDDEN, 0.6) },
  before: { frames: [[0, HIDDEN], [4, HIDDEN], [5, THERE], [38, THERE], [39.2, "transform:scaleY(.01);opacity:1"], [39.3, NO_HEIGHT], [100, NO_HEIGHT]] },
  after: { frames: [[0, NO_HEIGHT], [39.2, NO_HEIGHT], [39.3, "transform:scaleY(.01);opacity:1"], [40.6, THERE], [78, THERE], [79, HIDDEN], [100, HIDDEN]] },
  sign: { frames: shown(33.5, 63, "transform:translateY(12px);opacity:0") },
  heart1: { frames: heart(0) },
  heart2: { frames: heart(1) },
  heart3: { frames: heart(2) },
  line: { frames: shown(50, 78, "transform:scaleX(.01);opacity:0", 7), origin: "0 50%" },
  kcal: { frames: shown(59, 78, NO_SIZE, 1.2) },
  arrived: { frames: shown(77, BACK - 2, NO_HEIGHT), origin: "50% 100%" },
  snow: { frames: shown(79, BACK - 2, HIDDEN, 4) },
  flakes: {
    frames: [
      [0, "transform:translateY(-60px);opacity:0"],
      [76, "transform:translateY(-60px);opacity:0"],
      [78, "transform:translateY(-44px);opacity:1"],
      [88, "transform:translateY(46px);opacity:1"],
      [90, "transform:translateY(64px);opacity:0"],
      [100, "transform:translateY(64px);opacity:0"],
    ],
  },
  ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`step${i + 1}`, { frames: step(i) }])),
  // A narrow screen has room for the words of one step at a time.
  ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`words${i + 1}`, { frames: step(i), narrow: true }])),
};

/** The style that moves every part with `data-way`, for a visitor whose device does not ask for less motion. */
export function wayStyle(): string {
  const parts = Object.entries(MOVES).map(([name, { frames, origin, narrow }]) => {
    const on = `.way [data-way=${name}]{animation-name:way-${name}${origin ? `;transform-origin:${origin}` : ""}}`;
    return `${narrow ? `@media (max-width:1023px){${on}}` : on}@keyframes way-${name}{${frames.map(([at, css]) => `${at}%{${css}}`).join("")}}`;
  });
  return `@media (prefers-reduced-motion:no-preference){.way [data-way]{animation:${SECONDS}s linear infinite;transform-origin:50% 50%}${parts.join("")}}`;
}
