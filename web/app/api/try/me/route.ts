import { answer, forget, kept, refuse, tryRoute } from "@/lib/try-out";
import { lastWorkouts, shown } from "@/lib/try-workouts";

export const dynamic = "force-dynamic";

/** GET /api/try/me says who is signed in and gives their last workouts. */
export const GET = tryRoute(async (req, app) => {
  const hevy = kept(req, app, "try_hevy");
  const garmin = kept(req, app, "try_garmin") !== null;
  if (!hevy) return answer({ hevy: null, garmin, workouts: [] });
  try {
    const workouts = await lastWorkouts(hevy.token);
    if (workouts === "ended") {
      const res = answer({ hevy: null, garmin, workouts: [] });
      forget(res, "try_hevy");
      return res;
    }
    return answer({ hevy: { username: hevy.username }, garmin, workouts: workouts.map(shown) });
  } catch {
    return refuse(502, "Hevy did not answer. Try again in a moment.");
  }
});
