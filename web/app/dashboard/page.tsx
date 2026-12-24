import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoDashboard } from "@/lib/demo-data";
import { DatabaseDownPage } from "@/components/database-down";
import { ifNoTable } from "@/lib/missing-table";
import { loadGarminConnection, loadHevyConnection } from "@/lib/connections";
import { SyncPanel } from "@/components/sync-panel";
import { SyncLoop } from "@/components/sync-loop";
import { BatchSync } from "@/components/batch-sync";
import { AutoSyncToggle } from "@/components/autosync-toggle";
import { ServerSchedule } from "@/components/server-schedule";
import { serverSyncSchedule } from "@/lib/server-schedule";
import { PipelineDiagram } from "@/components/pipeline-diagram";
import { HEVY_TO_GARMIN } from "hevy2garmin";
import { withBasePath } from "@/lib/base-path";
import { UpdateBanner } from "@/components/update-banner";
import { VersionFooterView } from "@/components/version-footer";
import { getVersionInfo } from "@/lib/version";

import { formatWhen, loadDisplayZone } from "@/lib/display-time";
import { WhenText } from "@/components/when-text";
import { connection } from "next/server";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface RecentWorkout {
  hevy_id: string;
  title: string;
  synced_at: string | null;
  calories: number;
  avg_hr: number | null;
  garmin_activity_id: string | null;
  status: string;
}

interface SyncLogEntry {
  id: number;
  time: string | null;
  synced: number;
  skipped: number;
  failed: number;
  trigger: string;
}

interface DashboardData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  hevyConnected: boolean;
  garminConnected: boolean;
  totalSynced: number;
  syncedThisWeek: number;
  markedSynced: number;
  skipped: number;
  pending: number;
  routinesSynced: number;
  routinesScheduled: number;
  recent: RecentWorkout[];
  syncLog: SyncLogEntry[];
  autoSyncEnabled: boolean;
  autoSyncInterval: number;
  /** The zone saved in the profile, for the times on this page (#882). */
  timeZone?: string;
}

const EMPTY: DashboardData = {
  dbConfigured: false,
  hevyConnected: false,
  garminConnected: false,
  totalSynced: 0,
  syncedThisWeek: 0,
  markedSynced: 0,
  skipped: 0,
  pending: 0,
  routinesSynced: 0,
  routinesScheduled: 0,
  recent: [],
  syncLog: [],
  autoSyncEnabled: false,
  autoSyncInterval: 120,
};

async function loadDashboard(): Promise<DashboardData> {
  if (demoMode()) return demoDashboard();
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }

  try {
    // A missing table degrades to a sane default. Any other failure means the database did not
    // answer, and the catch below says so rather than showing an empty account (#765).
    const [hevyConn, garminConn, counts, recent, syncLog, autoSync, pendingRow, routinesRow, timeZone] = await Promise.all([
      loadHevyConnection(sql),
      loadGarminConnection(sql),
      sql`
        SELECT
          count(*) FILTER (WHERE COALESCE(status, 'success') = 'success')::int AS total,
          count(*) FILTER (
            WHERE COALESCE(status, 'success') = 'success'
              AND synced_at >= (now() - interval '7 days')
          )::int AS week,
          count(*) FILTER (WHERE status = 'manual')::int AS marked,
          count(*) FILTER (WHERE status = 'skipped')::int AS skipped
        FROM synced_workouts
      `.catch(ifNoTable([] as Array<{ total: number; week: number; marked: number; skipped: number }>)),
      sql`
        SELECT hevy_id, title, synced_at, calories, avg_hr,
               garmin_activity_id, COALESCE(status, 'success') AS status
        FROM synced_workouts
        ORDER BY synced_at DESC
        LIMIT 10
      `.catch(ifNoTable([] as RecentWorkout[])),
      sql`
        SELECT id, time, synced, skipped, failed, trigger
        FROM sync_log
        ORDER BY id DESC
        LIMIT 10
      `.catch(ifNoTable([] as SyncLogEntry[])),
      sql`
        SELECT value FROM app_cache WHERE key = 'auto_sync' LIMIT 1
      `.catch(ifNoTable([] as Array<{ value: unknown }>)),
      sql`SELECT count(*)::int AS n FROM pending_uploads`.catch(ifNoTable([] as Array<{ n: number }>)),
      sql`
        SELECT
          count(*)::int AS total,
          count(*) FILTER (
            WHERE hevy_routine_id IN (SELECT DISTINCT hevy_routine_id FROM routine_schedules)
          )::int AS scheduled
        FROM synced_routines
      `.catch(ifNoTable([] as Array<{ total: number; scheduled: number }>)),
      loadDisplayZone(sql),
    ]);

    const autoSyncValue =
      autoSync[0]?.value && typeof autoSync[0].value === "object"
        ? (autoSync[0].value as Record<string, unknown>)
        : {};

    return {
      dbConfigured: true,
      // See lib/connections.ts for which row means what. The `recent` fallbacks keep a user who
      // synced under an older build showing as connected even if their credential row is odd.
      hevyConnected: hevyConn.connected || recent.length > 0,
      garminConnected:
        garminConn.connected || recent.some((r) => r.garmin_activity_id != null),
      totalSynced: counts[0]?.total ?? 0,
      syncedThisWeek: counts[0]?.week ?? 0,
      markedSynced: counts[0]?.marked ?? 0,
      skipped: counts[0]?.skipped ?? 0,
      pending: pendingRow[0]?.n ?? 0,
      routinesSynced: routinesRow[0]?.total ?? 0,
      routinesScheduled: routinesRow[0]?.scheduled ?? 0,
      recent: recent.map((r) => ({
        hevy_id: r.hevy_id,
        title: r.title ?? "",
        synced_at: r.synced_at ?? null,
        calories: Number(r.calories) || 0,
        avg_hr: r.avg_hr != null ? Number(r.avg_hr) : null,
        garmin_activity_id: r.garmin_activity_id ?? null,
        status: r.status,
      })),
      syncLog: syncLog.map((r) => ({
        id: Number(r.id),
        time: r.time ?? null,
        synced: Number(r.synced) || 0,
        skipped: Number(r.skipped) || 0,
        failed: Number(r.failed) || 0,
        trigger: r.trigger ?? "manual",
      })),
      autoSyncEnabled: Boolean(autoSyncValue.enabled),
      autoSyncInterval: Number(autoSyncValue.interval_minutes) || 120,
      timeZone,
    };
  } catch (error) {
    console.error("[loadDashboard] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

function ConnectionBadge({ label, connected }: { label: string; connected: boolean }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-surface px-4 py-3 border border-border">
      <span
        className={`inline-block h-2.5 w-2.5 rounded-full ${
          connected ? "bg-success" : "bg-danger"
        }`}
        aria-hidden
      />
      <div className="flex flex-col leading-tight">
        <span className="text-sm font-medium text-text">{label}</span>
        <span className={`text-xs ${connected ? "text-success" : "text-text-muted"}`}>
          {connected ? "Connected" : "Not connected"}
        </span>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number | string;
  accent: string;
}) {
  return (
    <div className="rounded-xl bg-surface-elevated border border-border p-5">
      <div className="text-xs uppercase tracking-wide text-text-muted">{label}</div>
      <div className={`mt-1 text-3xl font-bold ${accent}`}>{value}</div>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    success: "bg-success/15 text-success",
    manual: "bg-warm/15 text-warm",
    skipped: "bg-surface-active text-text-muted",
    failed: "bg-danger/15 text-danger",
  };
  const cls = styles[status] ?? "bg-surface-active text-text-secondary";
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      {status}
    </span>
  );
}

export default async function DashboardPage() {
  if (!demoMode()) await connection();
  const data = await loadDashboard();
  if (data.dbDown) return <DatabaseDownPage title="Sync status" />;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 md:px-6">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-text">Sync status</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Your Hevy workouts flowing into Garmin Connect.
        </p>
      </header>

      <UpdateBanner />

      {!data.dbConfigured && (
        <div className="mb-6 rounded-lg border border-warm/40 bg-warm/10 p-4 text-sm text-warm">
          No database is configured (DATABASE_URL is unset). Showing empty state.
        </div>
      )}

      {/* Connection badges */}
      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <ConnectionBadge label="Hevy" connected={data.hevyConnected} />
        <ConnectionBadge label="Garmin Connect" connected={data.garminConnected} />
      </section>

      {data.dbConfigured && (!data.hevyConnected || !data.garminConnected) && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warm/40 bg-warm/10 p-4">
          <p className="text-sm text-warm">
            {!data.hevyConnected && !data.garminConnected
              ? "Connect Hevy and Garmin to start syncing."
              : !data.garminConnected
                ? "Garmin isn't connected — connect it to upload workouts."
                : "Hevy isn't connected — connect it to pull workouts."}
          </p>
          <a
            href={withBasePath("/setup")}
            className="rounded-lg bg-warm/20 px-3 py-1.5 text-xs font-medium text-warm transition-colors hover:bg-warm/30"
          >
            {!data.garminConnected ? "Connect Garmin" : "Connect Hevy"} →
          </a>
        </div>
      )}

      {/* Stat cards */}
      <section className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="On Garmin" value={data.totalSynced} accent="text-teal" />
        <StatCard label="Marked synced" value={data.markedSynced} accent="text-warm" />
        <StatCard label="Skipped" value={data.skipped} accent="text-text-muted" />
        <StatCard label="Pending" value={data.pending} accent="text-warm" />
        <StatCard label="Routines synced" value={data.routinesSynced} accent="text-teal" />
        <StatCard label="Synced this week" value={data.syncedThisWeek} accent="text-text-secondary" />
      </section>

      {data.routinesSynced > 0 && (
        <section className="mb-8">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-elevated p-4">
            <div>
              <h3 className="text-sm font-semibold text-text">Routines</h3>
              <p className="mt-0.5 text-xs text-text-muted tabular-nums">
                {data.routinesSynced} synced · {data.routinesScheduled} scheduled
              </p>
            </div>
            <a href={withBasePath("/routines")} className="text-xs font-medium text-teal underline">
              Manage →
            </a>
          </div>
        </section>
      )}

      {/* Sync controls (preview is dry-run; live upload is gated) */}
      <SyncPanel ready={data.hevyConnected && data.garminConnected} />
      <div className="mt-3">
        <SyncLoop ready={data.hevyConnected && data.garminConnected} />
      </div>
      <div className="mt-3">
        <BatchSync ready={data.hevyConnected && data.garminConnected} onServer={serverSyncSchedule() != null} />
      </div>

      <div className="mb-8">
        {serverSyncSchedule() ? (
          <ServerSchedule schedule={serverSyncSchedule() ?? ""} />
        ) : (
          <AutoSyncToggle enabled={data.autoSyncEnabled} interval={data.autoSyncInterval} />
        )}
      </div>

      <PipelineDiagram mappingCount={Object.keys(HEVY_TO_GARMIN).length} />

      {/* Recent synced workouts */}
      <section className="mb-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-text">Recent workouts</h2>
          {data.recent.length > 0 && (
            <a href={withBasePath("/history")} className="text-xs font-medium text-teal underline">
              All →
            </a>
          )}
        </div>
        {data.recent.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
            No synced workouts yet.
          </div>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-elevated">
            {data.recent.map((w) => (
              <li
                key={w.hevy_id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-text">
                    {w.title || "Untitled workout"}
                  </div>
                  <div className="mt-0.5 text-xs text-text-muted">
                    {formatWhen(w.synced_at, data.timeZone, "short")}
                    {w.calories > 0 && <span> · {w.calories} kcal</span>}
                    {w.avg_hr != null && <span> · {w.avg_hr} bpm avg</span>}
                  </div>
                </div>
                <StatusPill status={w.status} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Sync log. Below 640 px its cells and its headings are narrower, and the time breaks only
          between the day and the hour, so the five columns fit a phone 360 px wide (#883). On a
          screen narrower than that the table scrolls sideways inside its box. */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-text">Sync log</h2>
        {data.syncLog.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
            No sync runs recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-surface-elevated">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-text-muted sm:text-xs">
                  <th className="px-1.5 py-2 font-medium sm:px-4">When</th>
                  <th className="px-1.5 py-2 font-medium sm:px-4">Trigger</th>
                  <th className="px-1.5 py-2 text-right font-medium sm:px-4">Synced</th>
                  <th className="px-1.5 py-2 text-right font-medium sm:px-4">Skipped</th>
                  <th className="px-1.5 py-2 text-right font-medium sm:px-4">Failed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.syncLog.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-1.5 py-2 text-text-secondary sm:px-4">
                      <WhenText value={entry.time} timeZone={data.timeZone} />
                    </td>
                    <td className="px-1.5 py-2 text-text-secondary sm:px-4">{entry.trigger}</td>
                    <td className="px-1.5 py-2 text-right text-success sm:px-4">{entry.synced}</td>
                    <td className="px-1.5 py-2 text-right text-text-muted sm:px-4">{entry.skipped}</td>
                    <td
                      className={`px-1.5 py-2 text-right sm:px-4 ${
                        entry.failed > 0 ? "text-danger" : "text-text-muted"
                      }`}
                    >
                      {entry.failed}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <VersionFooterView version={getVersionInfo()} />
    </main>
  );
}
