/**
 * The page where a visitor of the demo site tries hevy2garmin with their own accounts (#907).
 *
 * It keeps nothing about the visitor. Both sign-ins live in cookies of the visitor's browser, sealed
 * with a key that only the server has, so a script on the page cannot read them and the visitor cannot
 * change them. They last an hour at most. The refresh tokens that Hevy and Garmin also give are dropped
 * at once, so nothing here can use an account after that hour, and no token is ever written to a log.
 *
 * The gym plan (/try/plan) needs more than a cookie can hold. Its workouts and its plan go to the page with the
 * same seal, and come back with the next press. Nothing of them is stored here either.
 *
 * It is on only in demo mode, with the app's credentials from Hevy's developer portal and with the name
 * and address that the privacy notice (/privacy) gives.
 * A deployment that belongs to one person never has these routes.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { HevyOAuthApp } from "hevy2garmin";
import type { HevyWorkout } from "hevy2garmin/planner";
import { BASE_PATH } from "./base-path";
import { demoMode } from "./demo";
import type { Plan } from "./hevy-next";

export const HOUR_MS = 60 * 60 * 1000;

/** What is sealed. The first three are cookies, and the page itself holds the other two. */
interface Kept {
  /** The random value that must come back from Hevy unchanged. */
  try_state: { state: string };
  try_hevy: { token: string; userId: string; username: string | null };
  try_garmin: { token: string };
  try_log: { userId: string; log: HevyWorkout[] };
  try_plan: { userId: string; plan: Plan };
}
type SealedName = keyof Kept;
type CookieName = "try_state" | "try_hevy" | "try_garmin";
export const TRY_COOKIES: CookieName[] = ["try_state", "try_hevy", "try_garmin"];
const COOKIE_PATH = `${BASE_PATH}/api/try`;
/** Browsers drop a cookie over 4096 bytes without a word, so a longer one is refused here. */
const COOKIE_LIMIT = 3900;

/** Who answers for the privacy notice, and an email or https address where a visitor reaches them. */
export function noticeBy(): { name: string; contact: string } | null {
  const name = process.env.PRIVACY_NOTICE_NAME?.trim();
  const contact = process.env.PRIVACY_NOTICE_CONTACT?.trim() ?? "";
  return name && /^(https:\/\/\S+|[^\s@]+@[^\s@]+)$/.test(contact) ? { name, contact } : null;
}

/** The app's credentials at Hevy, or null when the page is off. It stays off until the notice can say who answers for it. */
export function tryApp(): HevyOAuthApp | null {
  const clientId = process.env.HEVY_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.HEVY_OAUTH_CLIENT_SECRET?.trim();
  return demoMode() && clientId && clientSecret && noticeBy() ? { clientId, clientSecret } : null;
}

/**
 * Whether the page is offered to everybody, in the menu and to search engines. Hevy's developer terms
 * (clause 4) ask for Hevy's approval before that. Until then only somebody who has the address finds the
 * page, such as the person who tests it and the person at Hevy who reviews it.
 */
export function tryOffered(): boolean {
  return tryApp() !== null && process.env.HEVY_OAUTH_APPROVED?.trim() === "true";
}

const keyOf = (app: HevyOAuthApp) => createHash("sha256").update(`try-page:${app.clientSecret}`).digest();

/** Encrypts a value. Its name is part of the seal, so no cookie passes for another. */
export function seal<N extends SealedName>(app: HevyOAuthApp, name: N, value: Kept[N], until: number): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyOf(app), iv).setAAD(Buffer.from(name));
  const body = Buffer.concat([cipher.update(JSON.stringify({ value, until }), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** The sealed value, or null when it is missing, changed, sealed under another name or over. */
export function unseal<N extends SealedName>(app: HevyOAuthApp, name: N, sealed: string | undefined, now = Date.now()): Kept[N] | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, "base64url");
    const open = createDecipheriv("aes-256-gcm", keyOf(app), raw.subarray(0, 12), { authTagLength: 16 })
      .setAAD(Buffer.from(name))
      .setAuthTag(raw.subarray(12, 28));
    const { value, until } = JSON.parse(Buffer.concat([open.update(raw.subarray(28)), open.final()]).toString("utf8"));
    return typeof until === "number" && until > now ? value : null;
  } catch {
    return null;
  }
}

export const kept = <N extends CookieName>(req: NextRequest, app: HevyOAuthApp, name: N) =>
  unseal(app, name, req.cookies.get(name)?.value);

export function keep<N extends CookieName>(res: NextResponse, app: HevyOAuthApp, name: N, value: Kept[N], until: number): void {
  const sealed = seal(app, name, value, until);
  if (sealed.length > COOKIE_LIMIT) throw new Error(`The ${name} cookie would be too long for a browser.`);
  // Lax and not strict, because the visitor comes back from hevy.com by a link.
  const maxAge = Math.max(1, Math.floor((until - Date.now()) / 1000));
  res.cookies.set(name, sealed, { httpOnly: true, secure: true, sameSite: "lax", path: COOKIE_PATH, maxAge });
}

export function forget(res: NextResponse, ...names: CookieName[]): void {
  for (const name of names) res.cookies.set(name, "", { httpOnly: true, secure: true, sameSite: "lax", path: COOKIE_PATH, maxAge: 0 });
}

/** An answer about one visitor, which no cache may keep. */
export function answer(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
export const refuse = (status: number, error: string, code?: string) => answer({ error, ...(code ? { code } : {}) }, status);

/** Back to the page, with a word about what happened. */
export function backToPage(req: NextRequest, said?: "refused" | "failed"): NextResponse {
  const res = NextResponse.redirect(new URL(`${BASE_PATH}/try${said ? `?hevy=${said}` : ""}`, req.nextUrl.origin), 303);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}

export const hevyRedirectUri = (req: NextRequest) => `${req.nextUrl.origin}${BASE_PATH}/api/try/hevy/back`;

type Handler = (req: NextRequest, app: HevyOAuthApp) => Promise<NextResponse>;

/** Answers 404 while the page is off, and refuses a change that another website asks for. */
export function tryRoute(handler: Handler): (req: NextRequest) => Promise<NextResponse> {
  return async (req) => {
    const app = tryApp();
    if (!app) return refuse(404, "Not found.");
    if (req.method !== "GET" && req.headers.get("origin") !== req.nextUrl.origin) return refuse(403, "This request came from another website.");
    return handler(req, app);
  };
}

/** The JSON body as an object of short strings. Anything else reads as missing. */
export async function strings<K extends string>(req: NextRequest, ...names: K[]): Promise<Record<K, string>> {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  return Object.fromEntries(
    names.map((n) => [n, typeof body?.[n] === "string" && (body[n] as string).length <= 500 ? (body[n] as string) : ""]),
  ) as Record<K, string>;
}

/**
 * Counts tries for each visitor in this process's memory. A second instance counts for itself, so this
 * slows a guess down and is no wall. Garmin's own limit for an account stands behind it.
 */
const tries = new Map<string, number[]>();
export function tooMany(userId: string, limit = 5, windowMs = HOUR_MS / 4, now = Date.now()): boolean {
  for (const [id, times] of tries) if (times.every((t) => now - t >= windowMs)) tries.delete(id);
  const recent = (tries.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) return true;
  tries.set(userId, [...recent, now]);
  return false;
}
