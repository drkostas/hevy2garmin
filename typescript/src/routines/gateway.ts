/**
 * The Garmin calls a routine needs, over one rate limiter (#829).
 *
 * Planned workouts live under Garmin's workout service, apart from activities,
 * so they have their own gateway. As with `garminGateway`, one limiter per
 * gateway spaces every call in a run (#599), and a host passes spies in tests.
 */
import type { GarminClient } from "garmin-auth";
import { deleteConnectApi } from "../garmin";
import { createRateLimiter, type RateLimitOptions } from "../rate-limit";
import { parseWorkoutLibrary, type GarminLibraryWorkout } from "./library";

export interface RoutineGateway {
  /**
   * READ: the user's saved workouts. Throws when Garmin's answer is not a list,
   * so a failed listing never reads as an empty library.
   */
  listWorkouts(): Promise<GarminLibraryWorkout[]>;
  /**
   * READ: whether Garmin no longer has a workout. Only a definite 404 is true.
   * Any other failure is false, so the caller keeps what it would have done (#729).
   */
  workoutGone(workoutId: string): Promise<boolean>;
  /** WRITE: create a planned workout, returning Garmin's id for it, or null when the answer had none. */
  createWorkout(payload: Record<string, unknown>): Promise<string | null>;
  /** WRITE: delete a saved workout. "gone" when Garmin no longer had it. */
  deleteWorkout(workoutId: string): Promise<"deleted" | "gone">;
  /** WRITE: put a workout on a calendar date, returning the entry's id, or null when the answer had none. */
  schedule(workoutId: string, date: string): Promise<string | null>;
  /** WRITE: remove a calendar entry. "gone" when Garmin no longer had it. */
  unschedule(scheduleId: string): Promise<"deleted" | "gone">;
}

const idOf = (v: unknown): string | null => (v == null || v === "" ? null : String(v));

/** The real gateway over a signed-in client. */
export function routineGateway(client: GarminClient, options: RateLimitOptions = {}): RoutineGateway {
  const limit = createRateLimiter(options);
  return {
    listWorkouts: async () =>
      parseWorkoutLibrary(
        await limit(() => client.connectapi<unknown>("/workout-service/workouts?start=1&limit=999&myWorkoutsOnly=true")),
      ),
    workoutGone: async (workoutId) => {
      try {
        await limit(() => client.connectapi(`/workout-service/workout/${workoutId}`));
        return false;
      } catch (err) {
        return (err as { status?: unknown })?.status === 404;
      }
    },
    createWorkout: async (payload) => {
      const res = await limit(() => client.post<{ workoutId?: unknown }>("/workout-service/workout", payload));
      return idOf(res?.workoutId);
    },
    deleteWorkout: (workoutId) => limit(() => deleteConnectApi(client, `/workout-service/workout/${workoutId}`)),
    schedule: async (workoutId, date) => {
      const res = await limit(() =>
        client.post<{ workoutScheduleId?: unknown }>(`/workout-service/schedule/${workoutId}`, { date }),
      );
      return idOf(res?.workoutScheduleId);
    },
    unschedule: (scheduleId) => limit(() => deleteConnectApi(client, `/workout-service/schedule/${scheduleId}`)),
  };
}
