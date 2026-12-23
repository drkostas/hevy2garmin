/**
 * Send Hevy routines to Garmin as planned workouts, put them on the calendar,
 * take them off, and remove them (#829, moved here from the web app's
 * `garmin-routine-sync`).
 *
 * The host keeps its own record of what it sent through a `RoutineStore`, the
 * way a workout sync keeps its own through a `SyncStore`. Every Garmin call goes
 * through a `RoutineGateway`. Nothing here reads a database or the network
 * directly.
 */
import { routineToGarminWorkout, type HevyRoutine, type WorkoutBuildOptions } from "./builder";
import type { RoutineGateway } from "./gateway";
import { staleWorkoutIds, workoutContentHash, type GarminLibraryWorkout } from "./library";
import { todayInZone } from "./recurring";

/**
 * Where a synced routine stands.
 * - `success`: its workout is on Garmin and every booked date is on it.
 * - `schedule_pending`: it was created again and some dates could not be booked
 *   on the new workout. Never skipped, so the next sync tries them again.
 * - `missing_on_garmin`: Garmin no longer has its workout, usually because it was
 *   deleted in Garmin Connect.
 */
export type RoutineStatus = "success" | "schedule_pending" | "missing_on_garmin";

export interface SyncedRoutine {
  garminWorkoutId: string | null;
  status: RoutineStatus | null;
  /** The hash of the payload last sent, so an unchanged routine is not sent again. */
  contentHash: string | null;
}

/** One calendar entry. Its id is null when Garmin's answer had none. */
export interface RoutineSchedule {
  scheduleId: string | null;
  /** YYYY-MM-DD */
  date: string;
}

/** The host's record of the routines it sent and the dates it booked. */
export interface RoutineStore {
  routine(hevyId: string): Promise<SyncedRoutine | null>;
  /** Every recorded routine that has a Garmin workout id. */
  syncedRoutines(): Promise<Array<{ hevyId: string; garminWorkoutId: string; status: RoutineStatus | null }>>;
  /** Record a routine as sent, with status `success`, replacing what was recorded before. */
  saveRoutine(
    hevyId: string,
    row: { garminWorkoutId: string | null; title: string; contentHash: string },
  ): Promise<void>;
  setRoutineStatus(hevyId: string, status: RoutineStatus): Promise<void>;
  schedules(hevyId: string): Promise<RoutineSchedule[]>;
  addSchedule(hevyId: string, schedule: RoutineSchedule): Promise<void>;
  /** Remove one entry, matched by its id and date. */
  removeSchedule(hevyId: string, schedule: RoutineSchedule): Promise<void>;
  /** Forget the routine and every date booked for it. */
  forgetRoutine(hevyId: string): Promise<void>;
}

export interface RoutineSyncOptions extends WorkoutBuildOptions {
  /** Send it again even when the content hash says nothing changed. */
  force?: boolean;
  /**
   * Today (YYYY-MM-DD) in the user's zone. After a routine is created again, its
   * dates from today on are booked on the new workout and earlier ones dropped.
   * UTC today when not given.
   */
  today?: string;
}

export interface RoutineSyncResult {
  hevyId: string;
  title: string;
  /** `skipped` means the routine was already on Garmin and unchanged (#603). */
  status: "synced" | "skipped" | "error";
  garminWorkoutId: string | null;
  error: string | null;
  /** Some booked dates could not be moved to the new workout yet. The next sync tries again. */
  schedulePending: boolean;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

/**
 * Book a re-created workout on the dates its routine had.
 *
 * Garmin deletes a workout's calendar entries with the workout, so after the
 * delete-then-create in `syncRoutine` the routine is off the calendar while the
 * store still lists its dates. Today-or-later dates are booked again on the new
 * workout and their old entries replaced. Past dates are dropped, since booking
 * them again would put a stale planned workout into calendar history. A date
 * that fails to book keeps its old entry, so the next sync can try again. Ported
 * from the Python sync. Returns whether any date is still waiting.
 */
async function rebookSchedules(
  gateway: RoutineGateway,
  store: RoutineStore,
  hevyId: string,
  garminWorkoutId: string,
  today: string,
): Promise<boolean> {
  const byDate = new Map<string, RoutineSchedule[]>();
  for (const row of await store.schedules(hevyId)) {
    byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
  }
  let pending = false;
  for (const [date, old] of byDate) {
    if (isDate(date) && date >= today) {
      try {
        const scheduleId = await gateway.schedule(garminWorkoutId, date);
        await store.addSchedule(hevyId, { scheduleId, date });
      } catch {
        pending = true;
        continue;
      }
    }
    for (const row of old) await store.removeSchedule(hevyId, row);
  }
  return pending;
}

/**
 * Create a Garmin planned workout from a Hevy routine and record it.
 *
 * An unchanged routine is skipped unless Garmin no longer has its workout
 * (#603, #729). Otherwise the tracked workout and any copy of ours left in the
 * library are deleted first and the workout is created after, so a failure in
 * between leaves no workout rather than two (#602). Never throws.
 */
export async function syncRoutine(
  gateway: RoutineGateway,
  store: RoutineStore,
  routine: HevyRoutine,
  options: RoutineSyncOptions = {},
): Promise<RoutineSyncResult> {
  const hevyId = String(routine.id ?? "");
  const title = String(routine.title ?? routine.name ?? "");
  const result = (r: Partial<RoutineSyncResult>): RoutineSyncResult => ({
    hevyId,
    title,
    status: "error",
    garminWorkoutId: null,
    error: null,
    schedulePending: false,
    ...r,
  });
  try {
    if (!hevyId) return result({ error: "the routine has no id" });
    const payload = routineToGarminWorkout(routine, options);
    const workoutName = String(payload.workoutName ?? "");
    const contentHash = workoutContentHash(payload);
    const existing = await store.routine(hevyId);

    // Nothing changed, so there is nothing to do. The hash covers the GENERATED
    // payload, so a change to the builder sends everything again on its own
    // (`sync.py:1036-1046`). `schedule_pending` is never skipped: that row is
    // unfinished, and skipping it would strand the dates still to book.
    let status: RoutineStatus = existing?.status ?? "success";
    if (!options.force && existing?.contentHash === contentHash && status === "success") {
      // A workout deleted in Garmin Connect still has a `success` row, because
      // nothing said so. Skipping it would leave the routine impossible to send
      // again, so Garmin is asked first (#729).
      const gone = existing.garminWorkoutId != null && (await gateway.workoutGone(existing.garminWorkoutId));
      if (!gone) return result({ status: "skipped", garminWorkoutId: existing.garminWorkoutId });
      status = "missing_on_garmin";
    }

    // What Garmin actually has, so copies left by an earlier sync, a crash or a
    // reset store are removed rather than piling up. A listing that fails is
    // "unknown", not "empty": only the tracked id is then removed.
    let library: GarminLibraryWorkout[] = [];
    try {
      library = await gateway.listWorkouts();
    } catch {
      library = [];
    }
    // Delete BEFORE creating. The other order means a failure in between leaves
    // two workouts. This order leaves none, and the next sync puts it back.
    for (const staleId of staleWorkoutIds(library, workoutName, existing?.garminWorkoutId ?? null, existing ? status : null)) {
      try {
        await gateway.deleteWorkout(staleId);
      } catch {
        // A stale copy that could not be removed is untidy. Failing the sync over
        // it would leave no current workout at all.
      }
    }

    const garminWorkoutId = await gateway.createWorkout(payload);
    await store.saveRoutine(hevyId, { garminWorkoutId, title, contentHash });
    let schedulePending = false;
    if (existing && garminWorkoutId != null) {
      try {
        schedulePending = await rebookSchedules(gateway, store, hevyId, garminWorkoutId, options.today ?? todayInZone(undefined));
      } catch {
        // The workout is created and recorded. Dates that could not be read or
        // moved are tried again on the next sync.
        schedulePending = true;
      }
      if (schedulePending) await store.setRoutineStatus(hevyId, "schedule_pending");
    }
    return result({ status: "synced", garminWorkoutId, schedulePending });
  } catch (err) {
    return result({ error: message(err) });
  }
}

/**
 * Flag recorded routines whose Garmin workout no longer exists.
 *
 * `library` is a full listing, and `null` means the listing FAILED. On null this
 * does nothing at all, because reading an error as "the user deleted everything"
 * would flip every routine to missing at once (`reconcile.py:77-114`). An id that
 * shows up again flips back to `success`, which heals a false positive from a
 * truncated listing. `schedule_pending` rows are never promoted, since that
 * would cancel their retry. Best effort, never throws. Returns the routine ids
 * whose status changed.
 */
export async function reconcileMissingRoutines(
  store: RoutineStore,
  library: GarminLibraryWorkout[] | null,
): Promise<string[]> {
  if (library === null) return [];
  const present = new Set(library.map((w) => String(w.id)));
  const changed: string[] = [];
  try {
    for (const row of await store.syncedRoutines()) {
      const status = row.status ?? "success";
      const isPresent = present.has(String(row.garminWorkoutId));
      if (!isPresent && status !== "missing_on_garmin") {
        await store.setRoutineStatus(row.hevyId, "missing_on_garmin");
        changed.push(row.hevyId);
      } else if (isPresent && status === "missing_on_garmin") {
        await store.setRoutineStatus(row.hevyId, "success");
        changed.push(row.hevyId);
      }
    }
  } catch {
    // A reconcile that cannot run must not fail the sync it is part of.
  }
  return changed;
}

/** Send several routines in turn, then flag the ones whose workout is gone from Garmin. */
export async function syncAllRoutines(
  gateway: RoutineGateway,
  store: RoutineStore,
  routines: HevyRoutine[],
  options: RoutineSyncOptions = {},
): Promise<{ results: RoutineSyncResult[]; reconciled: string[] }> {
  const results: RoutineSyncResult[] = [];
  for (const routine of routines) results.push(await syncRoutine(gateway, store, routine, options));
  let library: GarminLibraryWorkout[] | null;
  try {
    library = await gateway.listWorkouts();
  } catch {
    library = null;
  }
  return { results, reconciled: await reconcileMissingRoutines(store, library) };
}

export interface ScheduleOutcome {
  date: string;
  /** `already` means the routine was booked on that date before, so nothing was sent. */
  status: "scheduled" | "already" | "error";
  scheduleId: string | null;
  error: string | null;
}

/**
 * Put a sent routine on calendar dates. A date it is already booked on is left
 * as it is, so asking twice never makes two entries. Fails as a whole only when
 * the routine has no workout on Garmin to book.
 */
export async function scheduleRoutine(
  gateway: RoutineGateway,
  store: RoutineStore,
  hevyId: string,
  dates: string[],
): Promise<{ results: ScheduleOutcome[]; error: string | null }> {
  try {
    const row = await store.routine(hevyId);
    if (!row?.garminWorkoutId) return { results: [], error: "the routine is not on Garmin yet" };
    if (row.status === "missing_on_garmin") {
      return { results: [], error: "Garmin no longer has the routine's workout, so it has to be sent again first" };
    }
    const booked = new Set((await store.schedules(hevyId)).map((s) => s.date));
    const results: ScheduleOutcome[] = [];
    for (const date of [...new Set(dates)]) {
      if (!isDate(date)) {
        results.push({ date, status: "error", scheduleId: null, error: "not a date (YYYY-MM-DD)" });
      } else if (booked.has(date)) {
        results.push({ date, status: "already", scheduleId: null, error: null });
      } else {
        try {
          const scheduleId = await gateway.schedule(row.garminWorkoutId, date);
          await store.addSchedule(hevyId, { scheduleId, date });
          booked.add(date);
          results.push({ date, status: "scheduled", scheduleId, error: null });
        } catch (err) {
          results.push({ date, status: "error", scheduleId: null, error: message(err) });
        }
      }
    }
    return { results, error: null };
  } catch (err) {
    return { results: [], error: message(err) };
  }
}

/**
 * Take a routine off a calendar date. An entry Garmin no longer has (404), most
 * often because the workout was deleted in Garmin Connect and took its entries
 * with it, is removed from the record too (#729). An entry with no id from Garmin
 * cannot be removed from here and stays. Never throws.
 */
export async function unscheduleRoutine(
  gateway: RoutineGateway,
  store: RoutineStore,
  hevyId: string,
  date: string,
): Promise<{ status: "unscheduled" | "error"; removed: number; error: string | null }> {
  let removed = 0;
  try {
    for (const row of (await store.schedules(hevyId)).filter((s) => s.date === date)) {
      if (row.scheduleId == null) {
        return { status: "error", removed, error: `Garmin gave no id for the entry on ${date}, so it cannot be removed from here` };
      }
      await gateway.unschedule(row.scheduleId);
      await store.removeSchedule(hevyId, row);
      removed += 1;
    }
    return { status: "unscheduled", removed, error: null };
  } catch (err) {
    return { status: "error", removed, error: message(err) };
  }
}

/**
 * Remove a sent routine: delete its workout on Garmin and forget it (#733).
 * Garmin deletes a workout's calendar entries with it, so its dates go too. A
 * workout already gone (404) is forgotten anyway. Any other failure keeps
 * everything, so a removal never leaves Garmin with a workout the host no
 * longer lists. Never throws.
 */
export async function removeRoutine(
  gateway: RoutineGateway,
  store: RoutineStore,
  hevyId: string,
): Promise<{ status: "removed" | "error"; error: string | null }> {
  try {
    const row = await store.routine(hevyId);
    if (row?.garminWorkoutId != null) await gateway.deleteWorkout(row.garminWorkoutId);
    await store.forgetRoutine(hevyId);
    return { status: "removed", error: null };
  } catch (err) {
    return { status: "error", error: message(err) };
  }
}
