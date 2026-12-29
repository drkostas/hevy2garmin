import { swapReasons, type SwapReason } from "hevy2garmin/planner";
import { answer, HOUR_MS, kept, refuse, seal, tryRoute, unseal } from "@/lib/try-out";
import { swapped, swapsFor, tryView } from "@/lib/try-plan";

export const dynamic = "force-dynamic";

const text = (x: unknown) => (typeof x === "string" ? x : undefined);

/**
 * POST /api/try/plan/replace names the exercises that can stand in the place of one, and with `to` and `reason` it
 * gives the plan with that exercise. The planner has to offer it, so nothing else gets into the plan.
 */
export const POST = tryRoute(async (req, app) => {
  const hevy = kept(req, app, "try_hevy");
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const log = unseal(app, "try_log", text(b?.log)), old = unseal(app, "try_plan", text(b?.plan));
  if (!hevy || log?.userId !== hevy.userId || old?.userId !== hevy.userId) return refuse(401, "Sign in with Hevy again.", "hevy");
  const from = text(b?.from), to = text(b?.to), reason = text(b?.reason);
  if (!Number.isInteger(b?.workout) || !from) return refuse(400, "Name the workout and the exercise.");
  const workout = b!.workout as number;
  try {
    if (!to) return answer({ ok: true, replacements: swapsFor(old.plan, log.log, workout, from).map(({ name, title }) => ({ name, title })) });
    if (!reason || !Object.hasOwn(swapReasons, reason)) return refuse(400, "Say why.");
    const plan = swapped(old.plan, log.log, workout, from, to, reason as SwapReason);
    if (!plan) return refuse(409, "The planner does not offer this exercise here.");
    return answer({ ok: true, plan: seal(app, "try_plan", { userId: hevy.userId, plan }, Date.now() + HOUR_MS), view: tryView(plan, log.log) });
  } catch (err) {
    console.warn(`[try] ${err instanceof Error ? err.name : "error"} at another exercise`);
    return refuse(500, "This did not work. Try again.");
  }
});
