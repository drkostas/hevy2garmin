import { GarminClient, type GarminDiTokens } from "garmin-auth";
import { signInReply, type HevyOAuthApp, type SignInResult } from "hevy2garmin";
import { tokensFromResult, type WorkerLoginResult } from "./garmin-login-worker";
import { answer, HOUR_MS, keep, kept, refuse, tooMany } from "./try-out";
import type { NextRequest, NextResponse } from "next/server";

/**
 * One step of the visitor's sign-in to Garmin. It needs the sign-in with Hevy first, so that nobody can
 * use this site to try passwords without an account that Hevy knows. Only the token that ends by itself
 * is kept, and the one that could renew it is dropped here.
 */
export async function garminStep(req: NextRequest, app: HevyOAuthApp, step: () => Promise<WorkerLoginResult>): Promise<NextResponse> {
  const hevy = kept(req, app, "try_hevy");
  if (!hevy) return refuse(401, "Sign in with Hevy first.", "hevy");
  if (tooMany(hevy.userId)) return refuse(429, "That were many tries. Wait a quarter of an hour, then try again.");
  let result: WorkerLoginResult;
  try {
    result = await step();
  } catch {
    return refuse(502, "Garmin did not answer. Try again in a moment.");
  }
  const tokens: GarminDiTokens | null = result.status === "success" ? tokensFromResult(result) : null;
  if (result.status === "success" && !tokens) return refuse(502, "Garmin did not finish the sign-in. Try again in a moment.");
  const { body, httpStatus } = signInReply(result as SignInResult);
  const res = answer(body, httpStatus);
  if (tokens) keep(res, app, "try_garmin", { token: tokens.di_token }, Date.now() + HOUR_MS);
  return res;
}

/** A client that can work until its token ends and cannot renew it. */
export function garminClient(token: string): GarminClient {
  const client = new GarminClient();
  client.loads(JSON.stringify({ di_token: token }));
  return client;
}
