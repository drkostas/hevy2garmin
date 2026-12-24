import { workerLogin } from "@/lib/garmin-login-worker";
import { garminStep } from "@/lib/try-garmin";
import { refuse, strings, tryRoute } from "@/lib/try-out";

export const dynamic = "force-dynamic";

/** POST /api/try/garmin with { email, password }. The password is used for this one sign-in and kept nowhere. */
export const POST = tryRoute(async (req, app) => {
  const { email, password } = await strings(req, "email", "password");
  if (!email.trim() || !password) return refuse(400, "Enter your Garmin email and password.");
  return garminStep(req, app, () => workerLogin(email.trim(), password));
});
