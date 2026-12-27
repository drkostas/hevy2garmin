/**
 * What this website asks GitHub for: the token a person saved, the fork it runs from, and the state of
 * the sync workflow that versions before 0.26 wrote into that fork (#458).
 *
 * The token lives in `platform_credentials` (platform 'github', credentials.pat) — the
 * row the Python dashboard writes from its Settings page — with GITHUB_PAT as the env
 * fallback. Never log or return the token.
 */
import type { getDb } from "./db";

type Sql = ReturnType<typeof getDb>;

/** The token: DB row first (set in-app), then the GITHUB_PAT environment variable. */
export async function getGithubPat(sql: Sql | null): Promise<string | null> {
  if (sql) {
    try {
      const rows = (await sql`SELECT credentials FROM platform_credentials WHERE platform = 'github' LIMIT 1`) as { credentials: unknown }[];
      const c = rows[0]?.credentials;
      const creds = typeof c === "string" ? (JSON.parse(c) as Record<string, unknown>) : (c as Record<string, unknown> | undefined);
      const pat = creds?.pat;
      if (typeof pat === "string" && pat.trim()) return pat.trim();
    } catch { /* fall through to env */ }
  }
  const env = process.env.GITHUB_PAT?.trim();
  return env || null;
}

/** Store the token the way the Python dashboard does (same row, same keys). */
export async function saveGithubPat(sql: Sql, pat: string): Promise<void> {
  await sql`
    INSERT INTO platform_credentials (platform, auth_type, credentials, status)
    VALUES ('github', 'pat', ${sql.json({ pat })}, 'active')
    ON CONFLICT (platform) DO UPDATE SET credentials = EXCLUDED.credentials, status = 'active'`;
}

/** "owner/repo": GITHUB_REPO, else Vercel's git metadata (a fork deployed from GitHub). */
export function getGithubRepo(): string | null {
  const explicit = process.env.GITHUB_REPO?.trim();
  if (explicit) return explicit;
  const owner = process.env.VERCEL_GIT_REPO_OWNER?.trim();
  const slug = process.env.VERCEL_GIT_REPO_SLUG?.trim();
  return owner && slug ? `${owner}/${slug}` : null;
}

/** The workflow that versions before 0.26 wrote into the fork. */
const SYNC_WORKFLOW = "actions/workflows/sync.yml";

function call(path: string, pat: string | null, init: RequestInit = {}): Promise<Response> {
  return fetch(`https://api.github.com/repos/${path}`, {
    ...init,
    headers: { Accept: "application/vnd.github+json", ...(pat ? { Authorization: `Bearer ${pat}` } : {}) },
    signal: AbortSignal.timeout(10_000),
  });
}

/**
 * Whether that workflow still runs. `off` covers every way it can be off, the switch-off by GitHub after
 * 60 days without a change included. A token that is no longer valid is left out and the question asked
 * again, because the fork is public.
 */
export async function syncWorkflowState(repo: string, pat: string | null): Promise<"active" | "off" | "absent" | "unknown"> {
  try {
    let res = await call(`${repo}/${SYNC_WORKFLOW}`, pat);
    if (res.status === 401 && pat) res = await call(`${repo}/${SYNC_WORKFLOW}`, null);
    if (res.status === 404) return "absent";
    if (!res.ok) return "unknown";
    const { state } = (await res.json()) as { state?: unknown };
    return state === "active" ? "active" : "off";
  } catch {
    return "unknown";
  }
}

/** Presses the same switch as "Disable workflow" on GitHub. The file stays, and the switch can be put back there. */
export async function stopSyncWorkflow(repo: string, pat: string | null): Promise<{ ok: true } | { ok: false; why: string }> {
  if (!pat) return { ok: false, why: "no GitHub token is saved here" };
  try {
    const res = await call(`${repo}/${SYNC_WORKFLOW}/disable`, pat, { method: "PUT" });
    if (res.ok) return { ok: true };
    if (res.status === 401) return { ok: false, why: "GitHub does not accept the saved token any more" };
    if (res.status === 403 || res.status === 404) return { ok: false, why: "the saved GitHub token may not change workflows" };
    return { ok: false, why: `GitHub answered with ${res.status}` };
  } catch {
    return { ok: false, why: "GitHub did not answer" };
  }
}
