import { connection } from "next/server";
import { ConnectGarmin } from "@/components/connect-garmin";
import { ConnectHevy } from "@/components/connect-hevy";
import { IntentLink } from "@/components/intent-link";
import { CableCar } from "@/components/look/pictures";
import { NoDatabase, Scene } from "@/components/look/scene";
import { Opened } from "@/components/opened";
import { SetupTimezone } from "@/components/setup-timezone";
import { authEnabled, productionRuntime } from "@/lib/auth";
import { loadGarminConnection, loadHevyConnection, type Connection } from "@/lib/connections";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoSetup } from "@/lib/demo-data";
import { directGarminLogin } from "@/lib/direct-login-flag";
import { displayZone, formatWhen } from "@/lib/display-time";
import { loadSyncPlan } from "@/lib/look/page-data";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface SetupData {
  dbConfigured: boolean;
  hevy: Connection;
  garmin: Connection;
  /** user_profile.timezone, or null when nothing has been chosen yet (#639). */
  timezone: string | null;
  /** Whether something starts a sync without a press: the schedule of the settings, or the server's own. */
  byItself: boolean;
}

const NONE: Connection = { connected: false, connectedAt: null };
const EMPTY: SetupData = { dbConfigured: false, hevy: NONE, garmin: NONE, timezone: null, byItself: false };

async function loadSetup(): Promise<SetupData> {
  if (demoMode()) return demoSetup();
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }
  const [hevy, garmin, profile, plan] = await Promise.all([
    loadHevyConnection(sql),
    loadGarminConnection(sql),
    sql`SELECT value FROM app_cache WHERE key = 'user_profile' LIMIT 1`.catch(
      () => [] as Array<{ value: unknown }>,
    ),
    loadSyncPlan(sql),
  ]);
  const raw = profile[0]?.value;
  const tz =
    raw && typeof raw === "object" && typeof (raw as { timezone?: unknown }).timezone === "string"
      ? ((raw as { timezone: string }).timezone.trim() || null)
      : null;
  return { dbConfigured: true, hevy, garmin, timezone: tz, byItself: plan.enabled || plan.serverSchedule !== null };
}

/* A production deploy with no password: the proxy serves only this page and the login page
   (#550), so the connect forms would only fail. Say what to do instead. */
function SetPasswordFirst() {
  return (
    <Scene title="Set a password first" under="This website has no password yet, so it shows nothing but this page." picture={<CableCar hevy={false} garmin={false} />}>
      <section data-testid="set-password-first" className="edge max-w-[80ch] pt-10">
        <ol className="list-decimal space-y-3 pl-6">
          <li>
            Open your project in Vercel, then <strong>Settings</strong>, then <strong>Environment Variables</strong>.
          </li>
          <li>
            Add <code className="font-[650]">H2G_PASSWORD</code> with a password you choose. You may also add <code className="font-[650]">HEVY2GARMIN_SECRET</code> (32 random characters), which signs the cookie of your session.
          </li>
          <li>Deploy again, come back here and sign in.</li>
        </ol>
        <p className="mt-6 text-soft">
          With Docker or <code>next start</code> the same two go into the environment. The README says more under &quot;Securing the dashboard&quot;.
        </p>
      </section>
    </Scene>
  );
}

function titleOf(hevy: boolean, garmin: boolean, byItself: boolean): { title: string; under: string } {
  if (hevy && garmin)
    return {
      title: "Both apps are connected",
      under: byItself ? "Every workout travels by itself now." : "Press Sync now on the start page to send your workouts, or let them travel by themselves in the settings.",
    };
  if (hevy) return { title: "Now connect Garmin", under: "Then your workouts travel from Hevy to Garmin." };
  if (garmin) return { title: "Now connect Hevy", under: "Then your workouts travel from Hevy to Garmin." };
  return { title: "Connect two apps", under: "Then your workouts travel from Hevy to Garmin." };
}

function Side({ title, under, className = "", children }: { title: string; under: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={`md:text-center ${className}`}>
      <h2 className="text-[22px] leading-tight tracking-[-0.02em] md:text-[30px]">{title}</h2>
      <p className="mb-4 mt-1 md:mb-6 md:mt-2">{under}</p>
      {children}
    </section>
  );
}

export default async function SetupPage() {
  if (!demoMode()) await connection();
  // The public demo is read-only and has no owner to set a password, so it shows
  // the connected sample here rather than the password prompt, the same choice the
  // proxy makes for every demo page (#634).
  if (productionRuntime() && !authEnabled() && !demoMode()) return <SetPasswordFirst />;
  const data = await loadSetup();
  // The dates on this page are in the zone saved in the profile (#882).
  const zone = displayZone(data.timezone);
  const hevy = data.hevy.connected;
  const garmin = data.garmin.connected;
  const since = (c: Connection) => (c.connectedAt ? `Connected ${formatWhen(c.connectedAt, zone, "date")}.` : "Connected");

  return (
    <Scene
      {...titleOf(hevy, garmin, data.byItself)}
      action={
        hevy &&
        garmin && (
          <IntentLink href="/dashboard" className="btn">
            Go to your workouts
          </IntentLink>
        )
      }
      picture={<CableCar hevy={hevy} garmin={garmin} />}
    >
      {!data.dbConfigured && <NoDatabase>Set it first, because the connections are kept there.</NoDatabase>}
      {/* On a wide screen the two apps stand under their mountains. On a phone the timezone comes
          last, because the two connections matter first (#639). */}
      <div className="grid gap-x-10 gap-y-12 px-6 pb-14 pt-10 md:grid-cols-3 md:px-[10.7%] md:pt-11">
        <Side title="Hevy" under={hevy ? since(data.hevy) : "Paste the key from your Hevy settings"}>
          <Opened label={hevy ? "Change the key" : "Connect Hevy"} first={!hevy}>
            <ConnectHevy connected={hevy} />
          </Opened>
        </Side>
        <Side title="Garmin" under={garmin ? since(data.garmin) : "Sign in with your Garmin account"} className="md:order-3">
          <Opened label={garmin ? "Sign in again" : "Connect Garmin"} first={hevy && !garmin}>
            <ConnectGarmin connected={garmin} directLogin={directGarminLogin()} />
          </Opened>
        </Side>
        <Side title="Your timezone" under={data.timezone ?? "So every workout has the right hour"} className="md:order-2">
          <Opened label={data.timezone ? "Change it" : "Choose"} first={hevy && garmin && data.timezone === null}>
            <SetupTimezone current={data.timezone} />
          </Opened>
        </Side>
      </div>
    </Scene>
  );
}
