/**
 * "Sync by itself": the setting, and what the runs have to remember between them.
 *
 * On Vercel a timer calls /api/scheduled-sync every half hour (vercel.json), and lib/scheduled-sync.ts
 * decides whether a sync is due. Before 0.26 a workflow on the person's GitHub fork did this work, and
 * GitHub switches such a workflow off after 60 days without a change in the repository.
 */
import { ifNoTable } from "./missing-table";
import type { Sql } from "./pending-store";

export interface AutoSync {
  enabled: boolean;
  intervalMinutes: number;
}

/** What the automatic runs know about the old workflow on GitHub. */
export interface OldWay {
  /** `stopped`: hevy2garmin switched it off. `runs`: it could not, and the workflow still syncs. */
  state: "stopped" | "runs";
  at: string;
  /** Why it could not be switched off, in words for the settings page. */
  why?: string;
}

export interface AutoSyncState {
  /** The automatic sync looks at workouts that ended after this. Older ones wait for the button. */
  from: string | null;
  /** The last automatic attempt, whether it worked or not. */
  lastRun: string | null;
  oldWay: OldWay | null;
}

/** The two rows in app_cache. */
export const AUTO_SYNC = "auto_sync";
export const AUTO_SYNC_STATE = "auto_sync_state";
export const NO_STATE: AutoSyncState = { from: null, lastRun: null, oldWay: null };

async function readRow(sql: Sql, key: string): Promise<unknown> {
  const rows = (await sql`SELECT value FROM app_cache WHERE key = ${key} LIMIT 1`.catch(ifNoTable([] as Array<{ value: unknown }>))) as Array<{ value: unknown }>;
  return rows[0]?.value;
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const instant = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(new Date(v).getTime()) ? v : null);

export const readAutoSync = async (sql: Sql): Promise<AutoSync> => autoSyncOf(await readRow(sql, AUTO_SYNC));
export const readAutoSyncState = async (sql: Sql): Promise<AutoSyncState> => autoSyncStateOf(await readRow(sql, AUTO_SYNC_STATE));

/** The stored setting, read with its defaults. */
export function autoSyncOf(stored: unknown): AutoSync {
  const value = record(stored);
  return { enabled: Boolean(value.enabled), intervalMinutes: Number(value.interval_minutes) || 120 };
}

/** What the runs stored, with anything unreadable left out. */
export function autoSyncStateOf(stored: unknown): AutoSyncState {
  const value = record(stored);
  const old = value.oldWay as Partial<OldWay> | null | undefined;
  const at = instant(old?.at);
  return {
    from: instant(value.from),
    lastRun: instant(value.lastRun),
    oldWay: at && (old?.state === "stopped" || old?.state === "runs") ? { state: old.state, at, ...(old.why ? { why: String(old.why) } : {}) } : null,
  };
}

export async function saveAutoSyncState(sql: Sql, state: AutoSyncState): Promise<void> {
  await sql`
    INSERT INTO app_cache (key, value, updated_at) VALUES (${AUTO_SYNC_STATE}, ${sql.json({ ...state })}, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
}
