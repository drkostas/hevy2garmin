/**
 * Two blues, which change places when the phone is dark. These are the colours of web/app/globals.css,
 * under the same names, and web/lib/look/phone.test.ts keeps the two equal.
 */
export const DAY = {
  sky: "#35b0f5",
  ink: "#081038",
  m1: "#16226e",
  m2: "#24349a",
  m3: "#0d164c",
  floor: "#0b1240",
  "floor-2": "#141d5c",
  line: "#2b3a8f",
  on: "#eaf4ff",
  "on-soft": "#b4c6ec",
  next: "#ffffff",
  snow: "#ffffff",
  hot: "#ffd23f",
  "hot-2": "#ffe07a",
  "hot-3": "#edb917",
  red: "#d9281e",
  "red-2": "#ee4b3c",
  "red-3": "#ae1a12",
  alarm: "#ff8b7a",
  cabin: "#081038",
  "far-1": "#57bff8",
  "far-2": "#2a93dd",
};

export type Palette = Record<keyof typeof DAY, string>;

export const NIGHT: Palette = {
  ...DAY,
  sky: "#121b5c",
  ink: "#eaf4ff",
  m1: "#35b0f5",
  m2: "#66c7fb",
  m3: "#1e8ed2",
  floor: "#080d33",
  "floor-2": "#111a50",
  line: "#2a3a94",
  next: "#8fa6ff",
  red: "#ff5a47",
  "red-2": "#ff7e6e",
  "red-3": "#db3a28",
  "far-1": "#182675",
  "far-2": "#1f3590",
};
