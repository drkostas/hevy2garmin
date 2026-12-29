import { wishesOf } from "@/lib/gym-wishes";
import { answer, forget, HOUR_MS, kept, refuse, seal, tooMany, tryRoute, unseal } from "@/lib/try-out";
import { answersFrom, exercisesOf, halfYear, planFrom, tryView } from "@/lib/try-plan";
import { weightUnit } from "@/lib/weight-units";

export const dynamic = "force-dynamic";
/** The planner looks for the best week for some seconds. */
export const maxDuration = 60;

const SIGN_IN = "Sign in with Hevy again.";

/** GET /api/try/plan reads the visitor's last half year in Hevy and gives the questions, with answers that fit it. */
export const GET = tryRoute(async (req, app) => {
  const hevy = kept(req, app, "try_hevy");
  if (!hevy) return refuse(401, "Sign in with Hevy first.", "hevy");
  if (tooMany(`read:${hevy.userId}`, 10)) return refuse(429, "That was a lot of tries. Wait a quarter of an hour.");
  try {
    const log = await halfYear(hevy.token);
    if (log === "ended") {
      const res = refuse(401, SIGN_IN, "hevy");
      forget(res, "try_hevy");
      return res;
    }
    return answer({ workouts: log.length, exercises: exercisesOf(log), start: answersFrom(log), log: seal(app, "try_log", { userId: hevy.userId, log }, Date.now() + HOUR_MS) });
  } catch (err) {
    console.warn(`[try] ${err instanceof Error ? err.name : "error"} at the workouts for a plan`);
    return refuse(502, "Hevy did not answer. Try again in a moment.");
  }
});

/** POST /api/try/plan makes the plan from the answers and the sealed workouts. It is in the answer and nowhere else. */
export const POST = tryRoute(async (req, app) => {
  const hevy = kept(req, app, "try_hevy");
  const body = (await req.json().catch(() => null)) as { log?: unknown; unit?: unknown; answers?: unknown } | null;
  const log = unseal(app, "try_log", typeof body?.log === "string" ? body.log : undefined);
  if (!hevy || log?.userId !== hevy.userId) return refuse(401, SIGN_IN, "hevy");
  const wishes = wishesOf(body?.answers, weightUnit(body?.unit));
  if (!wishes) return refuse(400, "Choose one of the offered answers for each question.");
  if (tooMany(`plan:${hevy.userId}`, 15)) return refuse(429, "That was a lot of plans. Wait a quarter of an hour.");
  try {
    const plan = await planFrom(wishes, log.log);
    if (typeof plan === "string") return refuse(409, plan);
    return answer({ plan: seal(app, "try_plan", { userId: hevy.userId, plan }, Date.now() + HOUR_MS), view: tryView(plan, log.log) });
  } catch (err) {
    console.warn(`[try] ${err instanceof Error ? err.name : "error"} at a plan`);
    return refuse(500, "The plan could not be made. Try again.");
  }
});
