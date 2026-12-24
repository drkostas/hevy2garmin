import { describe, it, expect, vi, afterEach } from "vitest";
import { HevyClient, HevyAuthError } from "../src/hevy";
import { exchangeHevyCode, hevyAuthorizeUrl, HevyOAuthError, refreshHevyTokens } from "../src/hevy-oauth";

const APP = { clientId: "app-1", clientSecret: "the-secret" };
type Call = { url: string; init: RequestInit };
const answering = (status: number, body: unknown, calls: Call[] = []) =>
  (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;

afterEach(() => vi.unstubAllEnvs());

describe("hevyAuthorizeUrl", () => {
  it("carries the app, the way back and the state", () => {
    const url = new URL(hevyAuthorizeUrl({ clientId: "app-1", redirectUri: "https://app.example/back?x=1", state: "s&1" }));
    expect(url.origin + url.pathname).toBe("https://hevy.com/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({ client_id: "app-1", redirect_uri: "https://app.example/back?x=1", state: "s&1" });
  });
  it("refuses an empty state, which would switch off the check on return", () => {
    expect(() => hevyAuthorizeUrl({ clientId: "app-1", redirectUri: "https://app.example/back", state: "" })).toThrow();
  });
});

describe("the token exchange", () => {
  it("posts the code with the secret in the body and reads who signed in", async () => {
    const calls: Call[] = [];
    const out = await exchangeHevyCode("code-1", APP, {
      fetchImpl: answering(200, { access_token: "a", token_type: "Bearer", expires_in: 3600, refresh_token: "r", user_id: "u", username: "sam" }, calls),
      now: () => 1_000,
    });
    expect(out).toEqual({ accessToken: "a", refreshToken: "r", expiresAt: 3_601_000, userId: "u", username: "sam" });
    expect(calls[0].url).toBe("https://hevy.com/api/token");
    expect(calls[0].init.redirect).toBe("error");
    expect(Object.fromEntries(calls[0].init.body as URLSearchParams)).toEqual({
      grant_type: "authorization_code", code: "code-1", client_id: "app-1", client_secret: "the-secret",
    });
  });
  it("refreshes with the refresh token and gives the new pair", async () => {
    const calls: Call[] = [];
    const out = await refreshHevyTokens("old", APP, { fetchImpl: answering(200, { access_token: "a2", expires_in: 60, refresh_token: "r2" }, calls), now: () => 0 });
    expect(out).toEqual({ accessToken: "a2", refreshToken: "r2", expiresAt: 60_000 });
    expect(Object.fromEntries(calls[0].init.body as URLSearchParams)).toMatchObject({ grant_type: "refresh_token", refresh_token: "old" });
  });
  it("names the step and Hevy's code, and repeats nothing that was sent", async () => {
    const err = await exchangeHevyCode("code-1", APP, {
      fetchImpl: answering(400, { error: "invalid_grant", error_description: "code-1 for the-secret" }),
    }).catch((e) => e);
    expect(err).toBeInstanceOf(HevyOAuthError);
    expect(err).toMatchObject({ status: 400, code: "invalid_grant", message: "Hevy refused the sign-in (400, invalid_grant)." });
    const odd = await refreshHevyTokens("old-token", APP, { fetchImpl: answering(400, { error: "bad old-token" }) }).catch((e) => e);
    expect(odd.message).toBe("Hevy refused the renewal (400).");
  });
  it("takes an answer without both tokens as a failure", async () => {
    await expect(exchangeHevyCode("c", APP, { fetchImpl: answering(200, { access_token: "a" }) })).rejects.toThrow(/without tokens/);
    await expect(exchangeHevyCode("c", APP, { fetchImpl: answering(200, "<html>") })).rejects.toThrow(/without tokens/);
  });
});

describe("HevyClient with an access token", () => {
  const client = (token: string, status: number, calls: Call[]) =>
    new HevyClient(undefined, undefined, { accessToken: token, fetchImpl: answering(status, { workouts: [] }, calls), callDelayMs: 0, retryBackoffMs: 0 });

  it("sends the token and never the server's own API key", async () => {
    vi.stubEnv("HEVY_API_KEY", "the-owners-key");
    const calls: Call[] = [];
    await client("tok", 200, calls).getWorkouts();
    expect(calls[0].init.headers).toEqual({ Authorization: "Bearer tok", Accept: "application/json" });
  });
  it("refuses an empty token instead of falling back to the server's key", () => {
    vi.stubEnv("HEVY_API_KEY", "the-owners-key");
    expect(() => client("", 200, [])).toThrow(/access token is empty/);
  });
  it("refuses a key and a token together", () => {
    expect(() => new HevyClient("key", undefined, { accessToken: "tok" })).toThrow(/not both/);
  });
  it("says to sign in again when Hevy refuses the token", async () => {
    const err = await client("tok", 401, []).getWorkouts().catch((e) => e);
    expect(err).toBeInstanceOf(HevyAuthError);
    expect(err.message).toMatch(/Sign in with Hevy again/);
  });
  it("still sends a personal key in its own header", async () => {
    const calls: Call[] = [];
    await new HevyClient("key", undefined, { fetchImpl: answering(200, {}, calls), callDelayMs: 0 }).getWorkouts();
    expect(calls[0].init.headers).toEqual({ "api-key": "key", Accept: "application/json" });
  });
});
