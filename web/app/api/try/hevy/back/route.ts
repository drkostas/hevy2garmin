import { exchangeHevyCode } from "hevy2garmin";
import { backToPage, forget, HOUR_MS, keep, kept, tryRoute } from "@/lib/try-out";

export const dynamic = "force-dynamic";

/**
 * GET /api/try/hevy/back is where Hevy sends the visitor. The state must be the one this browser got,
 * or somebody else's sign-in could be put into it. The refresh token is dropped here.
 */
export const GET = tryRoute(async (req, app) => {
  const asked = kept(req, app, "try_state");
  const { searchParams } = req.nextUrl;
  const code = searchParams.get("code");
  let res = backToPage(req, "failed");
  if (asked && searchParams.get("state") === asked.state) {
    if (searchParams.get("error") === "access_denied") res = backToPage(req, "refused");
    else if (code) {
      try {
        const { accessToken, expiresAt, userId, username } = await exchangeHevyCode(code, app);
        const signedIn = backToPage(req);
        keep(signedIn, app, "try_hevy", { token: accessToken, userId, username }, Math.min(expiresAt, Date.now() + HOUR_MS));
        res = signedIn;
      } catch (err) {
        console.warn(`[try] ${err instanceof Error ? err.name : "error"} at the sign-in with Hevy`);
      }
    }
  }
  forget(res, "try_state");
  return res;
});
