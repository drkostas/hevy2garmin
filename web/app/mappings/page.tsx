import { HEVY_TO_GARMIN } from "hevy2garmin";
import { connection } from "next/server";
import { DatabaseDownPage } from "@/components/database-down";
import { Peaks, PeaksWords } from "@/components/look/pictures";
import { NoDatabase, Nothing, Part, Scene } from "@/components/look/scene";
import { DeleteMappingButton, MappingForm } from "@/components/mapping-form";
import { MappingsTable } from "@/components/mappings-table";
import { UnmappedCard } from "@/components/unmapped-card";
import { demoMode } from "@/lib/demo";
import { exerciseLabel, GROUP_OPTIONS } from "@/lib/garmin-exercises";
import { exercisesUnder, loadMappings, peaksOf } from "@/lib/look/exercises-page";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

export default async function MappingsPage() {
  if (!demoMode()) await connection();
  const data = await loadMappings();
  if (data.dbDown) return <DatabaseDownPage title="Exercises" />;

  const peaks = peaksOf(data);
  // The map comes with the package, so it is there without a database too.
  const named = (name: string, category: number, subcategory: number) => ({ name, category, subcategory, garmin: exerciseLabel(category, subcategory) });
  const builtin = Object.entries(HEVY_TO_GARMIN).map(([name, pair]) => named(name, pair[0], pair[1]));
  return (
    <Scene
      title="Your exercises"
      under={exercisesUnder(peaks)}
      picture={peaks.length > 0 && <Peaks peaks={peaks} label="The best set of the exercises you do most often" />}
    >
      {!data.dbConfigured && <NoDatabase>The names that come with hevy2garmin are below.</NoDatabase>}
      {peaks.length > 0 && <PeaksWords peaks={peaks} />}
      <UnmappedCard categories={GROUP_OPTIONS} />
      <Part title="Give an exercise another name" id="mapping-form" under="Write it exactly as Hevy has it. Then search for the exercise that Garmin is to show.">
        <MappingForm categories={GROUP_OPTIONS} />
      </Part>
      <Part title="The names you chose">
        {data.custom.length === 0 ? (
          <Nothing>You chose none yet, so every exercise has the name that comes with hevy2garmin.</Nothing>
        ) : (
          <ul className="rows max-w-[1000px]">
            {data.custom.map((m) => (
              <li key={m.hevy_name} className="flex items-center justify-between gap-5 py-2.5">
                <span className="min-w-0">
                  <span className="block font-[600]">{m.hevy_name}</span>
                  <span className="block text-soft">{exerciseLabel(m.category, m.subcategory)}</span>
                </span>
                <DeleteMappingButton hevyName={m.hevy_name} />
              </li>
            ))}
          </ul>
        )}
      </Part>
      <Part title="All exercises">
        <MappingsTable builtin={builtin} custom={data.custom.map((m) => named(m.hevy_name, m.category, m.subcategory))} />
      </Part>
    </Scene>
  );
}
