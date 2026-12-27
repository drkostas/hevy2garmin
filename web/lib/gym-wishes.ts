/** The questions before a gym plan, with the answers that somebody can give. The form in the browser uses this file too, so it loads nothing of the server. */
import type { Wishes } from "hevy2garmin/planner";
import { weightToKg, type WeightUnit } from "./weight-units";

type Muscle = NonNullable<Wishes["more"]>[number];

/** The parts of the body by the words of the page. */
export const PARTS: { name: string; muscles: Muscle[] }[] = [
  { name: "Chest", muscles: ["chest"] }, { name: "Back", muscles: ["lats", "upperBack"] }, { name: "Shoulders", muscles: ["frontDelts", "sideDelts", "rearDelts"] },
  { name: "Biceps", muscles: ["biceps"] }, { name: "Triceps", muscles: ["triceps"] }, { name: "Core", muscles: ["abs"] }, { name: "Front of the legs", muscles: ["quadriceps"] },
  { name: "Back of the legs", muscles: ["hamstrings"] }, { name: "Glutes", muscles: ["glutes"] }, { name: "Calves", muscles: ["calves"] },
];
/** More than this is no choice any more, because every week has the same minutes. */
export const MOST_PARTS = 3;
export const WORKOUTS = [2, 3, 4, 5, 6];
/** The minutes that somebody can choose for a usual workout. */
export const MINUTES = [30, 45, 60, 75, 90];
/** The steps between two weights, in the unit of the page. */
export const STEPS: Record<WeightUnit, { barbell: number[]; dumbbell: number[] }> = {
  kg: { barbell: [1, 2, 2.5, 5], dumbbell: [1, 2, 2.5, 4] },
  lb: { barbell: [2.5, 5, 10], dumbbell: [2.5, 5, 10] },
};

export const partsOf = (more: Wishes["more"] = []) => PARTS.filter((p) => p.muscles.every((m) => more.includes(m))).map((p) => p.name);

/** The answers as the page sends them: parts by name, and steps in the unit of the page. */
export interface Answers { workouts: number; minutes: number; parts: string[]; never: string[]; barbell: number | null; dumbbell: number | null }

/** Only answers that the page offers. Anything else gives null. */
export function wishesOf(body: unknown, unit: WeightUnit): Wishes | null {
  const b = (body ?? {}) as Partial<Record<keyof Answers, unknown>>;
  const words = (x: unknown, most: number, long: number): x is string[] => Array.isArray(x) && x.length <= most && x.every((v) => typeof v === "string" && v.length <= long);
  if (!WORKOUTS.includes(b.workouts as number) || !MINUTES.includes(b.minutes as number)) return null;
  if (!words(b.parts, MOST_PARTS, 40) || !words(b.never, 200, 120)) return null;
  const parts = b.parts.map((n) => PARTS.find((p) => p.name === n));
  if (parts.some((p) => !p)) return null;
  const step = (x: unknown, offered: number[]) => (x === null || x === undefined ? undefined : offered.includes(x as number) ? weightToKg(x as number, unit) : null);
  const barbell = step(b.barbell, STEPS[unit].barbell), dumbbell = step(b.dumbbell, STEPS[unit].dumbbell);
  if (barbell === null || dumbbell === null) return null;
  return {
    workouts: b.workouts as number, minutes: b.minutes as number, more: parts.flatMap((p) => p!.muscles), never: b.never,
    steps: { ...(barbell ? { barbell } : {}), ...(dumbbell ? { dumbbell } : {}) },
  };
}
