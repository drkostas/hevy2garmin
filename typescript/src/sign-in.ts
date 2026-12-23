/**
 * What a Garmin sign-in route needs around garmin-auth's sign-in client.
 *
 * Garmin answers repeated sign-ins with HTTP 429 and lengthens its block each
 * time it is asked again. So after a rate limit the app refuses further
 * attempts for a while, 2 hours at first and doubling with each new rate
 * limit up to 24 hours, and a sign-in that works clears it. The state is one
 * `app_cache` row (`garmin_ratelimit`, holding until, hits and seconds), the
 * row the web app has always written.
 *
 * `signInWithCooldown` wraps one sign-in step with that cooldown, and
 * `signInReply` turns any sign-in result into the HTTP status and body a route
 * answers with, so every app words each outcome the same way.
 */
import type { TaggedSql } from "./sync/lock";

/**
 * The fields of garmin-auth's `WorkerLoginResult` that these helpers read.
 *
 * `status` is a plain string on purpose. The sign-in service answers
 * `success`, `needs_mfa`, `needs_captcha`, `invalid_credentials`,
 * `rate_limited`, `mfa_failed` (Garmin rejected a two-factor code) or `error`,
 * and `mfa_failed` is missing from garmin-auth's own type, so a narrower type
 * here would refuse a value the service really sends.
 */
export interface SignInResult {
  status: string;
  session_id?: string;
  mfa_method?: string;
  retry_after_seconds?: number;
  message?: string;
}

/** The body of a sign-in route's answer. */
export interface SignInReplyBody {
  status: string;
  error?: string;
  session_id?: string;
  mfa_method?: string;
  retry_after_seconds?: number | null;
}

/** The HTTP status and body a sign-in route answers with. */
export interface SignInReply {
  httpStatus: number;
  body: SignInReplyBody;
}

/** The `app_cache` key the cooldown is kept under, as the web app has always named it. */
export const SIGN_IN_COOLDOWN_KEY = "garmin_ratelimit";
/** The first cooldown after a rate limit, in seconds. */
export const SIGN_IN_COOLDOWN_BASE_SECONDS = 2 * 60 * 60;
/** The longest cooldown, in seconds. */
export const SIGN_IN_COOLDOWN_MAX_SECONDS = 24 * 60 * 60;

interface CooldownState {
  until?: string | null;
  hits?: number;
  seconds?: number;
}

async function readCooldown(sql: TaggedSql): Promise<CooldownState> {
  const rows = await sql`SELECT value FROM app_cache WHERE key = ${SIGN_IN_COOLDOWN_KEY} LIMIT 1`;
  const raw = rows[0]?.value;
  // A driver that does not parse jsonb hands it back as text.
  const value = typeof raw === "string" ? JSON.parse(raw) : raw;
  return value && typeof value === "object" ? (value as CooldownState) : {};
}

/**
 * Seconds before another sign-in should be tried, or 0.
 *
 * A cooldown that cannot be read counts as none, and so does one that runs past
 * the cap. A broken row or a database hiccup must not block a sign-in that may
 * be the only way back in, and only a sign-in that works clears the row.
 */
export async function signInCooldownRemaining(sql: TaggedSql, now: number = Date.now()): Promise<number> {
  let state: CooldownState;
  try {
    state = await readCooldown(sql);
  } catch {
    return 0;
  }
  const until = state.until ? Date.parse(state.until) : Number.NaN;
  if (Number.isNaN(until)) return 0;
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  // Nothing here writes a cooldown longer than the cap, so a row past it came from
  // a wrong clock or a hand edit and counts as none. The minute allows for clocks
  // that differ a little between servers.
  return remaining > SIGN_IN_COOLDOWN_MAX_SECONDS + 60 ? 0 : Math.min(remaining, SIGN_IN_COOLDOWN_MAX_SECONDS);
}

/**
 * Record that Garmin rate-limited a sign-in, and return the new cooldown in
 * seconds. Each record doubles the last one, up to the cap. A row that cannot
 * be read starts the doubling again rather than keeping no cooldown. Throws
 * when the row cannot be written.
 */
export async function recordSignInRateLimit(sql: TaggedSql, now: number = Date.now()): Promise<number> {
  let state: CooldownState;
  try {
    state = await readCooldown(sql);
  } catch {
    state = {};
  }
  const hits = Math.max(0, Math.floor(Number(state.hits) || 0)) + 1;
  const seconds = Math.min(SIGN_IN_COOLDOWN_BASE_SECONDS * 2 ** (hits - 1), SIGN_IN_COOLDOWN_MAX_SECONDS);
  const value = JSON.stringify({ until: new Date(now + seconds * 1000).toISOString(), hits, seconds });
  await sql`
    INSERT INTO app_cache (key, value, updated_at)
    VALUES (${SIGN_IN_COOLDOWN_KEY}, ${value}::text::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  return seconds;
}

/**
 * Clear the cooldown after a sign-in works, which also resets the doubling.
 *
 * Best effort. A clear that does not land only makes the next cooldown
 * longer, and throwing here would fail a sign-in that worked.
 */
export async function clearSignInCooldown(sql: TaggedSql): Promise<void> {
  const value = JSON.stringify({ until: null, hits: 0, seconds: 0 });
  try {
    await sql`
      INSERT INTO app_cache (key, value, updated_at)
      VALUES (${SIGN_IN_COOLDOWN_KEY}, ${value}::text::jsonb, NOW())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  } catch (err) {
    console.warn(
      `[sign-in] the sign-in cooldown could not be cleared (${err instanceof Error ? err.message : String(err)}); the next rate limit starts longer`,
    );
  }
}

/** "about 1h 45m" rather than a number of seconds. */
export function formatCooldown(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours > 0) return mins > 0 ? `about ${hours}h ${mins}m` : `about ${hours}h`;
  return `about ${mins}m`;
}

/**
 * Run one sign-in step (password, two-factor code) under the cooldown.
 *
 * While a cooldown runs, `attempt` is not called and the answer is
 * `rate_limited` with the seconds left, because every attempt in that window
 * makes Garmin's own block longer. When Garmin rate-limits the attempt, the
 * cooldown is recorded here, in the same call, and the longer of Garmin's
 * wait and ours is returned. A sign-in that works clears the cooldown.
 *
 * The cooldown starts when the attempt returns, not when it began. A sign-in
 * service that keeps its own cooldown from the moment Garmin answered then
 * never outlasts this one, so its echo of that cooldown is not counted as a
 * new rate limit.
 */
export async function signInWithCooldown<T extends SignInResult>(
  sql: TaggedSql,
  attempt: () => Promise<T>,
  clock: () => number = Date.now,
): Promise<T | { status: "rate_limited"; retry_after_seconds: number }> {
  const remaining = await signInCooldownRemaining(sql, clock());
  if (remaining > 0) return { status: "rate_limited", retry_after_seconds: remaining };

  const result = await attempt();
  if (result.status === "rate_limited") {
    let recorded = 0;
    try {
      recorded = await recordSignInRateLimit(sql, clock());
    } catch (err) {
      console.warn(
        `[sign-in] the rate limit could not be recorded (${err instanceof Error ? err.message : String(err)}); no cooldown is kept`,
      );
    }
    const theirs = Number(result.retry_after_seconds);
    const wait = Math.max(Number.isFinite(theirs) ? theirs : 0, recorded);
    return wait > 0 ? { ...result, retry_after_seconds: wait } : result;
  }
  if (result.status === "success") await clearSignInCooldown(sql);
  return result;
}

/**
 * The HTTP status and body for a sign-in result.
 *
 * A `success` answers `connected`, so call this after the tokens are stored.
 * The wording is for the person signing in and never repeats what they typed.
 */
export function signInReply(result: SignInResult): SignInReply {
  switch (result.status) {
    case "success":
      return { httpStatus: 200, body: { status: "connected" } };
    case "needs_mfa":
      return {
        httpStatus: 200,
        body: { status: "needs_mfa", session_id: result.session_id ?? "", mfa_method: result.mfa_method ?? "" },
      };
    case "needs_captcha":
      return {
        httpStatus: 409,
        body: {
          status: "needs_captcha",
          error: "Garmin asked for a captcha, which this sign-in cannot answer. Sign in on Garmin's own page instead.",
        },
      };
    case "invalid_credentials":
      return { httpStatus: 401, body: { status: "invalid_credentials", error: "Incorrect Garmin email or password." } };
    case "mfa_failed":
      return {
        httpStatus: 401,
        body: { status: "mfa_failed", error: "Garmin did not accept that code. Check it and try again, or ask for a new one." },
      };
    case "rate_limited": {
      const given = Number(result.retry_after_seconds);
      const seconds = Number.isFinite(given) && given > 0 ? given : null;
      return {
        httpStatus: 429,
        body: {
          status: "rate_limited",
          retry_after_seconds: seconds,
          error: seconds
            ? `Garmin is limiting sign-ins for this account. Try again in ${formatCooldown(seconds)}. Signing in again before then makes the wait longer.`
            : "Garmin is limiting sign-ins for this account. Try again later.",
        },
      };
    }
    default:
      return { httpStatus: 502, body: { status: "error", error: result.message || "Garmin sign-in failed." } };
  }
}
