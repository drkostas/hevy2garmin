import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { hevyAuthorizeUrl } from "hevy2garmin";
import { hevyRedirectUri, keep, tryRoute } from "@/lib/try-out";

export const dynamic = "force-dynamic";

/** GET /api/try/hevy sends the visitor to Hevy, where they allow the app or refuse it. */
export const GET = tryRoute(async (req, app) => {
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(hevyAuthorizeUrl({ clientId: app.clientId, redirectUri: hevyRedirectUri(req), state }), 303);
  res.headers.set("Cache-Control", "private, no-store");
  keep(res, app, "try_state", { state }, Date.now() + 10 * 60 * 1000);
  return res;
});
