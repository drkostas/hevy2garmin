/**
 * The plan as routines in Hevy, so that the user picks one there and starts. There is one routine for each kind of
 * workout and each length, for example "Legs 45 min". Each holds the workout of its kind that was done longest ago.
 *
 * It is off until `gym_hevy` in app_cache says `on`. It writes its own routines and never touches another one. When
 * the user deletes one of them in Hevy, that one stays deleted until the user asks for it again.
 */
import { createHash } from "node:crypto";
import { HevyHttpError, type HevyClient } from "hevy2garmin";
import type { Routine, Today } from "hevy2garmin/planner";

/** The minutes that a routine is made for. The one in the middle is the usual day. */
export const LENGTHS = [30, 45, 60] as const;
export const USUAL = LENGTHS[1];
/** The kind of a plan that names no kinds. Hevy's own Trainer has a section called Next Workout, so this name stays away from it. */
const ONE_KIND = "My gym plan";

/** `group` is the kind of a workout, for example "Legs". The user can do the same kind twice in a row. */
export type Plan = Omit<Routine, "workouts"> & { workouts: (Routine["workouts"][number] & { group?: string })[] };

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
  return [...oldest].flatMap(([kind, workout]) => LENGTHS.map((minutes) => ({ title: `${kind} ${minutes} min`, workout, minutes })));
}

/** The workout in Hevy's shape. Throws when Hevy's id of an exercise is not known, because a routine with a missing exercise looks complete. */
export function toHevy(title: string, day: Today, ids: ReadonlyMap<string, string>) {
  const easy = !!day.lighter && !day.lighter.skipped;
  return {
    routine: {
      title, folder_id: null,
      notes: `${day.name}, about ${day.minutes} minutes.${day.leftOut.length ? ` Left out for the time: ${day.leftOut.join(", ")}.` : ""}${easy ? " Lighter week, with fewer sets and the same weights." : ""} This routine changes after you do it.`,
      exercises: day.lifts.map((l) => {
        const id = ids.get(l.title);
        if (!id) throw new Error(`Hevy has no exercise ${l.title}.`);
        const note = l.kg === undefined ? "Choose a weight for these repetitions." : easy ? `Lighter week. Stop at ${l.reps[0]}, also when you can do more.` : l.next ? `Take the next weight above ${l.kg} kg.` : l.change === "up" ? "More weight than last time." : l.until ? `Do ${l.until} or more in each set, then the weight goes up.` : null;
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
