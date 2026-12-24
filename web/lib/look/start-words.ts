/** The title and the sentence of the start page. */
import type { DrawnWorkout, PlannedWorkout } from "../drawn-workouts";
import type { Voice } from "./columns";
import type { SyncPlan } from "./page-data";
import { nameOf, nextSync, plannedDay, plannedWeekday } from "./words";

export interface StartFacts {
  workouts: DrawnWorkout[];
  planned: PlannedWorkout[];
  /** How many wait in Hevy, which can be more than the page draws. */
  waiting: number;
  voice: Voice;
  plan: SyncPlan;
  hevyConnected: boolean;
  garminConnected: boolean;
}

/** The one thing to know, as the title, and one sentence that belongs to it. */
export function startWords(data: StartFacts): { title: string; under: string } {
  const failed = data.workouts.filter((w) => w.state === "failed");
  const newestWaiting = data.workouts.find((w) => w.state === "waits");
  const { sentence } = nextSync({ ...data.plan, timeZone: data.voice.timeZone });
  if (failed.length > 0) {
    return {
      title: failed.length === 1 ? `${nameOf(failed[0])} did not reach Garmin` : `${failed.length} workouts did not reach Garmin`,
      under: `${failed.length === 1 ? "The workout is" : "They are"} safe in Hevy, and nothing is lost. Touch the red ${failed.length === 1 ? "mountain's name" : "ones"} to see what went wrong.`,
    };
  }
  if (!data.hevyConnected || !data.garminConnected) {
    const missing = !data.hevyConnected && !data.garminConnected ? "Hevy and Garmin are" : data.hevyConnected ? "Garmin is" : "Hevy is";
    return { title: data.workouts.length ? "Your workouts" : "No workouts yet", under: `${missing} not connected. After that every workout goes from Hevy to Garmin by itself.` };
  }
  if (data.waiting > 0) {
    return {
      title: data.waiting === 1 && newestWaiting ? `${nameOf(newestWaiting)} waits` : `${data.waiting} workouts wait`,
      under: `${data.waiting === 1 ? "It is" : "They are"} in Hevy and not on Garmin yet. ${sentence}`,
    };
  }
  if (data.workouts.length === 0) return { title: "No workouts yet", under: "Finish one in Hevy, and it becomes a mountain here." };
  const next = data.planned[0];
  // A weekday says enough for the next six days.
  const soon = next && new Date(`${next.day}T12:00:00Z`).getTime() - Date.now() < 6 * 86_400_000;
  return {
    title: "Your workouts",
    under: `Everything is on Garmin.${next ? ` The next one is ${nameOf(next)} on ${soon ? plannedWeekday(next) : plannedDay(next)}.` : ""}`,
  };
}
