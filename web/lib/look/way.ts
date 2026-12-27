/**
 * The clock of the picture that shows how a workout gets to Garmin (way-picture.ts).
 *
 * One round takes 18 seconds, and every number here is a share of it in percent. A part moves only by
 * its place, its size and how much it shows, which a browser and a phone hand to the graphics chip.
 *
 * The website makes a style of it (`wayStyle`), and the phone app gives the same frames to its own
 * animations (universal/src/look/way.tsx), so this file imports nothing from either of them.
 */
export const SECONDS = 18;

/** When each step begins. The last number is the end of the round. */
export const STEPS = [0, 21, 33, 44, 65, 100] as const;

/** The empty cable car leaves Garmin, and everything stands as at the beginning when it is back. */
const AWAY = 91;
const BACK = 98.5;

/** Where a part is at one moment. What is left out is as in the drawing. */
export interface Place {
  x?: number;
  y?: number;
  /** Its size, 1 as drawn. */
  sx?: number;
  sy?: number;
  /** How much of it shows, from 0 to 1. */
  see?: number;
  /** For the camera: which place of the picture stands in the middle of a narrow screen. */
  middle?: number;
}

export interface Frame extends Place {
  at: number;
  /** On the way to the next frame it starts and stops slowly. */
  wave?: true;
}

export interface Move {
  frames: Frame[];
  /** The point that stays while the size changes, in percent of the part. The middle when it is absent. */
  origin?: readonly [number, number];
  /** Only where one step fills the screen. */
  narrow?: true;
}

const HIDDEN: Place = { see: 0 };
const NO_SIZE: Place = { sx: 0.01, sy: 0.01, see: 0 };
const NO_HEIGHT: Place = { sy: 0.01, see: 0 };
const FLAT: Place = { sy: 0.01 };
const THERE: Place = {};

/** A slow start and a slow end, in the shape of a wave, so a ride and the hanging cable fit together. */
export const WAVE = [0.37, 0, 0.63, 1] as const;

const frame = (at: number, place: Place, wave?: true): Frame => ({ at, ...place, ...(wave && { wave }) });

/** There from one moment to another, and gone before and after. */
const shown = (from: number, to: number, gone = HIDDEN, takes = 1.6): Frame[] => [
  frame(0, gone),
  frame(from, gone),
  frame(from + takes, THERE),
  frame(to, THERE),
  frame(to + 1, gone),
  frame(100, gone),
];

/** What the middle of a narrow screen shows, as the place in the picture. */
const HEVY: Place = { middle: 308 };
const MIDDLE: Place = { middle: 728 };
const GARMIN: Place = { middle: 1132 };

/** How far the first and the last station are from the middle one, and how deep the cable hangs. */
export const RIDE = 296;
export const DEEP = 34;

/** A set leaves the row in which it was checked, and lands as a mountain in the cable car. */
const peak = (i: number): Frame[] => {
  const from = 4.6 + i * 4;
  const row = (see: number): Place => ({ x: -104 - i * 38, y: 32 + i * 42, sx: 0.35, sy: 0.35, see });
  return [frame(0, row(0)), frame(from, row(0)), frame(from + 0.5, row(1), true), frame(from + 3.2, THERE), frame(78, THERE), frame(79, HIDDEN), frame(79.1, row(0)), frame(100, row(0))];
};

/** The way from the watch to the cable car, and where on it each heart stands when nothing moves. */
export const HEART_WAY = [-74, -104] as const;
export const HEARTS = [0.12, 0.46, 0.8] as const;
const heart = (i: 0 | 1 | 2): Frame[] => {
  const from = 45 + i * 3;
  const on = (f: number, see: number): Place => ({ x: HEART_WAY[0] * (f - HEARTS[i]), y: HEART_WAY[1] * (f - HEARTS[i]), see });
  return [frame(0, on(0, 0)), frame(from, on(0, 0)), frame(from + 1.5, on(0.2, 1)), frame(from + 6, on(0.8, 1)), frame(from + 7.5, on(1, 0)), frame(100, on(1, 0))];
};

/** One step is gone before the next one comes, so their words never lie over each other. */
const step = (i: number): Frame[] => {
  const [from, to] = [STEPS[i]!, i === 4 ? AWAY : STEPS[i + 1]!];
  const first = i === 0;
  return [
    frame(0, first ? THERE : HIDDEN),
    ...(first ? [] : [frame(from, HIDDEN), frame(from + 0.8, THERE)]),
    frame(to - 0.8, THERE),
    frame(to, HIDDEN),
    ...(first ? [frame(BACK, HIDDEN)] : []),
    frame(100, first ? THERE : HIDDEN),
  ];
};

export const MOVES: Record<string, Move> = {
  camera: {
    narrow: true,
    frames: [frame(0, HEVY, true), frame(21, HEVY, true), frame(33, MIDDLE, true), frame(65, MIDDLE, true), frame(76, GARMIN, true), frame(AWAY + 1, GARMIN, true), frame(100, HEVY)],
  },
  ride: {
    frames: [frame(0, { x: -RIDE }), frame(21, { x: -RIDE }, true), frame(33, THERE), frame(65, THERE, true), frame(76, { x: RIDE }), frame(AWAY, { x: RIDE }, true), frame(100, { x: -RIDE })],
  },
  sag: {
    frames: [frame(0, THERE), frame(21, THERE, true), frame(27, { y: DEEP }, true), frame(33, THERE), frame(65, THERE, true), frame(70.5, { y: DEEP }, true), frame(76, THERE), frame(100, THERE)],
  },
  check1: { frames: shown(4, BACK - 1, NO_SIZE, 1) },
  check2: { frames: shown(8, BACK - 1, NO_SIZE, 1) },
  check3: { frames: shown(12, BACK - 1, NO_SIZE, 1) },
  ...Object.fromEntries([0, 1, 2].map((i) => [`peak${i + 1}`, { frames: peak(i) }])),
  finish: { frames: shown(16.5, BACK - 1, HIDDEN, 0.6) },
  before: { frames: [frame(0, HIDDEN), frame(4, HIDDEN), frame(5, THERE), frame(38, THERE), frame(39.2, FLAT), frame(39.3, NO_HEIGHT), frame(100, NO_HEIGHT)] },
  after: { frames: [frame(0, NO_HEIGHT), frame(39.2, NO_HEIGHT), frame(39.3, FLAT), frame(40.6, THERE), frame(78, THERE), frame(79, HIDDEN), frame(100, HIDDEN)] },
  sign: { frames: shown(33.5, 63, { y: 12, see: 0 }) },
  heart1: { frames: heart(0) },
  heart2: { frames: heart(1) },
  heart3: { frames: heart(2) },
  line: { frames: shown(50, 78, { sx: 0.01, see: 0 }, 7), origin: [0, 50] },
  kcal: { frames: shown(59, 78, NO_SIZE, 1.2) },
  arrived: { frames: shown(77, BACK - 2, NO_HEIGHT), origin: [50, 100] },
  snow: { frames: shown(79, BACK - 2, HIDDEN, 4) },
  flakes: {
    frames: [frame(0, { y: -60, see: 0 }), frame(76, { y: -60, see: 0 }), frame(78, { y: -44 }), frame(88, { y: 46 }), frame(90, { y: 64, see: 0 }), frame(100, { y: 64, see: 0 })],
  },
  ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`step${i + 1}`, { frames: step(i) }])),
  // A narrow screen has room for the words of one step at a time.
  ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`words${i + 1}`, { frames: step(i), narrow: true } satisfies Move])),
};

/** Whether a move changes the place, the size or how much shows, so nothing else has to be said. */
export function changes({ frames }: Move): { place: boolean; size: boolean; see: boolean; camera: boolean } {
  const any = (...names: (keyof Place)[]) => frames.some((f) => names.some((n) => f[n] !== undefined));
  return { place: any("x", "y"), size: any("sx", "sy"), see: any("see"), camera: any("middle") };
}

const px = (n = 0) => `${+n.toFixed(1)}px`;

/** The style that moves every part with `data-way`, for a visitor whose device does not ask for less motion. */
export function wayStyle(): string {
  const parts = Object.entries(MOVES).map(([name, move]) => {
    const { place, size, see, camera } = changes(move);
    const css = (f: Frame): string => {
      const transform = [
        ...(camera ? [`translateX(calc(50vw - var(--wide)*${((f.middle ?? 0) / 1440).toFixed(4)}))`] : []),
        ...(place ? [`translate(${px(f.x)},${px(f.y)})`] : []),
        ...(size ? [`scale(${f.sx ?? 1},${f.sy ?? 1})`] : []),
      ];
      return [
        ...(transform.length ? [`transform:${transform.join(" ")}`] : []),
        ...(see ? [`opacity:${f.see ?? 1}`] : []),
        ...(f.wave ? [`animation-timing-function:cubic-bezier(${WAVE.join()})`] : []),
      ].join(";");
    };
    const on = `.way [data-way=${name}]{animation-name:way-${name}${move.origin ? `;transform-origin:${move.origin.map((n) => `${n}%`).join(" ")}` : ""}}`;
    return `${move.narrow ? `@media (max-width:1023px){${on}}` : on}@keyframes way-${name}{${move.frames.map((f) => `${f.at}%{${css(f)}}`).join("")}}`;
  });
  return `@media (prefers-reduced-motion:no-preference){.way [data-way]{animation:${SECONDS}s linear infinite;transform-origin:50% 50%}${parts.join("")}}`;
}
