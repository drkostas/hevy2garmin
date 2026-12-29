import { Fragment } from "react";
import { OneWorkout, SmallRange, Value } from "@/components/look/pictures";
import { Part, Scene } from "@/components/look/scene";
import type { Today } from "hevy2garmin/planner";
import type { DrawnSet } from "@/lib/look/mountains";
import { weightText, type WeightUnit } from "@/lib/weight-units";

type Lift = Today["lifts"][number];

const CHANGE = { up: "More than last time", same: "Same as last time", down: "Less than last time", pause: "Same, after a long pause" } as const;

/** "66 kg × 12, 12, 11" when the weight stays the same, and otherwise each set with its weight. A line never ends inside one. */
const sets = (all: { kg: number; reps: number }[], unit: WeightUnit) => {
  const same = new Set(all.map((s) => s.kg)).size === 1;
  const words = same ? [`${weightText(all[0]!.kg, unit)} × ${all.map((s) => s.reps).join(", ")}`] : all.map((s) => `${weightText(s.kg, unit)} × ${s.reps}`);
  return words.map((w) => w.replaceAll(" ", "\u00a0")).join(", ");
};

/** The sets as mountains. A set without a weight of its own takes its repetitions. */
const drawn = (lifts: Lift[]): DrawnSet[] => lifts.flatMap((l, e) => Array.from({ length: l.sets }, () => ({ e, kg: l.kg ?? null, reps: l.reps[1], secs: null, more: l.change === "up" })));

function LiftRow({ lift, at, unit, day, replace }: { lift: Lift; at: number; unit: WeightUnit; day: (d: string) => string; replace: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-8 gap-y-3 py-5">
      <div className="min-w-0">
        <h3 className="text-[19px] leading-snug">{lift.title}</h3>
        <p className="mt-1">{lift.sets} {lift.sets === 1 ? "set" : "sets"} of {lift.reps[0]}{lift.reps[1] > lift.reps[0] && ` to ${lift.reps[1]}`}, rest&nbsp;{lift.rest}&nbsp;s</p>
        {lift.until && <p className="font-[650]">{lift.until} or more in each set, then more weight</p>}
        {lift.warmupSets.length > 0 && <p className="text-soft">Warm-up {sets(lift.warmupSets, unit)}</p>}
        {lift.last && <p className="text-soft">{day(lift.last.date)} you did {sets(lift.last.sets, unit)}</p>}
      </div>
      <div className="flex flex-col items-end text-right">
        <span className={lift.kg === undefined ? "font-[650]" : "big text-[28px]"}>{lift.kg === undefined ? "Your choice" : <>{lift.next && <span className="block text-[16px] font-[450] tracking-normal">Above</span>}<Value text={weightText(lift.kg, unit)} /></>}</span>
        {lift.change && <span className={`mt-1 max-w-[12ch] text-balance text-[15px] leading-snug ${lift.change === "up" ? "font-[650] text-hot" : "text-soft"}`}>{CHANGE[lift.change]}</span>}
      </div>
      <SmallRange sets={drawn([lift]).map((s) => ({ ...s, e: at }))} className="col-start-2 row-start-2 h-12 w-24 self-end justify-self-end" />
      {replace}
    </li>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return <p className="max-w-[66ch] text-hot">{children}</p>;
}

export interface PlanSceneProps {
  today: Today;
  unit: WeightUnit;
  /** The workout that comes next, by its place in the plan. */
  next: number;
  minutes: number;
  lengths: number[];
  usual: number;
  row: { name: string; last: string | null; lifts: Lift[] }[];
  /** The visitor's own zone in the browser, and the chosen one on the server. */
  zone?: string;
  /** What changes the workout or the length: a link on the page of a copy, a button for a visitor. Nothing means the next one or the usual one. */
  pick: (to: { workout?: number; minutes?: number }, look: { className: string; current: boolean }, children: React.ReactNode) => React.ReactNode;
  replace: (lift: Lift) => React.ReactNode;
  /** Stands beside "All workouts". */
  change: React.ReactNode;
  /** Stands under everything. */
  after?: React.ReactNode;
  /** What the page has to say before the exercises. */
  children?: React.ReactNode;
}

/** One workout of a gym plan with its weights, and the others under it. */
export function PlanScene({ today, unit, next, minutes, lengths, usual, row, zone, pick, replace, change, after, children }: PlanSceneProps) {
  const isNext = today.workout === next, chosen = isNext ? undefined : today.workout;
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: zone });
  const all = drawn(today.lifts), heaviest = Math.max(0, ...all.map((x) => x.kg ?? 0));

  return (
    <Scene
      title={today.name}
      under={`${isNext ? "Your next workout" : "Another workout of your plan"}, about ${today.minutes} minutes with the warm-up and the rests.`}
      action={
        <nav aria-label="Minutes" className="flex flex-wrap gap-2.5">
          {lengths.map((m) => <Fragment key={m}>{pick({ workout: chosen, minutes: m === usual ? undefined : m }, { className: `${minutes === m ? "btn" : "ghost"} small`, current: minutes === m }, `${m} min`)}</Fragment>)}
        </nav>
      }
      picture={<OneWorkout sets={all} state="plan" behind={row.flatMap((w, i) => (i === today.workout ? [] : [drawn(w.lifts)]))} value={heaviest ? weightText(heaviest, unit) : null} label={`${all.length} sets as mountains, from the first to the last.${heaviest ? ` The highest is ${weightText(heaviest, unit)}.` : ""}`} />}
    >
      <div className="mx-[4.2%] grid pt-5 max-lg:hidden" style={{ gridTemplateColumns: today.lifts.map((l) => `${l.sets}fr`).join(" ") }} aria-hidden="true">
        {today.lifts.map((l) => <span key={l.name} className="line-clamp-2 px-2 text-center leading-snug">{l.title.replace(/\s*\([^)]*\)\s*$/, "")}</span>)}
      </div>

      <div className="edge flex flex-col gap-5 pt-8 empty:hidden md:pt-12">
        {today.leftOut.length > 0 && <Notice>Not enough time for {today.leftOut.join(" and ")}. Your plan stays as it is.</Notice>}
        {children}
      </div>

      <Part title="Exercises">
        <ol className="rows max-w-[860px]">
          {today.lifts.map((l, i) => <LiftRow key={l.name} lift={l} at={i} unit={unit} day={(d) => `On ${date.format(new Date(`${d}T12:00:00Z`))}`} replace={replace(l)} />)}
        </ol>
      </Part>

      <Part title="All workouts" under="You do the next one whenever you go. There are no fixed days." action={change}>
        <ol className="rows max-w-[860px] pb-14">
          {row.map((w, i) => (
            <li key={w.name}>
              {pick({ workout: i === next ? undefined : i }, { className: `flex min-h-12 w-full items-center gap-5 py-3 text-left hover:underline hover:underline-offset-4 ${i === today.workout ? "font-[750]" : ""}`, current: i === today.workout }, <>
                <SmallRange sets={drawn(w.lifts).filter((s, j, all) => s.e !== all[j - 1]?.e)} className="h-11 w-20 shrink-0" />
                <span className="min-w-0 flex-1">{w.name}</span>
                <span className={`shrink-0 ${i === next ? "font-[650] text-hot" : "font-[450] text-soft"}`}>{i === next ? "Next" : w.last ? date.format(new Date(w.last)) : "Not done yet"}</span>
              </>)}
            </li>
          ))}
        </ol>
      </Part>
      {after}
    </Scene>
  );
}
