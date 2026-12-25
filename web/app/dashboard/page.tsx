import { HEVY_TO_GARMIN } from "hevy2garmin";
import { connection } from "next/server";
import { DatabaseDownPage } from "@/components/database-down";
import { Chain, ChainWords } from "@/components/look/pictures";
import { NoDatabase, Scene } from "@/components/look/scene";
import { Way } from "@/components/look/way";
import { ReadSets } from "@/components/read-sets";
import { SyncNow } from "@/components/sync-now";
import { UpdateBanner } from "@/components/update-banner";
import { VersionFooterView } from "@/components/version-footer";
import { demoMode } from "@/lib/demo";
import { columnsOf } from "@/lib/look/columns";
import { loadStart } from "@/lib/look/start-page";
import { startWords } from "@/lib/look/start-words";
import { getVersionInfo } from "@/lib/version";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

export default async function StartPage() {
  if (!demoMode()) await connection();
  const data = await loadStart();
  if (data.dbDown) return <DatabaseDownPage title="Your workouts" />;

  const columns = columnsOf(data.workouts, data.planned, data.voice);
  const newest = data.workouts[0]?.id ?? null;
  const { title, under } = startWords(data);
  return (
    <Scene
      title={title}
      under={under}
      action={<SyncNow ready={data.hevyConnected && data.garminConnected} waiting={data.waiting || null} onServer={data.plan.serverSchedule !== null} />}
      picture={<Chain columns={columns} label={
            columns.length
              ? `${data.workouts.length} workouts as mountains. The height of a mountain is the heaviest set of an exercise.`
              : "The outline of three mountains, where the first workout will stand."
          } />}
    >
      {!data.dbConfigured && <NoDatabase />}
      <ReadSets stale={data.stale} count={data.kept} />
      <ChainWords columns={columns} newest={newest} />
      <Way names={Object.keys(HEVY_TO_GARMIN).length} />
      <UpdateBanner />
      <VersionFooterView version={getVersionInfo()} />
    </Scene>
  );
}
