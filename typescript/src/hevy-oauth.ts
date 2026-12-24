/**
 * "Sign in with Hevy": the three steps of Hevy's OAuth sign-in, for an app that other people
 * connect to their own Hevy account (https://developers.hevy.com/authentication).
 *
 *   1. Send the person to `hevyAuthorizeUrl(...)` with a random `state`.
 *   2. Hevy sends them back to `redirectUri` with `code` and the same `state`, or with
 *      `error=access_denied`. Check the state, then call `exchangeHevyCode` once.
 *   3. The access token lives one hour. `refreshHevyTokens` gives a new pair and ends the old
 *      refresh token, so store the new pair before using it, and never refresh from two places.
 *
 * Steps 2 and 3 need the client secret, so they run on a server and never in a browser. An error
 * here names the step and Hevy's own error code, and never a code, a token or the secret.
 */
export const HEVY_AUTHORIZE_URL = "https://hevy.com/oauth/authorize";
export const HEVY_TOKEN_URL = "https://hevy.com/api/token";

/** The app's own credentials, from the OAuth apps page of Hevy's developer portal. */
export interface HevyOAuthApp {
  clientId: string;
  clientSecret: string;
}

export interface HevyTokens {
  accessToken: string;
  /** Works once. */
  refreshToken: string;
  /** When the access token ends, in epoch milliseconds. */
  expiresAt: number;
}

/** The first exchange also says who signed in. A refresh does not. */
export interface HevySignIn extends HevyTokens {
  userId: string;
  username: string | null;
}

export interface HevyOAuthOptions {
  fetchImpl?: typeof fetch;
  /** The clock, in epoch milliseconds. */
  now?: () => number;
}

/** Hevy refused a sign-in step. `code` is its error code, such as `invalid_grant`, when it gave one. */
export class HevyOAuthError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null) {
    super(message);
    this.name = "HevyOAuthError";
  }
}

/** The page on hevy.com where a person allows the app. `state` must be random and checked on return. */
export function hevyAuthorizeUrl({ clientId, redirectUri, state }: { clientId: string; redirectUri: string; state: string }): string {
  if (!clientId || !redirectUri || !state) throw new Error("clientId, redirectUri and state are all needed.");
  return `${HEVY_AUTHORIZE_URL}?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state })}`;
}

async function askForTokens(
  step: string,
  grant: Record<string, string>,
  app: HevyOAuthApp,
  { fetchImpl = fetch, now = Date.now }: HevyOAuthOptions,
): Promise<{ tokens: HevyTokens; answer: Record<string, unknown> }> {
  const asked = now();
  const res = await fetchImpl(HEVY_TOKEN_URL, {
    method: "POST",
    headers: { Accept: "application/json" },
    body: new URLSearchParams({ ...grant, client_id: app.clientId, client_secret: app.clientSecret }),
    // The body holds the secret, so it goes to this address or nowhere.
    redirect: "error",
  });
  const answer = (await res.json().catch(() => ({}))) as Record<string, unknown> | null;
  const text = (name: string) => (typeof answer?.[name] === "string" && answer[name] ? (answer[name] as string) : null);
  if (!res.ok) {
    const code = text("error");
    // Only a plain code is repeated, because the rest of an answer could hold what was sent.
    const known = code && /^[a-z_]{1,40}$/.test(code) ? code : null;
    throw new HevyOAuthError(`Hevy refused the ${step} (${res.status}${known ? `, ${known}` : ""}).`, res.status, known);
  }
  const accessToken = text("access_token");
  const refreshToken = text("refresh_token");
  if (!accessToken || !refreshToken) throw new HevyOAuthError(`Hevy answered the ${step} without tokens.`, res.status, null);
  const seconds = Number(answer?.expires_in);
  const expiresAt = asked + (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000;
  return { tokens: { accessToken, refreshToken, expiresAt }, answer: answer ?? {} };
}

/** Exchange the code Hevy sent back. A code works once and ends after 10 minutes. */
export async function exchangeHevyCode(code: string, app: HevyOAuthApp, options: HevyOAuthOptions = {}): Promise<HevySignIn> {
  const { tokens, answer } = await askForTokens("sign-in", { grant_type: "authorization_code", code }, app, options);
  return {
    ...tokens,
    userId: String(answer.user_id ?? ""),
    username: typeof answer.username === "string" ? answer.username : null,
  };
}

/** Get a new pair. The refresh token given here stops working as soon as Hevy answers. */
export async function refreshHevyTokens(refreshToken: string, app: HevyOAuthApp, options: HevyOAuthOptions = {}): Promise<HevyTokens> {
  return (await askForTokens("renewal", { grant_type: "refresh_token", refresh_token: refreshToken }, app, options)).tokens;
}
