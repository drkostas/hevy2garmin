/** What every page with a picture needs besides its workouts. */
import { readAutoSync, readAutoSyncState } from "../auto-sync";
import { loadDisplayZone } from "../display-time";
import type { Sql } from "../pending-store";
import { serverSyncSchedule } from "../server-schedule";
import { loadWeightUnit } from "../weight-unit-settings";
import type { Voice } from "./columns";

export interface SyncPlan {
  serverSchedule: string | null;
  enabled: boolean;
  intervalMinutes: number;
  /** When the last automatic sync ran, for the time of the next one. */
  lastRun: string | null;
}

export async function loadVoice(sql: Sql): Promise<Voice> {
  const [unit, timeZone] = await Promise.all([loadWeightUnit(sql), loadDisplayZone(sql)]);
  return { unit, timeZone };
}

export async function loadSyncPlan(sql: Sql): Promise<SyncPlan> {
  const [setting, state] = await Promise.all([readAutoSync(sql), readAutoSyncState(sql)]);
  // Only Vercel's timer reads the setting. On a server of your own without a named schedule nothing would come.
  return { serverSchedule: serverSyncSchedule(), ...setting, enabled: setting.enabled && Boolean(process.env.VERCEL), lastRun: state.lastRun };
}
