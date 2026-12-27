/** An invented gym plan with an invented log for the public demo. The page counts it like a real one. */
import { replacements, type HevyWorkout, type Lift } from "hevy2garmin/planner";
import { agoIso } from "./demo-data";
import { viewOf, type PlanView, type Questions } from "./gym-plan";
import type { Plan } from "./hevy-next";

const lift = (name: string, title: string, sets: number, reps: [number, number], rest: number, warmup: [number, number][] = []): Lift => ({ name, title, sets, reps, rest, warmup });

/** Each exercise with the weight of the first workout, and what it gains from one to the next. */
const WORKOUTS: { name: string; group: string; lifts: [Lift, number, number][] }[] = [
  { name: "Upper body, bench press and seated cable row", group: "Upper body", lifts: [[lift("Bench Press", "Bench Press (Barbell)", 3, [6, 8], 120, [[50, 8], [75, 5]]), 55, 2.5], [lift("Seated Row", "Seated Cable Row - Bar Grip", 3, [8, 12], 90, [[60, 8]]), 45, 0], [lift("Lateral Raise", "Lateral Raise (Dumbbell)", 3, [12, 15], 60), 8, 0], [lift("Triceps Pushdown", "Triceps Pushdown", 3, [12, 15], 60), 25, 2.5]] },
  { name: "Legs, squat and seated leg curl", group: "Legs", lifts: [[lift("Squat", "Squat (Barbell)", 3, [6, 8], 150, [[50, 8], [75, 5]]), 70, 2.5], [lift("Seated Leg Curl", "Seated Leg Curl (Machine)", 3, [12, 15], 60), 35, 0], [lift("Seated Calf Raise", "Seated Calf Raise", 3, [12, 15], 60), 30, 5], [lift("Cable Crunch", "Cable Crunch", 3, [12, 15], 60), 35, 2.5]] },
  { name: "Upper body, lat pulldown and shoulder press", group: "Upper body", lifts: [[lift("Lat Pulldown", "Lat Pulldown (Cable)", 3, [8, 12], 90, [[60, 8]]), 50, 5], [lift("Shoulder Press", "Shoulder Press (Dumbbell)", 3, [8, 12], 90, [[60, 8]]), 16, 0], [lift("Chest Fly", "Chest Fly (Dumbbell)", 3, [12, 15], 60), 12, 0], [lift("Hammer Curl", "Hammer Curl (Dumbbell)", 3, [8, 12], 60), 12, 2]] },
  { name: "Legs, leg press and leg extension", group: "Legs", lifts: [[lift("Leg Press", "Leg Press (Machine)", 3, [8, 12], 150, [[50, 8], [75, 5]]), 110, 10], [lift("Leg Extension", "Leg Extension (Machine)", 3, [12, 15], 60), 40, 5], [lift("Standing Calf Raise", "Standing Calf Raise (Machine)", 3, [12, 15], 60), 50, 0], [lift("Bicep Curl", "Bicep Curl (Dumbbell)", 2, [8, 12], 60), 10, 0]] },
];
const ROUNDS = 3;

const wishes: Plan["wishes"] = { workouts: 4, minutes: 45, more: ["chest"], never: [], steps: { barbell: 2.5, dumbbell: 2 } };
const routine = (made: string): Plan => ({ made, workouts: WORKOUTS.map((w) => ({ name: w.name, group: w.group, lifts: w.lifts.map(([l]) => l) })), never: [], once: [], changes: [], rules: { pace: { fixedMinutes: 8 } }, steps: wishes.steps, wishes });

/** Three times each workout, and once more the first one, so that the legs come next. */
function log(): HevyWorkout[] {
  const all = Array.from({ length: ROUNDS * WORKOUTS.length + 1 }, (_, i) => i), newest = all.at(-1)!;
  return all.map((i) => {
    const start = agoIso(2 + (newest - i) * 1.75, 3), round = Math.floor(i / WORKOUTS.length);
    return { start_time: start, end_time: new Date(Date.parse(start) + 45 * 60_000).toISOString(), exercises: WORKOUTS[i % WORKOUTS.length]!.lifts.map(([l, kg, more]) => ({ title: l.title, sets: Array.from({ length: l.sets }, (_, s) => ({ type: "normal", weight_kg: kg + more * round, reps: l.reps[1] - (more ? 0 : s) })) })) };
  });
}

/** The visitor of the demo ran this morning, so the legs wait. */
export function demoPlan(options: { minutes?: number; workout?: number } = {}): PlanView {
  const workouts = log(), run = agoIso(0, 9);
  return viewOf(routine(agoIso(40)), { log: workouts, at: agoIso(0, 1), problem: null }, [{ sport: "running", start: run, end: new Date(Date.parse(run) + 42 * 60_000).toISOString() }], { on: true, routines: Object.fromEntries(["Upper body", "Legs"].flatMap((g) => [30, 45, 60].map((m) => [`${g} ${m} min`, { id: `${g}${m}` }]))) }, "kg", options);
}

/** What "Replace" offers in the demo. Taking one is refused there, like every other change. */
export const demoReplacements = (workout: number, from: string): Lift[] => (WORKOUTS[workout] ? replacements(routine(agoIso(40)), log(), workout, from) : []);

export const demoQuestions = (): Questions => ({ unit: "kg", wishes, exercises: WORKOUTS.flatMap((w) => w.lifts.map(([l]) => l.title)), draft: null, hasPlan: true, problem: null });
