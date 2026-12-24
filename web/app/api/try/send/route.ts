import { isTokenRejection } from "garmin-auth";
import { garminGateway, memorySyncStore, syncOneWorkout, type SyncDeps } from "hevy2garmin";
import { garminClient } from "@/lib/try-garmin";
import { answer, forget, kept, refuse, strings, tryRoute } from "@/lib/try-out";
import { lastWorkouts } from "@/lib/try-workouts";

export const dynamic = "force-dynamic";
/** Garmin can take most of a minute to make an activity from a file. */
export const maxDuration = 60;

/** Visitors with a send that still runs, so that a second press cannot send the workout twice. */
const sending = new Set<string>();
const page = (id: number | null) => (id === null ? null : `https://connect.garmin.com/modern/activity/${id}`);

/**
 * POST /api/try/send with { id } sends one workout to the visitor's Garmin account.
 *
 * It looks first and sends second. With an activity already at that time the engine would give that
 * activity the workout's name, and a page for trying things out must not change what somebody has.
 */
export const POST = tryRoute(async (req, app) => {
  const { id } = await strings(req, "id");
  const hevy = kept(req, app, "try_hevy");
  const garmin = kept(req, app, "try_garmin");
  if (!hevy) return refuse(401, "Sign in with Hevy again.", "hevy");
  if (!garmin) return refuse(401, "Sign in to Garmin first.", "garmin");
  if (sending.has(hevy.userId)) return refuse(409, "Your workout is still on its way.");
  sending.add(hevy.userId);
  try {
    const workouts = await lastWorkouts(hevy.token);
    if (workouts === "ended") {
      const res = refuse(401, "Sign in with Hevy again.", "hevy");
      forget(res, "try_hevy");
      return res;
    }
    const workout = workouts.find((w) => String(w.id) === id);
    if (!workout) return refuse(404, "Hevy does not show this workout any more.");

    const gateway = garminGateway(garminClient(garmin.token));
    const deps: SyncDeps = { store: memorySyncStore(), gateway: async () => gateway, fetchWorkouts: async () => [workout] };
    const options = { targetHevyId: id, hrFusion: false };
    const look = await syncOneWorkout(deps, options);
    if (look.existingGarminActivityId !== null) return answer({ status: "already_there", url: page(look.existingGarminActivityId) });
    if (!look.wouldUpload) return refuse(502, "This workout cannot be sent.");

    const sent = await syncOneWorkout(deps, { ...options, dryRun: false });
    if (sent.status === "synced") return answer({ status: "sent", url: page(sent.garminActivityId) });
    if (sent.status === "processing") return answer({ status: "processing", url: null });
    console.warn(`[try] a send ended as ${sent.status}`);
    return refuse(502, "Garmin did not take this workout.");
  } catch (err) {
    if (isTokenRejection(err)) {
      const res = refuse(401, "Sign in to Garmin again.", "garmin");
      forget(res, "try_garmin");
      return res;
    }
    console.warn(`[try] ${err instanceof Error ? err.name : "error"} at a send`);
    return refuse(502, "Hevy or Garmin did not answer. Look at Garmin Connect before you try again.");
  } finally {
    sending.delete(hevy.userId);
  }
});
