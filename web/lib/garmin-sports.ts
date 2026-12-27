/**
 * The runs and the other sports for the legs, from the user's own Garmin account. It only reads the list of the last
 * activities, at most once an hour, and keeps the sport, the start and the length of the ones that tire the legs.
 */
import type { SportSession } from "hevy2garmin/planner";
import type { getDb } from "./db";
import { GARMIN_TOKEN_PLATFORM, getGarminClient } from "./garmin-upload";
import { didSport } from "./sport-sessions";

type Sql = ReturnType<typeof getDb>;
interface Activity { activityType?: { typeKey?: string }; startTimeGMT?: string; duration?: number }

const KEY = "gym_sports", FRESH_MS = 60 * 60_000, RETRY_MS = 10 * 60_000;
const LIST = "/activitylist-service/activities/search/activities?start=0&limit=20";
let failedAt = -Infinity;

export function sessionsFrom(activities: Activity[]): SportSession[] {
  return activities.flatMap((a) => {
    const sport = a.activityType?.typeKey ?? "", start = Date.parse(`${(a.startTimeGMT ?? "").replace(" ", "T")}Z`);
    if (!didSport(sport) || Number.isNaN(start) || !((a.duration ?? 0) > 0)) return [];
    return [{ sport, start: new Date(start).toISOString(), end: new Date(start + a.duration! * 1000).toISOString() }];
  });
}

/** Without a Garmin account there are none. Null means that Garmin did not answer. */
export async function garminSessions(sql: Sql, client = getGarminClient, now = Date.now()): Promise<SportSession[] | null> {
  try {
    const kept = (await sql`SELECT value FROM app_cache WHERE key = ${KEY} LIMIT 1`)[0]?.value as { at: number; sessions: SportSession[] } | undefined;
    if (kept && now - kept.at < FRESH_MS) return kept.sessions;
    if (!(await sql`SELECT 1 FROM platform_credentials WHERE platform = ${GARMIN_TOKEN_PLATFORM} LIMIT 1`).length) return [];
    if (now - failedAt < RETRY_MS) return null;
    const list = await (await client()).connectapi<Activity[]>(LIST);
    if (!Array.isArray(list)) throw new Error("Garmin gave no list.");
    const sessions = sessionsFrom(list), value = { at: now, sessions };
    await sql`INSERT INTO app_cache (key, value, updated_at) VALUES (${KEY}, ${sql.json(value as never)}, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
    return sessions;
  } catch {
    failedAt = now;
    console.error("The runs could not be read from Garmin.");
    return null;
  }
}
