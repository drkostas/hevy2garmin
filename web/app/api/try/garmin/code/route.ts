import { workerLoginMfa } from "@/lib/garmin-login-worker";
import { garminStep } from "@/lib/try-garmin";
import { refuse, strings, tryRoute } from "@/lib/try-out";

export const dynamic = "force-dynamic";

/** POST /api/try/garmin/code with { session_id, mfa_code }, when Garmin asks for a code. */
export const POST = tryRoute(async (req, app) => {
  const { session_id, mfa_code } = await strings(req, "session_id", "mfa_code");
  if (!session_id || !mfa_code.trim()) return refuse(400, "Enter the code that Garmin sent you.");
  return garminStep(req, app, () => workerLoginMfa(session_id, mfa_code.trim()));
});
