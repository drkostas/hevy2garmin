/**
 * The next workout as a routine in Hevy, so that the user only opens Hevy and starts.
 *
 * It is off until `gym_hevy` in app_cache says `on`. It writes one routine and never touches another one. When
 * the user deletes that routine in Hevy, it stays deleted until the user asks for it again.
 */
import { createHash } from "node:crypto";
import { HevyHttpError, type HevyClient } from "hevy2garmin";
import type { Today } from "hevy2garmin/planner";

/** Hevy's own Trainer has a section called Next Workout, which shows another workout, so this name stays away from it. */
export const TITLE = "My gym plan";

export interface NextState {
  on: boolean;
  /** The routine in Hevy that belongs to this page. */
  id?: string;
  /** What Hevy has now, as a hash. */
  sent?: string;
  /** A create was started and its answer is not known. */
  creating?: boolean;
  /** The user deleted the routine in Hevy. */
  gone?: boolean;
  /** Set after a write that failed. */
  failed?: boolean;
  /** The time that the user has for one workout. `turn` names that workout, so the choice ends with it. */
  time?: { turn: string; minutes: number };
}

type Client = Pick<HevyClient, "createRoutine" | "updateRoutine" | "getAllRoutines">;

/** Names one turn of the row. It changes when a workout is logged. */
export const turnOf = (p: { next: number; last: (string | null)[] }) => `${p.next}|${p.last.join(",")}`;

/** The workout in Hevy's shape. Throws when Hevy's id of an exercise is not known, because a routine with a missing exercise looks complete. */
export function toHevy(day: Today, ids: ReadonlyMap<string, string>) {
  return {
    routine: {
      title: TITLE, folder_id: null,
      notes: `${day.name}, about ${day.minutes} minutes. This routine changes after each workout.`,
      exercises: day.lifts.map((l) => {
        const id = ids.get(l.title);
        if (!id) throw new Error(`Hevy has no exercise ${l.title}.`);
        const note = l.kg === undefined ? "Choose a weight for these repetitions." : l.next ? `Take the next weight above ${l.kg} kg.` : l.change === "up" ? "More weight than last time." : l.until ? `Do ${l.until} or more in each set, then the weight goes up.` : null;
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

/** Brings the routine in Hevy up to date and gives the new state. `save` runs before a create, so that a lost answer never leads to a second routine. */
export async function sendNext(client: Client, state: NextState, body: ReturnType<typeof toHevy>, save: (s: NextState) => Promise<unknown>): Promise<NextState> {
  if (!state.on || state.gone) return state;
  const sent = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  if (state.id && state.sent === sent) return state;
  let { id } = state;
  if (!id && state.creating) id = (await client.getAllRoutines()).find((r) => r.title === TITLE)?.id;
  if (id) {
    try {
      await client.updateRoutine(id, body);
    } catch (err) {
      if (err instanceof HevyHttpError && err.status === 404) return { on: true, gone: true, time: state.time };
      throw err;
    }
  } else {
    await save({ ...state, creating: true });
    id = idOf(await client.createRoutine(body));
    if (!id) throw new Error("Hevy created a routine and did not name it.");
  }
  return { on: true, id, sent, time: state.time };
}
