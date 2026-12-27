/**
 * What the timer does every half hour: decide whether a sync is due, and run it.
 *
 * Three things have to hold when a person who used the old workflow on GitHub gets this version.
 * No workout is sent twice, which the claim in `pending_uploads` guarantees for both ways. The first
 * run does not send a back catalogue, so it begins where the last automatic run ended. And the two
 * ways do not both go on, so the first run switches the workflow off with the token that wrote it.
 */
import { DEFAULT_GRACE_MINUTES } from "hevy2garmin";
import { readAutoSync, readAutoSyncState, saveAutoSyncState, type AutoSyncState, type OldWay } from "./auto-sync";
import { loadGarminConnection, loadHevyConnection } from "./connections";
import { getGithubPat, getGithubRepo, stopSyncWorkflow, syncWorkflowState } from "./github";
import { ifNoTable } from "./missing-table";
import type { Sql } from "./pending-store";
import { syncWaiting, type LoopOptions, type LoopResult } from "./sync-waiting";

const MINUTE = 60_000;
/** The timer may come up to 15 minutes late, so a run that is due in less than that is due now. */
const EARLY_MS = 15 * MINUTE;
/** A gap longer than this in the automatic runs means that they had stopped. */
const STOPPED_MS = 48 * 60 * MINUTE;
/** The host ends a request after 300 seconds. The last workout may start before this many. */
const START_WITHIN_MS = 200_000;

export type ScheduledRun = { did: "off" } | { did: "not-connected" } | { did: "not-due" } | { did: "old-way" } | LoopResult;

/** The last run of any automatic sync, the old one included, from the sync log both ways write. */
async function lastAutomaticRun(sql: Sql): Promise<Date | null> {
  const rows = (await sql`
    SELECT time FROM sync_log WHERE trigger IN ('github-actions', 'cron', 'auto', 'schedule') ORDER BY id DESC LIMIT 1
  `.catch(ifNoTable([] as Array<{ time: string | Date | null }>))) as Array<{ time: string | Date | null }>;
  const time = rows[0]?.time ? new Date(rows[0].time) : null;
  return time && !Number.isNaN(time.getTime()) ? time : null;
}

/**
 * Where the first run begins. The old way held back a workout for its grace period, so one that ended
 * shortly before its last run was never looked at by anybody.
 */
export function firstMoment(lastRun: Date | null, now: Date): Date {
  if (!lastRun || lastRun > now || now.getTime() - lastRun.getTime() > STOPPED_MS) return now;
  return new Date(lastRun.getTime() - DEFAULT_GRACE_MINUTES * MINUTE);
}

export function isDue(state: AutoSyncState, intervalMinutes: number, now: Date): boolean {
  if (!state.lastRun) return true;
  const last = new Date(state.lastRun).getTime();
  return last > now.getTime() || now.getTime() - last >= intervalMinutes * MINUTE - EARLY_MS;
}

/** Switches the old workflow off when it is on. Null when there is none, or when nobody can say. */
async function endOldWay(sql: Sql, state: AutoSyncState, now: Date): Promise<OldWay | null> {
  const repo = getGithubRepo();
  if (!repo) return null;
  const pat = await getGithubPat(sql);
  if ((await syncWorkflowState(repo, pat)) !== "active") return state.oldWay?.state === "stopped" ? state.oldWay : null;
  const stopped = await stopSyncWorkflow(repo, pat);
  return stopped.ok ? { state: "stopped", at: now.toISOString() } : { state: "runs", at: now.toISOString(), why: stopped.why };
}

/**
 * What a switch-off of "Sync by itself" has to do besides the setting. The old workflow ends too, or it
 * would go on sending. The beginning is forgotten, so a later switch-on begins at that moment.
 */
export async function autoSyncSwitchedOff(sql: Sql, now = new Date()): Promise<void> {
  const state = await readAutoSyncState(sql);
  const oldWay = process.env.VERCEL ? await endOldWay(sql, state, now) : state.oldWay;
  await saveAutoSyncState(sql, { from: null, lastRun: null, oldWay });
}

export async function runScheduledSync(sql: Sql, options: LoopOptions & { now?: Date } = {}): Promise<ScheduledRun> {
  const { now = new Date(), ...loop } = options;
  const plan = await readAutoSync(sql);
  const state = await readAutoSyncState(sql);
  if (!plan.enabled) {
    return { did: "off" };
  }
  if (!isDue(state, plan.intervalMinutes, now)) return { did: "not-due" };
  const [hevy, garmin] = await Promise.all([loadHevyConnection(sql), loadGarminConnection(sql)]);
  if (!hevy.connected || !garmin.connected) return { did: "not-connected" };

  const last = await lastAutomaticRun(sql);
  const oldWay = await endOldWay(sql, state, now);
  // The workflow is on and this token may not switch it off. It stays in charge while it really runs.
  if (oldWay?.state === "runs" && last && now.getTime() - last.getTime() <= STOPPED_MS) {
    await saveAutoSyncState(sql, { ...state, oldWay });
    return { did: "old-way" };
  }

  const from = state.from ? new Date(state.from) : firstMoment(last, now);
  // Stored before the run, so a run that the host stops still counts and keeps its beginning.
  await saveAutoSyncState(sql, { from: from.toISOString(), lastRun: now.toISOString(), oldWay });
  return syncWaiting(sql, "schedule", { until: new Date(Date.now() + START_WITHIN_MS), ...loop, endedAfter: from });
}
