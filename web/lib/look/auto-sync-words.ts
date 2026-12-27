/** What the settings page says under "Sync by itself". It tells what happened, not what the switch says. */
import type { AutoSync, AutoSyncState } from "../auto-sync";
import { clockText, dayText } from "./words";

const MINUTE = 60_000;
/** The timer comes every 30 minutes and up to 15 late, so a run is missing after twice that. */
const LATE_MS = 90 * MINUTE;

export interface AutoSyncWords {
  text: string;
  /** Where the old way can be switched off by hand. */
  link: { href: string; label: string } | null;
}

export function autoSyncWords(plan: AutoSync, state: AutoSyncState, repo: string | null, timeZone: string | undefined, now = new Date()): AutoSyncWords {
  const old = state.oldWay;
  const link = old?.state === "runs" && repo ? { href: `https://github.com/${repo}/actions/workflows/sync.yml`, label: "Switch it off on GitHub" } : null;
  if (old?.state === "runs") {
    const why = old.why ? `, because ${old.why}` : "";
    return plan.enabled
      ? { text: `GitHub still does this for you, the way older versions worked. hevy2garmin could not switch that off${why}. Switch it off there, and this website sends your workouts from then on.`, link }
      : { text: `This website does not send by itself, but the old way on GitHub still does. hevy2garmin could not switch it off${why}.`, link };
  }
  const ended = old?.state === "stopped" ? ` hevy2garmin switched the old way on GitHub off on ${dayText(old.at, timeZone, now)}, and nobody needs it any more.` : "";
  if (!plan.enabled) return { text: `Workouts wait until you press Sync now.${ended}`, link };
  if (!state.lastRun) return { text: `It starts within half an hour. It takes each workout from then on, and older ones wait for Sync now.${ended}`, link };
  const last = new Date(state.lastRun);
  const when = `${dayText(state.lastRun, timeZone, now)} at ${clockText(last, timeZone)}`;
  if (now.getTime() - last.getTime() > plan.intervalMinutes * MINUTE + LATE_MS) {
    return { text: `It last looked on ${when}, which is longer ago than it should be. Press Sync now to send what waits.${ended}`, link };
  }
  return { text: `It last looked on ${when}.${ended}`, link };
}
