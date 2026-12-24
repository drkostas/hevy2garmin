/**
 * The web app creates its own schema on first database use (#475).
 *
 * `src/hevy2garmin/db_postgres.py` bootstraps nine tables in `_ensure_tables`;
 * until now `web/` created none, so a web-only fork against a brand-new Neon
 * database rendered every page (reads degrade to empty) and 500'd on every
 * write ("relation app_cache does not exist"). Same statements, same order,
 * every one `IF NOT EXISTS`, so running them against a populated database is
 * a no-op.
 *
 * Runs once per process: `getDb()` makes every query wait on the memoised
 * promise, so the first write cannot race the CREATEs. It never rejects; on
 * failure it logs and lets the real query report the real error, the same
 * contract as normalizeGarminTokenRow.
 */
export const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS synced_workouts (
     hevy_id TEXT PRIMARY KEY,
     garmin_activity_id TEXT,
     title TEXT,
     synced_at TIMESTAMPTZ DEFAULT NOW(),
     calories INTEGER,
     avg_hr INTEGER,
     status VARCHAR(20) DEFAULT 'success'
   )`,
  `CREATE TABLE IF NOT EXISTS sync_log (
     id BIGSERIAL PRIMARY KEY,
     time TIMESTAMPTZ DEFAULT NOW(),
     synced INTEGER DEFAULT 0,
     skipped INTEGER DEFAULT 0,
     failed INTEGER DEFAULT 0,
     trigger VARCHAR(50) DEFAULT 'manual'
   )`,
  `CREATE TABLE IF NOT EXISTS hr_cache (
     hevy_id TEXT PRIMARY KEY,
     data JSONB NOT NULL,
     cached_at TIMESTAMPTZ DEFAULT NOW()
   )`,
  `CREATE TABLE IF NOT EXISTS pending_uploads (
     hevy_id TEXT PRIMARY KEY,
     phase TEXT NOT NULL,
     next_step TEXT,
     upload_id TEXT,
     garmin_activity_id TEXT,
     watch_activity_id TEXT,
     pre_upload_ids JSONB NOT NULL DEFAULT '[]',
     payload JSONB NOT NULL DEFAULT '{}',
     resolution_source TEXT,
     attempt_count INTEGER NOT NULL DEFAULT 0,
     delete_attempt_count INTEGER NOT NULL DEFAULT 0,
     last_error TEXT,
     locked_until TIMESTAMPTZ,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE TABLE IF NOT EXISTS platform_credentials (
     platform VARCHAR(50) PRIMARY KEY,
     auth_type VARCHAR(20) NOT NULL DEFAULT 'oauth',
     credentials JSONB NOT NULL DEFAULT '{}',
     connected_at TIMESTAMPTZ,
     expires_at TIMESTAMPTZ,
     status VARCHAR(20) DEFAULT 'disconnected'
   )`,
  `CREATE TABLE IF NOT EXISTS custom_mappings (
     hevy_name TEXT PRIMARY KEY,
     category INTEGER NOT NULL,
     subcategory INTEGER NOT NULL DEFAULT 0
   )`,
  // Columns added after the first release; a database bootstrapped by an older
  // Python build lacks them. Idempotent.
  `ALTER TABLE synced_workouts ADD COLUMN IF NOT EXISTS hevy_updated_at TEXT`,
  `ALTER TABLE synced_workouts ADD COLUMN IF NOT EXISTS sync_method TEXT DEFAULT 'upload'`,
  `ALTER TABLE synced_workouts ADD COLUMN IF NOT EXISTS resolution_reason TEXT`,
  `ALTER TABLE synced_workouts ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ`,
  `ALTER TABLE synced_workouts ADD COLUMN IF NOT EXISTS resolution_source TEXT`,
  `ALTER TABLE synced_workouts ADD COLUMN IF NOT EXISTS resynced_at TIMESTAMPTZ`,
  `CREATE TABLE IF NOT EXISTS app_cache (
     key TEXT PRIMARY KEY,
     value JSONB NOT NULL,
     updated_at TIMESTAMPTZ DEFAULT NOW()
   )`,
  `CREATE TABLE IF NOT EXISTS synced_routines (
     hevy_routine_id TEXT PRIMARY KEY,
     garmin_workout_id TEXT,
     title TEXT,
     hevy_updated_at TEXT,
     scheduled_date TEXT,
     content_hash TEXT,
     synced_at TIMESTAMPTZ DEFAULT NOW(),
     status VARCHAR(20) DEFAULT 'success'
   )`,
  `ALTER TABLE synced_routines ADD COLUMN IF NOT EXISTS content_hash TEXT`,
  `CREATE TABLE IF NOT EXISTS routine_schedules (
     hevy_routine_id TEXT NOT NULL,
     schedule_id TEXT NOT NULL,
     scheduled_date TEXT,
     PRIMARY KEY (hevy_routine_id, schedule_id)
   )`,
  // The workout photos put on a Garmin activity (#237). Web only; Python never
  // uploaded photos. One row per workout and photo URL, naming the activity it
  // went to, so a sync or Resync uploads only what that activity lacks.
  `CREATE TABLE IF NOT EXISTS synced_media (
     hevy_id TEXT NOT NULL,
     media_url TEXT NOT NULL,
     garmin_activity_id TEXT,
     uploaded_at TIMESTAMPTZ DEFAULT NOW(),
     PRIMARY KEY (hevy_id, media_url)
   )`,
  // The exercises and sets of each workout (#918), so a page can show what was lifted without
  // asking Hevy again. Web only. `exercises` holds the names Hevy uses, without the notes.
  `CREATE TABLE IF NOT EXISTS hevy_workouts (
     hevy_id TEXT PRIMARY KEY,
     title TEXT,
     start_time TIMESTAMPTZ,
     end_time TIMESTAMPTZ,
     routine_id TEXT,
     exercises JSONB NOT NULL DEFAULT '[]',
     hevy_updated_at TEXT,
     saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     deleted_in_hevy_at TIMESTAMPTZ
   )`,
];

/**
 * Every table the web app creates: the nine the Python bootstrap creates,
 * synced_media and hevy_workouts. The CI empty-database job asserts on them.
 */
export const SCHEMA_TABLES = [
  "synced_workouts", "sync_log", "hr_cache", "pending_uploads", "platform_credentials",
  "custom_mappings", "app_cache", "synced_routines", "routine_schedules", "synced_media", "hevy_workouts",
] as const;

/** A raw-SQL runner: postgres.js `client.unsafe(text)`. */
export type UnsafeRunner = { unsafe: (text: string) => Promise<unknown> };

let ready: Promise<boolean> | null = null;

/**
 * Run the schema statements once per process. Resolves true when every
 * statement ran, false when one failed (already logged). Never rejects.
 */
export function ensureSchema(db: UnsafeRunner): Promise<boolean> {
  if (ready) return ready;
  ready = (async () => {
    for (const text of SCHEMA_STATEMENTS) {
      try {
        await db.unsafe(text);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[schema] ${text.split("\n")[0].trim()} failed: ${msg}`);
        return false;
      }
    }
    return true;
  })();
  return ready;
}

/** Tests only. */
export function resetSchemaForTests(): void {
  ready = null;
}
