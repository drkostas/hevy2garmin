/**
 * Hevy READ wrappers — the SAFE half of the sync engine.
 *
 * This module ONLY reads from the Hevy API (workout count + full workout list), and
 * keeps the sets of what it read in the app's own database (./workout-sets).
 * It never writes to Hevy, never touches Garmin, and never uploads a FIT. The
 * upload half of the pipeline (generateFit / uploadFit / rename / delete) lives
 * elsewhere and is deliberately excluded here — a bad Garmin upload creates a
 * duplicate Garmin/Strava activity, a hard user constraint, so the read side is
 * kept isolated and testable.
 *
 * The Hevy API key is resolved (in order):
 *   1. the `key` argument, if given;
 *   2. process.env.HEVY_API_KEY;
 *   3. the `platform_credentials` row where platform='hevy' (credentials.api_key),
 *      matching how the Python config.py resolves it.
 */
import { HevyClient, HevyAuthError } from "hevy2garmin";
import { getDb } from "./db";
import { rememberList } from "./workout-sets";

/** Read the stored Hevy API key from platform_credentials (platform='hevy'). */
async function keyFromDb(): Promise<string | null> {
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return null;
  }
  const rows = await sql`
    SELECT credentials
    FROM platform_credentials
    WHERE platform = 'hevy'
    LIMIT 1
  `.catch(() => [] as Array<{ credentials: unknown }>);
  const creds = rows[0]?.credentials;
  const parsed =
    typeof creds === "string" ? (JSON.parse(creds) as Record<string, unknown>) : (creds as Record<string, unknown> | undefined);
  const apiKey = parsed?.api_key;
  return typeof apiKey === "string" && apiKey.trim() ? apiKey.trim() : null;
}

/** Resolve the Hevy API key (arg → env → DB), or null. Exposed for raw calls. */
export async function resolveHevyKey(key?: string | null): Promise<string | null> {
  const explicit = key?.trim();
  const fromEnv = process.env.HEVY_API_KEY?.trim();
  return explicit || fromEnv || (await keyFromDb());
}

/**
 * Build a HevyClient. Resolves the API key from the argument, then the
 * HEVY_API_KEY env var, then the platform_credentials table. Throws when no key
 * can be found so callers can surface a clear "connect Hevy first" error.
 */
export async function getHevyClient(key?: string | null): Promise<HevyClient> {
  const explicit = key?.trim();
  const fromEnv = process.env.HEVY_API_KEY?.trim();
  const apiKey = explicit || fromEnv || (await keyFromDb());
  if (!apiKey) {
    throw new Error("No Hevy API key available (arg, HEVY_API_KEY, or platform_credentials).");
  }
  return new HevyClient(apiKey);
}

/** READ-only: total number of workouts Hevy reports for this account. */
export async function fetchWorkoutCount(key?: string | null): Promise<number> {
  const client = await getHevyClient(key);
  return client.getWorkoutCount();
}

export interface FetchWorkoutsOptions {
  /**
   * Stop paging once a whole page is older than this instant (the sync start
   * date). Omit or null to walk every page.
   */
  stopBefore?: Date | null;
}

/**
 * READ-only: fetch the paginated workout history from Hevy.
 *
 * Without `stopBefore` this is a thin passthrough to HevyClient.getAllWorkouts,
 * which walks every page. Hevy serves 10 workouts a page and the client pauses
 * a second after each call, so a history of a few hundred workouts takes about
 * a minute, on every dashboard view that lists candidates.
 *
 * With `stopBefore` (the user's sync start date) it stops at the first page
 * whose workouts all started before that date: nothing further back can be a
 * candidate, so a start date set last week costs one or two calls instead of
 * the whole history. Callers still filter the result with withinSyncWindow, so
 * the boundary page's older workouts are dropped there as before.
 */
export async function fetchAllWorkouts(
  key?: string | null,
  options: FetchWorkoutsOptions = {},
): Promise<HevyWorkout[]> {
  const client = await getHevyClient(key);
  const stopBefore = options.stopBefore ?? null;
  const readSince = new Date();
  const workouts = await withKeyStatus(async () =>
    stopBefore ? fetchUntil(client, stopBefore) : ((await client.getAllWorkouts()) as HevyWorkout[]),
  );
  await keepSets(workouts, { readSince, wholeHistory: !stopBefore });
  return workouts;
}

/** Keep the sets of what was just read (#918). Best-effort: without a database there is nowhere to keep them. */
async function keepSets(workouts: HevyWorkout[], read: { readSince: Date; wholeHistory: boolean }): Promise<void> {
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return;
  }
  await rememberList(sql, workouts, read);
}

/** Pages Hevy newest-first and stops at the first page entirely before `stopBefore`. */
async function fetchUntil(client: HevyClient, stopBefore: Date): Promise<HevyWorkout[]> {
  const all: HevyWorkout[] = [];
  for (let page = 1; ; page++) {
    const d = await client.getWorkouts(page, 10);
    const batch = (d.workouts ?? []) as HevyWorkout[];
    all.push(...batch);
    if (!batch.length || (d.page_count != null && page >= d.page_count)) break;
    if (pageIsBefore(batch, stopBefore)) break;
  }
  return all;
}

/**
 * True when every workout on the page started before `stopBefore` AND the page
 * is newest-first, which is the order Hevy serves.
 *
 * Both conditions guard against hiding a candidate. A page in any other order
 * says nothing about the pages after it, so paging continues and the result is
 * the full history, exactly as without a start date. A workout with no readable
 * start time also keeps paging going, matching withinSyncWindow, which keeps
 * such workouts rather than silently dropping them.
 */
export function pageIsBefore(batch: readonly HevyWorkout[], stopBefore: Date): boolean {
  const times: number[] = [];
  for (const w of batch) {
    const raw = (w as { start_time?: unknown }).start_time;
    const t = typeof raw === "string" ? new Date(raw).getTime() : NaN;
    if (Number.isNaN(t)) return false;
    times.push(t);
  }
  for (let i = 1; i < times.length; i++) if (times[i] > times[i - 1]) return false;
  return times.every((t) => t < stopBefore.getTime());
}

/**
 * Record whether Hevy accepted the key, so a revoked one stops being invisible.
 *
 * When a key expires or is revoked, the scheduled sync keeps firing and every
 * run fails the same way, with nothing on the dashboard saying the key is the
 * reason. The user sees syncing stop and has no way to learn why (#605).
 *
 * Marking the credential disconnected puts that on the dashboard, in the place
 * that already shows whether Hevy is connected, with no new concept for the
 * user to learn.
 *
 * It does NOT turn auto-sync off, which is what the issue originally proposed,
 * borrowed from a Python code path that has not run since #514. Disabling is a
 * decision taken on the user's behalf from a single signal, and it does not
 * undo itself: a key fixed later would leave the schedule off until the user
 * noticed, which is the same silent failure in the other direction. This status
 * clears itself on the next successful call.
 */
export async function withKeyStatus<T>(run: () => Promise<T>): Promise<T> {
  try {
    const out = await run();
    await setHevyKeyStatus("active");
    return out;
  } catch (err) {
    if (err instanceof HevyAuthError) await setHevyKeyStatus("disconnected");
    throw err;
  }
}

/** Best-effort: a status write must never fail the sync it is reporting on. */
async function setHevyKeyStatus(status: "active" | "disconnected"): Promise<void> {
  try {
    const sql = getDb();
    // RETURNING, not the driver's row count: getDb() hands back a plain array,
    // so a `count` property never survives to here.
    const updated = await sql`
      UPDATE platform_credentials SET status = ${status} WHERE platform = 'hevy'
      RETURNING platform
    `;
    // A key from HEVY_API_KEY has no row to mark, so a rejected one would stay
    // invisible. Write a row that holds only the status, never the key.
    if (updated.length === 0 && process.env.HEVY_API_KEY?.trim()) {
      await sql`
        INSERT INTO platform_credentials (platform, auth_type, credentials, status)
        VALUES ('hevy', 'api_key', '{}'::jsonb, ${status})
        ON CONFLICT (platform) DO NOTHING
      `;
    }
  } catch {
    // No database, or no row yet. Either way the sync's own outcome stands.
  }
}

/**
 * The subset of a raw Hevy workout the SAFE sync side reads. Hevy returns many
 * more fields; only `id` is required for dedup, the rest are best-effort display.
 */
export interface HevyWorkout {
  id: string;
  title?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  updated_at?: string | null;
  // Hevy payloads carry additional fields we don't type here.
  [key: string]: unknown;
}
