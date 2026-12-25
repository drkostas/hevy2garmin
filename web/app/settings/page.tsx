import { connection } from "next/server";
import { DangerZone } from "@/components/danger-zone";
import { DatabaseDownPage } from "@/components/database-down";
import { IntentLink } from "@/components/intent-link";
import { KeptSets } from "@/components/kept-sets";
import { CableCar } from "@/components/look/pictures";
import { NoDatabase, Nothing, Part, Scene } from "@/components/look/scene";
import { OnYourPhone } from "@/components/on-your-phone";
import { ScanDuplicates } from "@/components/scan-duplicates";
import { SessionsCard } from "@/components/sessions-card";
import { SettingsForm } from "@/components/settings-form";
import { WeightConverter } from "@/components/weight-converter";
import { WhenText } from "@/components/when-text";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoDashboard, demoSettings } from "@/lib/demo-data";
import { displayZone, formatWhen } from "@/lib/display-time";
import { ifNoTable } from "@/lib/missing-table";
import { serverSyncSchedule } from "@/lib/server-schedule";
import { AUTO_SYNC_STATE, autoSyncOf, autoSyncStateOf } from "@/lib/auto-sync";
import { getGithubRepo } from "@/lib/github";
import { autoSyncWords } from "@/lib/look/auto-sync-words";
import { weightUnit } from "@/lib/weight-units";
import { loadKeptSets, type KeptSets as Kept } from "@/lib/workout-sets";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface PlatformRow {
  platform: string;
  auth_type: string;
  status: string;
  connected_at: string | null;
  expires_at: string | null;
}

interface ConfigEntry {
  key: string;
  value: Record<string, unknown>;
  updated_at: string | null;
}

interface OldSync {
  id: number | string;
  time: string | null;
  synced: number;
  skipped: number;
  failed: number;
  trigger: string;
}

interface SettingsData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  platforms: PlatformRow[];
  config: ConfigEntry[];
  syncedCount: number;
  /** The kept exercises and sets (#918). */
  keptSets: Kept;
  /** The newest syncs. */
  syncs: OldSync[];
}

const EMPTY: SettingsData = { dbConfigured: false, platforms: [], config: [], syncedCount: 0, keptSets: { enabled: true, complete: true, count: 0 }, syncs: [] };
/** The old syncs the page lists. */
const SYNCS = 20;

// The user-editable config the Python app persists to app_cache (config.py).
const CONFIG_KEYS = ["user_profile", "timing", "hr_fusion", "workout_photos", "merge_settings", "auto_sync", AUTO_SYNC_STATE, "sync_window", "display_units"];

async function loadSettings(): Promise<SettingsData> {
  if (demoMode()) return { ...demoSettings(), syncs: demoDashboard().syncLog };
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }

  try {
    const [platforms, config, counts, keptSets, syncs] = await Promise.all([
      sql`
        SELECT platform, auth_type, status, connected_at, expires_at
        FROM platform_credentials
        ORDER BY platform ASC
      `.catch(ifNoTable([] as PlatformRow[])),
      sql`
        SELECT key, value, updated_at
        FROM app_cache
        WHERE key = ANY(${CONFIG_KEYS})
        ORDER BY key ASC
      `.catch(ifNoTable([] as ConfigEntry[])),
      sql`SELECT count(*)::int AS n FROM synced_workouts`.catch(ifNoTable([] as Array<{ n: number }>)),
      loadKeptSets(sql),
      sql`
        SELECT id, time, synced, skipped, failed, COALESCE(trigger, 'manual') AS trigger
        FROM sync_log
        ORDER BY id DESC
        LIMIT ${SYNCS}
      `.catch(ifNoTable([] as OldSync[])),
    ]);

    return {
      dbConfigured: true,
      syncedCount: Number(counts[0]?.n ?? 0),
      keptSets,
      syncs: syncs.map((l) => ({ id: l.id, time: l.time ?? null, synced: Number(l.synced ?? 0), skipped: Number(l.skipped ?? 0), failed: Number(l.failed ?? 0), trigger: String(l.trigger ?? "manual") })),
      platforms: platforms.map((p) => ({
        platform: p.platform,
        auth_type: p.auth_type ?? "",
        status: p.status ?? "disconnected",
        connected_at: p.connected_at ?? null,
        expires_at: p.expires_at ?? null,
      })),
      config: config.map((c) => ({
        key: c.key,
        // The postgres driver returns JSONB as a parsed object already.
        value:
          c.value && typeof c.value === "object"
            ? (c.value as Record<string, unknown>)
            : {},
        updated_at: c.updated_at ?? null,
      })),
    };
  } catch (error) {
    console.error("[loadSettings] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

const words = (key: string): string => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function valueText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "empty";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const NAMES: Record<string, string> = { hevy: "Hevy", garmin: "Garmin", garmin_tokens: "Garmin", github: "GitHub" };
const HOW: Record<string, string> = { api_key: "with a key", oauth: "signed in", password: "signed in", token: "with a token", pat: "with a token" };
const works = (p: PlatformRow): boolean => p.status === "connected" || p.status === "active";

/** What started a sync, in plain words. */
const STARTED: Record<string, string> = { manual: "you", web: "you", cron: "the clock", auto: "the clock", webhook: "Hevy", demo: "the clock" };

function OldSyncs({ syncs, zone }: { syncs: OldSync[]; zone: string | undefined }) {
  const cell = "py-2.5 pr-3 sm:pr-8";
  const count = "py-2.5 pl-2 text-right sm:pl-8";
  return (
    // Below 640 px the cells are narrower and the time breaks only between the day and the hour, so
    // the five columns fit a phone 360 px wide (#883). A narrower screen scrolls the table in its box.
    <div className="max-w-[900px] overflow-x-auto">
      <table className="w-full tabular-nums max-sm:text-[15px]">
        <thead className="text-left text-soft">
          <tr>
            <th className={`${cell} font-[450]`}>When</th>
            <th className={`${cell} font-[450]`}>By</th>
            <th className={`${count} font-[450]`}>Sent</th>
            <th className={`${count} font-[450]`}>Left</th>
            <th className={`${count} font-[450]`}>Failed</th>
          </tr>
        </thead>
        <tbody>
          {syncs.map((l) => (
            <tr key={l.id} className="border-t-[1.5px] border-line">
              <td className={cell}>
                <WhenText value={l.time} timeZone={zone} />
              </td>
              <td className={cell}>{STARTED[l.trigger] ?? l.trigger}</td>
              <td className={`${count} font-[650]`}>{l.synced}</td>
              <td className={`${count} text-soft`}>{l.skipped}</td>
              <td className={`${count} ${l.failed > 0 ? "font-[650] text-alarm" : "text-soft"}`}>{l.failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function SettingsPage() {
  if (!demoMode()) await connection();
  const data = await loadSettings();
  if (data.dbDown) return <DatabaseDownPage title="Settings" />;
  const cfg = (key: string): Record<string, unknown> => data.config.find((c) => c.key === key)?.value ?? {};
  const autoSync = autoSyncOf(cfg("auto_sync"));
  const hrFusion = cfg("hr_fusion");
  const workoutPhotos = cfg("workout_photos");
  const merge = cfg("merge_settings");
  const profile = cfg("user_profile");
  // The times on this page are in the zone saved in that profile (#882).
  const zone = displayZone(profile.timezone);
  const timing = cfg("timing");
  const syncWindow = cfg("sync_window");
  const numOrNull = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));
  const hevy = data.platforms.some((p) => p.platform === "hevy" && works(p));
  const garmin = data.platforms.some((p) => p.platform.startsWith("garmin") && works(p));
  const both = hevy && garmin;

  return (
    <Scene
      title="Settings"
      under={both ? "Your workouts travel from Hevy to Garmin." : `${hevy ? "Garmin is" : garmin ? "Hevy is" : "Hevy and Garmin are"} not connected yet.`}
      action={
        !both && (
          <span className="first">
            <IntentLink href="/setup" className="btn">
              Connect
            </IntentLink>
          </span>
        )
      }
      picture={<CableCar hevy={hevy} garmin={garmin} />}
    >
      <div className="relative flex h-[64px] items-center md:h-[74px]" aria-hidden="true">
        <span className="absolute left-[20%] -translate-x-1/2 text-[18px] font-[650] md:left-[22.9%] md:text-[24px]">Hevy</span>
        <span className="absolute left-1/2 -translate-x-1/2">{both ? "Connected" : "Not connected"}</span>
        <span className="absolute left-[80%] -translate-x-1/2 text-[18px] font-[650] md:left-[77.1%] md:text-[24px]">Garmin</span>
      </div>
      {!data.dbConfigured && <NoDatabase />}

      <SettingsForm
        githubTokenSet={data.platforms.some((r) => r.platform === "github" && r.status === "active")}
        serverSchedule={serverSyncSchedule()}
        hasTimer={demoMode() || Boolean(process.env.VERCEL)}
        autoSyncSays={autoSyncWords(autoSync, autoSyncStateOf(cfg(AUTO_SYNC_STATE)), getGithubRepo(), zone)}
        autoSyncEnabled={autoSync.enabled}
        autoSyncInterval={autoSync.intervalMinutes}
        hrFusionEnabled={hrFusion.enabled == null ? true : Boolean(hrFusion.enabled)}
        photosEnabled={workoutPhotos.enabled == null ? true : Boolean(workoutPhotos.enabled)}
        mergeWatchStrategy={String(merge.merge_watch_strategy ?? "merge")}
        weightKg={numOrNull(profile.weight_kg)}
        weightUnit={weightUnit(cfg("display_units").weight)}
        birthYear={numOrNull(profile.birth_year)}
        sex={profile.sex != null ? String(profile.sex) : null}
        vo2max={numOrNull(profile.vo2max)}
        timezone={profile.timezone != null ? String(profile.timezone) : null}
        syncStartDate={syncWindow.start_date != null ? String(syncWindow.start_date) : null}
        mergeMode={Boolean(merge.merge_mode)}
        descriptionEnabled={Boolean(merge.description_enabled)}
        mergeOverlapPct={numOrNull(merge.merge_overlap_pct)}
        mergeMaxDriftMin={numOrNull(merge.merge_max_drift_min)}
        mergeActivityTypes={Array.isArray(merge.merge_activity_types) ? (merge.merge_activity_types as unknown[]).map(String) : []}
        workingSetSeconds={numOrNull(timing.working_set_seconds)}
        warmupSetSeconds={numOrNull(timing.warmup_set_seconds)}
        restBetweenSetsSeconds={numOrNull(timing.rest_between_sets_seconds)}
        restBetweenExercisesSeconds={numOrNull(timing.rest_between_exercises_seconds)}
      />

      <Part
        title="Connections"
        action={
          <IntentLink href="/setup" className="ghost small">
            Change them
          </IntentLink>
        }
      >
        {data.platforms.length === 0 ? (
          <Nothing>Nothing is connected yet.</Nothing>
        ) : (
          <ul className="rows max-w-[900px]">
            {data.platforms.map((p) => (
              <li key={p.platform} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3 tabular-nums">
                <span>
                  <span className="font-[650]">{NAMES[p.platform] ?? words(p.platform)}</span>
                  <span className={works(p) ? "" : "font-[650] text-alarm"}>, {works(p) ? (HOW[p.auth_type] ?? "connected") : p.status}</span>
                </span>
                <span className="text-soft">
                  {p.connected_at && `since ${formatWhen(p.connected_at, zone)}`}
                  {p.expires_at && `, until ${formatWhen(p.expires_at, zone)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Part>

      <OnYourPhone />

      <Part title="Old syncs">{data.syncs.length === 0 ? <Nothing>No sync ran yet.</Nothing> : <OldSyncs syncs={data.syncs} zone={zone} />}</Part>

      <Part title="Data and safety">
        <div className="rows max-w-[1100px] border-y-[1.5px] border-line">
          {data.dbConfigured && <KeptSets initial={data.keptSets} />}
          <ScanDuplicates />
          <SessionsCard />
          <DangerZone syncedCount={data.syncedCount} />
        </div>
      </Part>

      <Part title="Pounds and kilograms" under="Type in one field and read the other. This changes no setting.">
        <WeightConverter />
      </Part>

      <div className="edge pt-14">
        <details>
          <summary className="link w-fit cursor-pointer font-[650]">Everything that is saved, as the database has it</summary>
          {data.config.length === 0 ? (
            <Nothing>Nothing is saved yet, so every setting has the value it came with.</Nothing>
          ) : (
            <div className="grid gap-x-14 gap-y-8 pt-6 md:grid-cols-2">
              {data.config.map((c) => (
                <section key={c.key} aria-label={words(c.key)}>
                  <h3 className="text-[18px]">{words(c.key)}</h3>
                  <p className="text-[15px] text-soft">{formatWhen(c.updated_at, zone)}</p>
                  <dl className="mt-1">
                    {Object.entries(c.value).map(([k, v]) => (
                      <div key={k} className="flex items-baseline justify-between gap-5 border-t-[1.5px] border-line py-1.5">
                        <dt>{words(k)}</dt>
                        <dd className="min-w-0 break-words text-right text-soft">{valueText(v)}</dd>
                      </div>
                    ))}
                    {Object.keys(c.value).length === 0 && <p className="text-soft">empty</p>}
                  </dl>
                </section>
              ))}
            </div>
          )}
        </details>
      </div>
    </Scene>
  );
}
