/** The words and numbers beside the pictures. Everything here runs on the server, in the user's zone. */
import type { DrawnState, DrawnWorkout, PlannedWorkout, Totals } from "../drawn-workouts";
import { weightFromKg, type WeightUnit } from "../weight-units";

const number = (n: number, digits = 0): string => n.toLocaleString("en-US", { maximumFractionDigits: digits });

export const weightText = (kg: number, unit: WeightUnit): string => `${number(weightFromKg(kg, unit), 1)} ${unit}`;
/** A sum of weights, where a digit after the point says nothing. */
export const liftedText = (kg: number, unit: WeightUnit): string => `${number(weightFromKg(kg, unit))} ${unit}`;

export function timeText(secs: number): string {
  if (secs < 120) return `${number(secs)} s`;
  const m = Math.round(secs / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** The heaviest set in words, with what it is when it is no weight. */
export function bestText(best: Totals["best"], unit: WeightUnit): { value: string; name: string } | null {
  if (!best) return null;
  if (best.kind === "kg") return { value: weightText(best.value, unit), name: "Heaviest set" };
  if (best.kind === "reps") return { value: `${number(best.value)} times`, name: "Most in one set" };
  return { value: timeText(best.value), name: "Longest set" };
}

/** One set as it stands in a list, such as "82.5 kg x 6". */
export function setText(s: { kg: number | null; reps: number | null; secs: number | null; metres: number | null }, unit: WeightUnit): string {
  const parts = [
    s.kg ? weightText(s.kg, unit) : null,
    s.reps ? (s.kg ? number(s.reps) : `${number(s.reps)} times`) : null,
    s.metres ? (s.metres >= 1000 ? `${number(s.metres / 1000, 2)} km` : `${number(s.metres)} m`) : null,
    s.secs ? timeText(s.secs) : null,
  ].filter((p): p is string => p !== null);
  if (parts.length === 0) return "done";
  return s.kg && s.reps ? `${parts[0]} \u00d7 ${parts.slice(1).join(", ")}` : parts.join(", ");
}

const parts = (at: Date, timeZone: string | undefined, o: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat("en-GB", { ...o, timeZone }).format(at).replace(",", "").replace("Sept", "Sep");

/** "Wed 23 Dec", with the year when it is another one. */
export function dayText(when: string | null, timeZone: string | undefined, now = new Date()): string {
  if (!when) return "";
  const at = new Date(when);
  if (Number.isNaN(at.getTime())) return "";
  const year = (d: Date) => parts(d, timeZone, { year: "numeric" });
  const day = parts(at, timeZone, { weekday: "short", day: "numeric", month: "short" });
  return year(at) === year(now) ? day : `${day} ${year(at)}`;
}

/** The day of a planned workout. It is a date without a time, so no zone moves it. */
export const plannedDay = (w: Pick<PlannedWorkout, "day">, now = new Date()): string => dayText(`${w.day}T12:00:00.000Z`, "UTC", now);
export const plannedWeekday = (w: Pick<PlannedWorkout, "day">): string => parts(new Date(`${w.day}T12:00:00.000Z`), "UTC", { weekday: "long" });

/** How a routine stands in the calendar, from its days in order: "Every Friday, 8 weeks", "Once" or "3 days". */
export function cadence(days: readonly string[]): string {
  if (days.length === 1) return "Once";
  const at = days.map((d) => Date.parse(`${d}T12:00:00.000Z`));
  const weekly = at.every((t, i) => i === 0 || t - at[i - 1] === 7 * 86_400_000);
  return weekly ? `Every ${plannedWeekday({ day: days[0] })}, ${days.length} weeks` : `${days.length} days`;
}

export const clockText = (at: Date, timeZone: string | undefined): string => parts(at, timeZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const nameOf = (w: Pick<DrawnWorkout, "title">): string => w.title.trim() || "Workout";

/** The first part of a long name ("Push day A" of "Push day A \u2014 Chest and triceps"), for a narrow column. */
export function shortName(w: Pick<DrawnWorkout, "title">): string {
  const name = nameOf(w);
  if (name.length <= 18) return name;
  const first = name.split(/\s+[\u2014\u2013|:-]\s+|:\s+/)[0].trim();
  return first.length >= 3 ? first : name;
}

export const STATE_WORD: Record<DrawnState, string> = {
  garmin: "on Garmin",
  waits: "waits",
  failed: "not on Garmin",
  left: "left out",
  next: "in the calendar",
  plan: "in your plan",
};

/**
 * When the next sync runs, as the end of a sentence. The scheduled sync is started from outside, so
 * the time is what its last run and its interval say, and a time that is over already is no answer.
 */
export function nextSync(
  o: { serverSchedule: string | null; enabled: boolean; intervalMinutes: number; lastRun: string | null; timeZone: string | undefined },
  now = new Date(),
): { sentence: string; at: string | null } {
  if (o.serverSchedule) return { sentence: `This server syncs ${o.serverSchedule}.`, at: null };
  if (!o.enabled) return { sentence: "Press Sync now to send it.", at: null };
  const last = o.lastRun ? new Date(o.lastRun).getTime() : NaN;
  const next = new Date(last + o.intervalMinutes * 60_000);
  if (Number.isNaN(next.getTime()) || next <= now || next.getTime() - now.getTime() > 20 * 3_600_000) {
    return { sentence: "It goes with the next sync.", at: null };
  }
  const at = clockText(next, o.timeZone);
  return { sentence: `The next sync is at about ${at}.`, at };
}
