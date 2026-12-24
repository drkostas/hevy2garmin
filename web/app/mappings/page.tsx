import { HEVY_TO_GARMIN } from "hevy2garmin";
import { connection } from "next/server";
import { DatabaseDownPage } from "@/components/database-down";
import { Peaks, PeaksWords, type ExercisePeak } from "@/components/look/pictures";
import { NoDatabase, Nothing, Part, Scene } from "@/components/look/scene";
import { DeleteMappingButton, MappingForm } from "@/components/mapping-form";
import { MappingsTable } from "@/components/mappings-table";
import { UnmappedCard } from "@/components/unmapped-card";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoDrawn, demoMappings } from "@/lib/demo-data";
import { loadWorkouts, totalsOf, type DrawnWorkout } from "@/lib/drawn-workouts";
import { CATEGORY_OPTIONS, categoryName } from "@/lib/garmin-categories";
import type { Voice } from "@/lib/look/columns";
import { doneExercises } from "@/lib/look/exercises";
import { loadVoice } from "@/lib/look/page-data";
import { bestText } from "@/lib/look/words";
import { ifNoTable } from "@/lib/missing-table";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface CustomMapping {
  hevy_name: string;
  category: number;
  subcategory: number;
}

interface MappingsData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  custom: CustomMapping[];
  workouts: DrawnWorkout[];
  voice: Voice;
}

/** The workouts whose exercises the picture draws. */
const DRAWN = 60;
const EMPTY: MappingsData = { dbConfigured: false, custom: [], workouts: [], voice: { unit: "kg", timeZone: undefined } };

async function loadMappings(): Promise<MappingsData> {
  if (demoMode()) return { ...EMPTY, dbConfigured: true, custom: demoMappings(), workouts: demoDrawn() };
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }
  try {
    const [rows, workouts, voice] = await Promise.all([
      sql`
        SELECT hevy_name, category, subcategory
        FROM custom_mappings
        ORDER BY hevy_name ASC
      `.catch(ifNoTable([] as CustomMapping[])) as Promise<CustomMapping[]>,
      loadWorkouts(sql, DRAWN),
      loadVoice(sql),
    ]);
    return { dbConfigured: true, custom: [...rows], workouts, voice };
  } catch (error) {
    console.error("[loadMappings] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

/** The eight exercises that are done most often, the heaviest first. */
function peaksOf({ workouts, custom, voice }: MappingsData): ExercisePeak[] {
  return doneExercises(workouts, custom)
    .slice(0, 8)
    .map(({ name, best, garmin }) => ({
      name,
      best,
      garmin,
      value: bestText(totalsOf({ exercises: [{ title: name, sets: [{ kg: best.kg, reps: best.reps, secs: best.secs, metres: null, warmup: false }] }] }).best, voice.unit)?.value ?? null,
    }))
    .sort((a, b) => (b.best.kg ?? 0) - (a.best.kg ?? 0) || (b.best.reps ?? 0) - (a.best.reps ?? 0));
}

export default async function MappingsPage() {
  if (!demoMode()) await connection();
  const data = await loadMappings();
  if (data.dbDown) return <DatabaseDownPage title="Exercises" />;

  const peaks = peaksOf(data);
  // The map comes with the package, so it is there without a database too.
  const builtin = Object.entries(HEVY_TO_GARMIN).map(([name, pair]) => ({ name, category: pair[0], subcategory: pair[1] }));
  return (
    <Scene
      title="Your exercises"
      under={
        peaks.length > 0
          ? "Each mountain is the best set of one exercise. The words under it say what Garmin calls it."
          : "Garmin has its own names for exercises. This page says which name each one from Hevy gets."
      }
      picture={peaks.length > 0 && <Peaks peaks={peaks} label="The best set of the exercises you do most often" />}
    >
      {!data.dbConfigured && <NoDatabase>The names that come with hevy2garmin are below.</NoDatabase>}
      {peaks.length > 0 && <PeaksWords peaks={peaks} />}
      <UnmappedCard categories={CATEGORY_OPTIONS} />
      <Part title="Give an exercise another name" id="mapping-form" under="Write it exactly as Hevy has it. The number 0 means the general exercise of the group.">
        <MappingForm categories={CATEGORY_OPTIONS} />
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
                  <span className="block text-soft">
                    {categoryName(m.category)}
                    {m.subcategory ? `, number ${m.subcategory}` : ""}
                  </span>
                </span>
                <DeleteMappingButton hevyName={m.hevy_name} />
              </li>
            ))}
          </ul>
        )}
      </Part>
      <Part title="All exercises">
        <MappingsTable builtin={builtin} custom={data.custom.map((m) => ({ name: m.hevy_name, category: m.category, subcategory: m.subcategory }))} />
      </Part>
    </Scene>
  );
}
