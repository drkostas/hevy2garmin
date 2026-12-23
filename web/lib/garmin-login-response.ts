import { NextResponse } from "next/server";
import { DBTokenStore } from "garmin-auth";
import { signInReply, type SignInResult } from "hevy2garmin";
import { GARMIN_TOKEN_PLATFORM, resetGarminClient } from "@/lib/garmin-upload";
import { tokensFromResult, type WorkerLoginResult } from "@/lib/garmin-login-worker";

/** Persist the DI tokens (nested {garmin_tokens:{...}}) for the sync engine. */
async function persist(url: string, result: WorkerLoginResult): Promise<void> {
  const tokens = tokensFromResult(result);
  if (!tokens) throw new Error("Login succeeded but no DI tokens were returned.");
  const store = new DBTokenStore(url, GARMIN_TOKEN_PLATFORM);
  await store.save(tokens);
  resetGarminClient();
}

/**
 * The HTTP response both Garmin sign-in steps give. A success stores the session first. Every
 * other outcome is worded by the engine's signInReply, so this dashboard and any other app
 * built on the engine answer each outcome the same way.
 */
export async function toResponse(url: string, result: WorkerLoginResult | SignInResult): Promise<NextResponse> {
  if (result.status === "success") {
    try {
      await persist(url, result as WorkerLoginResult);
    } catch (err) {
      return NextResponse.json(
        { status: "error", error: err instanceof Error ? err.message : String(err) },
        { status: 500 },
      );
    }
  }
  const reply = signInReply(result);
  return NextResponse.json(reply.body, { status: reply.httpStatus });
}

/** The answer when no database is configured, given before Garmin is asked. */
export function noDatabaseResponse(): NextResponse {
  return NextResponse.json(
    { status: "error", error: "DATABASE_URL is not configured; cannot store the session." },
    { status: 503 },
  );
}
