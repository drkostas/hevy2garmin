/**
 * The setting of the automatic sync, and what a change of it has to do outside this database.
 *
 * On Vercel the automatic sync is a workflow that GitHub runs on the person's fork (#458). Saving the
 * setting alone changes nothing there, so the workflow is written or deleted first, and the setting is
 * stored only when that worked. Everywhere else the server's own schedule reads the setting.
 */
import { resolveDatabaseUrl } from "./database-url";
import { disableGithubActions, getGithubPat, getGithubRepo, setupGithubActions } from "./github";
import type { Sql } from "./pending-store";

export interface AutoSync {
  enabled: boolean;
  intervalMinutes: number;
}

export async function readAutoSync(sql: Sql): Promise<AutoSync> {
  const rows = (await sql`SELECT value FROM app_cache WHERE key = 'auto_sync' LIMIT 1`) as Array<{ value: unknown }>;
  const value = (rows[0]?.value && typeof rows[0].value === "object" ? rows[0].value : {}) as Record<string, unknown>;
  return { enabled: Boolean(value.enabled), intervalMinutes: Number(value.interval_minutes) || 120 };
}

export type Applied = { ok: true; message: string | null } | { ok: false; status: 400 | 502; error: string };

/** Applies `next` on the fork. `ok: true` also when there is nothing to do, which is every host but Vercel. */
export async function applyAutoSync(sql: Sql, next: AutoSync): Promise<Applied> {
  if (!process.env.VERCEL) return { ok: true, message: null };
  const pat = await getGithubPat(sql);
  const repo = getGithubRepo();
  if (!next.enabled) {
    if (pat && repo) await disableGithubActions({ pat, repo });
    return { ok: true, message: null };
  }
  if (!pat) return { ok: false, status: 400, error: "This website needs a GitHub token to sync by itself. Fill it in, then save again." };
  const databaseUrl = resolveDatabaseUrl();
  if (!repo || !databaseUrl) return { ok: true, message: null };
  const done = await setupGithubActions({ pat, repo, databaseUrl, intervalMinutes: next.intervalMinutes });
  return done.ok ? { ok: true, message: done.message } : { ok: false, status: 502, error: done.message };
}
