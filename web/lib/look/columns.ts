/** Workouts as the columns of a picture, with their words. */
import type { Column } from "@/components/look/pictures";
import { setsOf, totalsOf, type DrawnWorkout, type PlannedWorkout } from "../drawn-workouts";
import type { WeightUnit } from "../weight-units";
import { bestText, dayText, liftedText, nameOf, plannedDay, shortName, STATE_WORD } from "./words";

export interface Voice {
  unit: WeightUnit;
  timeZone: string | undefined;
}

export function columnOf(w: DrawnWorkout | PlannedWorkout, { unit, timeZone }: Voice, now = new Date()): Column {
  const totals = totalsOf(w);
  const best = bestText(totals.best, unit);
  return {
    id: w.id,
    href: w.state === "next" ? null : `/workouts/${encodeURIComponent(w.id)}`,
    name: shortName(w),
    fullName: nameOf(w),
    day: "day" in w ? plannedDay(w, now) : dayText(w.when, timeZone, now),
    state: w.state,
    word: w.status === "manual" ? "added by you" : STATE_WORD[w.state],
    sets: setsOf(w),
    // Without its sets a workout still has its calories, which the sync wrote down.
    value: best?.value ?? (w.calories ? `${w.calories.toLocaleString("en-US")} kcal` : null),
    lifted: totals.lifted,
    liftedText: totals.lifted ? liftedText(totals.lifted, unit) : null,
  };
}

/** The columns from the oldest to the ones ahead. `past` comes newest first, `planned` soonest first. */
export function columnsOf(past: readonly DrawnWorkout[], planned: readonly PlannedWorkout[], voice: Voice, now = new Date()): Column[] {
  return [...[...past].reverse(), ...planned].map((w) => columnOf(w, voice, now));
}
