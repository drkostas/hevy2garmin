/**
 * When the user last ran or did another sport for the legs, so that the planner can keep heavy leg work away from it.
 *
 * The sessions come from a view with the columns activity_id, sport (Garmin's name), started_at and seconds, in the
 * database of H2G_SPORTS_DATABASE_URL. Without that address the planner knows no sessions and moves nothing.
 */
import postgres from "postgres";
import type { SportSession } from "hevy2garmin/planner";

/** The sports that tire the legs, by Garmin's names, with the words of the page. */
const SPORTS: [RegExp, string][] = [[/running/, "ran"], [/kite/, "went kitesurfing"], [/snowboard/, "went snowboarding"], [/skiing/, "skied"], [/cycling|biking/, "cycled"]];
/** "ran" for "trail_running", and nothing for a sport that is not for the legs. */
export const didSport = (sport: string): string | undefined => SPORTS.find(([name]) => name.test(sport))?.[1];

/** "27 Dec at 18:40", the same on every server, because a routine in Hevy is written again when one letter changes. */
export function untilText(when: string, timeZone: string | undefined): string {
  const at = new Date(when), part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone }).format(at);
  return `${part({ day: "numeric", month: "short" })} at ${part({ hour: "2-digit", minute: "2-digit" })}`;
}

let client: ReturnType<typeof postgres> | null = null;

/** The newest sessions for the legs, or null when they could not be read. */
export async function recentSessions(url = process.env.H2G_SPORTS_DATABASE_URL): Promise<SportSession[] | null> {
  if (!url) return [];
  try {
    client ??= postgres(url, { prepare: false, max: 1, idle_timeout: 20, connect_timeout: 5, onnotice: () => {} });
    const rows = await client`SELECT sport, started_at, seconds FROM gym_planner.sport_sessions ORDER BY activity_id DESC LIMIT 20`;
    return rows.flatMap((r) => {
      const start = new Date(r.started_at), seconds = Number(r.seconds);
      if (!didSport(String(r.sport)) || Number.isNaN(start.getTime()) || !(seconds > 0)) return [];
      return [{ sport: String(r.sport), start: start.toISOString(), end: new Date(start.getTime() + seconds * 1000).toISOString() }];
    });
  } catch (err) {
    console.error(`The sessions of other sports could not be read: ${(err as { code?: string }).code ?? "no answer"}`);
    return null;
  }
}
