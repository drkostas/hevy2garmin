/**
 * Invented exercises and sets for the workouts of the public demo (#917), so its pages draw real
 * mountains. The weights grow a little from week to week, as they do for a person who trains.
 */
import type { DrawnExercise } from "./drawn-workouts";

/** Weight in kilograms and repetitions, one pair for each set. A pull-up without added weight has null. */
type Seed = Array<[name: string, sets: Array<[kg: number | null, reps: number]>]>;

const PUSH: Seed = [
  ["Bench Press (Barbell)", [[60, 10], [70, 8], [80, 8], [82.5, 6]]],
  ["Incline Bench Press (Dumbbell)", [[50, 10], [55, 8], [55, 8]]],
  ["Shoulder Press (Dumbbell)", [[40, 10], [45, 8], [45, 7]]],
  ["Cable Lateral Raise", [[10, 15], [10, 15], [12, 12], [12, 12]]],
  ["Rope Pushdown", [[25, 12], [27.5, 12], [30, 10], [30, 9]]],
  ["Triceps Dip", [[null, 14], [null, 12], [null, 10]]],
];
const PULL: Seed = [
  ["Deadlift (Barbell)", [[80, 5], [90, 5], [100, 4]]],
  ["Single Arm Cable Row", [[60, 10], [65, 8], [65, 8], [65, 8]]],
  ["Pull Up", [[null, 9], [null, 8], [null, 7]]],
  ["Lat Pulldown (Cable)", [[55, 12], [60, 10], [60, 10]]],
  ["Face Pull", [[20, 15], [20, 15], [22.5, 12]]],
  ["Bicep Curl (Barbell)", [[25, 12], [27.5, 10], [27.5, 9]]],
];
const LEGS: Seed = [
  ["Squat (Barbell)", [[80, 8], [100, 6], [110, 5], [120, 3]]],
  ["Romanian Deadlift (Barbell)", [[80, 10], [90, 8], [90, 8]]],
  ["Hip Thrust (Barbell)", [[80, 10], [90, 10], [100, 8]]],
  ["Lunge (Dumbbell)", [[30, 12], [30, 12], [30, 10]]],
  ["Leg Curl (Machine)", [[40, 12], [45, 10], [45, 10]]],
  ["Calf Raise (Machine)", [[60, 15], [60, 15], [60, 12]]],
];
const FULL: Seed = [
  ["Hack Squat (Machine)", [[70, 8], [80, 6], [90, 5]]],
  ["Bench Press (Barbell)", [[60, 8], [65, 8], [70, 6]]],
  ["Bent Over Row (Barbell)", [[50, 10], [55, 8], [55, 8]]],
  ["Shoulder Press (Dumbbell)", [[30, 10], [35, 8], [35, 8]]],
  ["Bicep Curl (Barbell)", [[20, 12], [22.5, 10]]],
];
const UPPER: Seed = [
  ["Incline Smith Machine Press", [[50, 10], [60, 8], [70, 6]]],
  ["Bent Over Row (Barbell)", [[50, 10], [55, 10], [60, 8]]],
  ["Shoulder Press (Dumbbell)", [[30, 10], [35, 8], [35, 8]]],
  ["Lat Pulldown (Cable)", [[50, 12], [55, 10], [55, 10]]],
  ["Bicep Curl (Barbell)", [[20, 12], [22.5, 10]]],
];
const SHOULDERS: Seed = [
  ["Overhead Press (Barbell)", [[30, 10], [40, 8], [50, 5]]],
  ["Shrug (Dumbbell)", [[40, 12], [50, 12], [50, 12]]],
  ["Cable Lateral Raise", [[8, 15], [10, 15], [10, 12]]],
  ["Rear Delt Fly", [[8, 15], [8, 15], [8, 12]]],
];

const KINDS: Array<[RegExp, Seed]> = [
  [/push/i, PUSH],
  [/pull|deadlift/i, PULL],
  [/leg|squat/i, LEGS],
  [/full/i, FULL],
  [/upper/i, UPPER],
  [/shoulder/i, SHOULDERS],
];

/** The sets of the workout named `title`, `days` before now. */
export function demoSets(title: string, days = 0): DrawnExercise[] {
  const seed = KINDS.find(([name]) => name.test(title))?.[1] ?? FULL;
  const less = Math.floor(Math.max(0, days) / 7) * 2.5;
  return seed.map(([name, sets]) => ({
    title: name,
    sets: sets.map(([kg, reps]) => ({
      kg: kg === null ? null : kg > 40 ? kg - less : kg,
      reps,
      secs: null,
      metres: null,
      warmup: false,
    })),
  }));
}

/**
 * An invented heart rate for a workout of `sets` sets, one value for every ten seconds. It climbs in
 * a set, falls in the rest after it, and its average is `average`.
 */
export function demoHeartRate(sets: number, average: number): number[] {
  const line: number[] = [];
  let now = average - 28;
  for (let i = 0; i < sets * 13; i++) {
    const working = i % 13 < 4;
    const drift = Math.sin(i / 23) * 7 + (i / (sets * 13)) * 9;
    const target = average + (working ? 24 : -12) + drift;
    now += (target - now) * (working ? 0.42 : 0.2);
    line.push(now);
  }
  const off = average - line.reduce((a, b) => a + b, 0) / Math.max(1, line.length);
  return line.map((v) => Math.round(v + off));
}
