import { NextResponse } from "next/server";
import { workerLogin } from "@/lib/garmin-login-worker";
import { signInWithCooldown } from "hevy2garmin";
import { noDatabaseResponse, toResponse } from "@/lib/garmin-login-response";
import { getDb } from "@/lib/db";
import { resolveDatabaseUrl } from "@/lib/database-url";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/garmin-login
 * Body: { email, password }
 *
 * Step 1 of the Garmin sign-in. Sends the credentials to the direct-login
 * Cloudflare Worker (which runs the SSO from a non-blocked edge IP), and on a
 * clean success persists the returned DI tokens into platform_credentials
 * ('garmin_tokens') via DBTokenStore so the sync engine can use them. The
 * password is forwarded to the Worker only to obtain a token and is never
 * stored or echoed back.
 *
 * When the account has two-factor enabled the Worker returns needs_mfa with a
 * session_id; the client then posts the code to /api/garmin-login-mfa.
 */

export async function POST(request: Request) {
  let body: { email?: unknown; password?: unknown } = {};
  try {
    const text = await request.text();
    if (text) body = JSON.parse(text);
  } catch {
    return NextResponse.json({ status: "error", error: "Invalid JSON body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) {
    return NextResponse.json(
      { status: "error", error: "Email and password are required." },
      { status: 400 },
    );
  }

  // Without a database the session could not be stored, so Garmin is not asked at all.
  const url = resolveDatabaseUrl();
  if (!url) return noDatabaseResponse();

  // The engine refuses while Garmin's cooldown runs, and records a new rate limit or clears the
  // cooldown in this same request. The browser used to record a rate limit for every
  // rate_limited answer, refusals included, so each press during a cooldown made it longer (#843).
  // A cooldown that cannot be read counts as none, so it never blocks the only way back in.
  const result = await signInWithCooldown(getDb(), () => workerLogin(email, password));
  return toResponse(url, result);
}
