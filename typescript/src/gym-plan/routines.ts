/**
 * The plan as routines in Hevy, so that the user picks one there and starts. There is one routine for each kind of
 * workout and each length, for example "Legs 45 min". Each holds the workout of its kind that was done longest ago.
 *
 * It is off until the user switches it on (`NextState.on`). It writes its own routines and never touches another one. When
 * the user deletes one of them in Hevy, that one stays deleted until the user asks for it again.
 */
import { createHash } from "node:crypto";
import { HevyHttpError, type HevyClient } from "../hevy";
import type { Routine, Today, Wishes } from "../planner";

export type WeightUnit = "kg" | "lb";
/** "66 kg" or "145.5 lb", with one decimal at most. */
const weightText = (kg: number, unit: WeightUnit): string => `${Math.round((unit === "lb" ? kg / 0.45359237 : kg) * 10) / 10} ${unit}`;

/** The minutes of a usual workout in a plan that does not say it. */
const USUAL = 45;
export const usualOf = (plan: Plan): number => plan.wishes?.minutes ?? USUAL;
/** The lengths of the routines, a short one, the usual one and a long one. */
export const lengthsOf = (plan: Plan): number[] => { const m = usualOf(plan); return [m === 30 ? 20 : m - 15, m, m + 15]; };
/** The kind of a plan that names no kinds. Hevy's own Trainer has a section called Next Workout, so this name stays away from it. */
const ONE_KIND = "My gym plan";

/** The routine, with the answers that it was made from. A plan without them was not made on the page. */
export type Plan = Routine & { wishes?: Wishes };

export interface Slot { title: string; workout: number; minutes: number }

/** What the page knows about one routine in Hevy. */
export interface SlotState {
  id?: string;
  /** What Hevy has now, as a hash. */
  sent?: string;
  /** When a create was started whose answer is not known. */
  creating?: string;
  /** The user deleted the routine in Hevy. */
  gone?: boolean;
}

export interface NextState {
  on: boolean;
  /** The routines in Hevy that belong to this page, by title. */
  routines?: Record<string, SlotState>;
  /** Set after a write that failed. */
  failed?: boolean;
}

type Client = Pick<HevyClient, "createRoutine" | "updateRoutine" | "getAllRoutines">;

/** The routines for Hevy, with the kinds in the order of the plan and the short one first in each kind. */
export function slotsOf(plan: Plan, p: { next: number; last: (string | null)[] }): Slot[] {
  const oldest = new Map<string, number>();
  for (const [i, w] of plan.workouts.entries()) {
    const kind = w.group ?? ONE_KIND, best = oldest.get(kind);
    if (best === undefined || (p.last[i] ?? "") < (p.last[best] ?? "")) oldest.set(kind, i);
  }
  return [...oldest].flatMap(([kind, workout]) => lengthsOf(plan).map((minutes) => ({ title: `${kind} ${minutes} min`, workout, minutes })));
}

/** The workout in Hevy's shape. `wait` is a sentence for heavy leg work shortly after a run. Throws when Hevy's id of an exercise is not known, because a routine with a missing exercise looks complete. */
export function toHevy(title: string, day: Today, ids: ReadonlyMap<string, string>, wait: string | null = null, unit: WeightUnit = "kg") {
  const easy = !!day.lighter && !day.lighter.skipped;
  return {
    routine: {
      title, folder_id: null,
      notes: `${wait ? `${wait} ` : ""}${day.name}, about ${day.minutes} minutes.${day.leftOut.length ? ` Left out for the time: ${day.leftOut.join(", ")}.` : ""}${easy ? " Lighter week, with fewer sets and the same weights." : ""} This routine changes after you do it.`,
      exercises: day.lifts.map((l) => {
        const id = ids.get(l.title);
        if (!id) throw new Error(`Hevy has no exercise ${l.title}.`);
        const note = l.kg === undefined ? "Choose a weight for these repetitions." : easy ? `Lighter week. Stop at ${l.reps[0]}, also when you can do more.` : l.next ? `Take the next weight above ${weightText(l.kg, unit)}.` : l.change === "up" ? "More weight than last time." : l.until ? `Do ${l.until} or more in each set, then the weight goes up.` : null;
        return {
          exercise_template_id: id, superset_id: null, rest_seconds: l.rest, notes: note,
          sets: [
            ...l.warmupSets.map((s) => ({ type: "warmup", weight_kg: s.kg, reps: s.reps })),
            ...Array.from({ length: l.sets }, () => ({ type: "normal", weight_kg: l.next ? null : (l.kg ?? null), rep_range: { start: l.reps[0], end: l.reps[1] } })),
          ],
        };
      }),
    },
  };
}

const idOf = (d: unknown): string | undefined => {
  const r = (d as any)?.routine ?? d, one = Array.isArray(r) ? r[0] : r;
  return typeof one?.id === "string" ? one.id : undefined;
};

/** Brings one routine in Hevy up to date and gives its new state. `save` runs before a create, so that a lost answer never leads to a second routine. */
export async function sendSlot(client: Client, state: SlotState, body: ReturnType<typeof toHevy>, save: (s: SlotState) => Promise<unknown>): Promise<SlotState> {
  if (state.gone) return state;
  const sent = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  if (state.id && state.sent === sent) return state;
  let { id } = state;
  // Hevy gives no notes back, so the time tells its own routine from one of the user's with the same name. Two clocks can differ a little.
  const since = Date.parse(state.creating ?? "") - 60_000;
  if (!id && state.creating) id = (await client.getAllRoutines()).find((r) => r.title === body.routine.title && Date.parse(r.created_at) >= since)?.id;
  if (id) {
    try {
      await client.updateRoutine(id, body);
    } catch (err) {
      if (err instanceof HevyHttpError && err.status === 404) return { gone: true };
      throw err;
    }
  } else {
    await save({ creating: new Date().toISOString() });
    id = idOf(await client.createRoutine(body));
    if (!id) throw new Error("Hevy created a routine and did not name it.");
  }
  return { id, sent };
}
