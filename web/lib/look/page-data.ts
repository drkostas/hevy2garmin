/** What every page with a picture needs besides its workouts. */
import { loadDisplayZone } from "../display-time";
import { ifNoTable } from "../missing-table";
import type { Sql } from "../pending-store";
import { serverSyncSchedule } from "../server-schedule";
import { loadWeightUnit } from "../weight-unit-settings";
import type { Voice } from "./columns";

export interface SyncPlan {
  serverSchedule: string | null;
  enabled: boolean;
  intervalMinutes: number;
  /** When the last sync ran, for the time of the next one. */
  lastRun: string | null;
}

export async function loadVoice(sql: Sql): Promise<Voice> {
  const [unit, timeZone] = await Promise.all([loadWeightUnit(sql), loadDisplayZone(sql)]);
  return { unit, timeZone };
}

export async function loadSyncPlan(sql: Sql): Promise<SyncPlan> {
  const [config, log] = (await Promise.all([
    sql`SELECT value FROM app_cache WHERE key = 'auto_sync' LIMIT 1`.catch(ifNoTable([] as Array<{ value: unknown }>)),
    sql`SELECT time FROM sync_log ORDER BY id DESC LIMIT 1`.catch(ifNoTable([] as Array<{ time: string | Date | null }>)),
  ])) as [Array<{ value: unknown }>, Array<{ time: string | Date | null }>];
  const value = (config[0]?.value ?? {}) as { enabled?: unknown; interval_minutes?: unknown };
  const time = log[0]?.time ? new Date(log[0].time) : null;
  return {
    serverSchedule: serverSyncSchedule(),
    enabled: Boolean(value.enabled),
    intervalMinutes: Number(value.interval_minutes) || 120,
    lastRun: time && !Number.isNaN(time.getTime()) ? time.toISOString() : null,
  };
}
