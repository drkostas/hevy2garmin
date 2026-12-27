import { after, connection } from "next/server";
import { IntentLink } from "@/components/intent-link";
import { OneWorkout, Value } from "@/components/look/pictures";
import { Nothing, Part, Scene } from "@/components/look/scene";
import { PlanLighter } from "@/components/plan-lighter";
import { PlanReplace } from "@/components/plan-replace";
import { PlanRestore } from "@/components/plan-restore";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { loadDisplayZone } from "@/lib/display-time";
import { loadPlan, pushNext, type PlanView } from "@/lib/gym-plan";
import { LENGTHS, USUAL } from "@/lib/hevy-next";
import { untilText } from "@/lib/sport-sessions";
import type { DrawnSet } from "@/lib/look/mountains";

type Lift = PlanView["today"]["lifts"][number];

const kg = (x: number) => `${Math.round(x * 10) / 10} kg`;
const PROBLEM = { refused: "Hevy refused the key", silent: "Hevy did not answer", reading: "Your older workouts are still being read", off: "Keeping your sets is turned off in the settings" } as const;
const CHANGE = { up: "More than last time", same: "Same as last time", down: "Less than last time", pause: "Same, after a long pause" } as const;

const href = (workout: number | undefined, minutes: number | undefined) => {
  const q = new URLSearchParams({ ...(workout === undefined ? {} : { workout: String(workout) }), ...(minutes === undefined ? {} : { minutes: String(minutes) }) }).toString();
  return q ? `/plan?${q}` : "/plan";
};

/** "66 kg × 12, 12, 11" when the weight stays the same, and otherwise each set with its weight. A line never ends inside one. */
const sets = (all: { kg: number; reps: number }[]) => {
  const same = new Set(all.map((s) => s.kg)).size === 1;
  const words = same ? [`${kg(all[0]!.kg)} × ${all.map((s) => s.reps).join(", ")}`] : all.map((s) => `${kg(s.kg)} × ${s.reps}`);
  return words.map((w) => w.replaceAll(" ", "\u00a0")).join(", ");
};

/** The sets as mountains. A set without a weight of its own takes its repetitions. */
const drawn = (lifts: Lift[]): DrawnSet[] => lifts.flatMap((l, e) => Array.from({ length: l.sets }, () => ({ e, kg: l.kg ?? null, reps: l.reps[1], secs: null })));

function LiftRow({ lift, workout, day }: { lift: Lift; workout: number; day: (d: string) => string }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-8 gap-y-3 py-5">
      <div className="min-w-0">
        <h3 className="text-[19px] leading-snug">{lift.title}</h3>
        <p className="mt-1">{lift.sets} {lift.sets === 1 ? "set" : "sets"} of {lift.reps[0]}{lift.reps[1] > lift.reps[0] && ` to ${lift.reps[1]}`}, rest {lift.rest} s</p>
        {lift.until && <p className="font-[650]">{lift.until} or more in each set, then more weight</p>}
        {lift.warmupSets.length > 0 && <p className="text-soft">Warm-up {sets(lift.warmupSets)}</p>}
        {lift.last && <p className="text-soft">{day(lift.last.date)} you did {sets(lift.last.sets)}</p>}
      </div>
      <div className="flex flex-col items-end text-right">
        <span className={lift.kg === undefined ? "font-[650]" : "big text-[28px]"}>{lift.kg === undefined ? "Your choice" : <>{lift.next && <span className="block text-[16px] font-[450] tracking-normal">Above</span>}<Value text={kg(lift.kg)} /></>}</span>
        {lift.change && <span className={`mt-1 max-w-[12ch] text-balance text-[15px] leading-snug ${lift.change === "up" ? "font-[650] text-hot" : "text-soft"}`}>{CHANGE[lift.change]}</span>}
      </div>
      <PlanReplace key={lift.name} workout={workout} name={lift.name} title={lift.title} />
    </li>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="max-w-[66ch] text-hot">{children}</p>;
}

const NoPlan = () => <Scene title="Plan"><div className="edge pt-10"><Nothing>There is no gym plan yet.</Nothing></div></Scene>;

const whole = (x: string | string[] | undefined, low: number, high: number) => { const n = Number(x); return typeof x === "string" && Number.isInteger(n) && n >= low && n <= high ? n : undefined; };

export default async function PlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (demoMode()) return <NoPlan />;
  await connection();
  const q = await searchParams, asked = whole(q.workout, 0, 20), minutes = whole(q.minutes, 15, 180);
  const [view, zone] = await Promise.all([loadPlan({ minutes, workout: asked }), loadDisplayZone(getDb())]);
  if (!view) return <NoPlan />;
  after(pushNext); // a workout that was logged since the last time changes the routines in Hevy
  const { today } = view, isNext = today.workout === view.next;
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: zone });
  const all = drawn(today.lifts), heaviest = Math.max(0, ...all.map((x) => x.kg ?? 0));

  return (
    <Scene
      title={today.name}
      under={`${isNext ? "Your next workout" : "Another workout of your plan"}, about ${today.minutes} minutes with the warm-up and the rests.`}
      action={
        <nav aria-label="Minutes" className="flex flex-wrap gap-2.5">
          {LENGTHS.map((m) => <IntentLink key={m} href={href(asked, m === USUAL ? undefined : m)} aria-current={view.minutes === m ? "true" : undefined} className={`${view.minutes === m ? "btn" : "ghost"} small`}>{m} min</IntentLink>)}
        </nav>
      }
      picture={<OneWorkout sets={all} state="next" value={heaviest ? kg(heaviest) : null} label={`${all.length} sets as mountains, from the first to the last.${heaviest ? ` The highest is ${kg(heaviest)}.` : ""}`} />}
    >
      <div className="mx-[4.2%] grid pt-5 max-lg:hidden" style={{ gridTemplateColumns: today.lifts.map((l) => `${l.sets}fr`).join(" ") }} aria-hidden="true">
        {today.lifts.map((l) => <span key={l.name} className="line-clamp-2 px-2 text-center leading-snug">{l.title.replace(/\s*\([^)]*\)\s*$/, "")}</span>)}
      </div>

      <div className="edge flex flex-col gap-5 pt-8 empty:hidden md:pt-12">
        {view.problem && <Notice>{PROBLEM[view.problem]}, so {view.logAt ? `the weights come from what it had on ${date.format(new Date(view.logAt))}` : "there are no weights yet"}.</Notice>}
        {view.hevy?.failed && <Notice>Hevy did not take the newest weights yet. The page tries again by itself.</Notice>}
        {view.hevy && view.hevy.gone.length > 0 && <Notice>You deleted {view.hevy.gone.join(", ")} in Hevy, so that stays deleted. <PlanRestore /></Notice>}
        {today.leftOut.length > 0 && <Notice>Not enough time for {today.leftOut.join(" and ")}. Your plan stays as it is.</Notice>}
        {view.noSports && <Notice>Your runs could not be read, so the plan does not know about them now.</Notice>}
        {view.moved && isNext && (
          <div className="max-w-[66ch]">
            <h2 className="part text-hot">Your legs can wait</h2>
            <p className="mt-2">You {view.moved.did} for {view.moved.minutes} minutes on {date.format(new Date(view.moved.at))}. Legs are weaker in the hours after that, so another workout comes first until {untilText(view.moved.until, zone)}. <IntentLink href={href(view.moved.legs, minutes)} className="link font-[650]">Train the legs anyway</IntentLink></p>
          </div>
        )}
        {today.lighter && (
          <div className="max-w-[66ch]">
            <h2 className="part text-hot">{today.lighter.skipped ? "You train as usual this week" : `Lighter week until ${date.format(new Date(today.lighter.last))}`}</h2>
            <p className="mt-2">You trained five weeks without a break.{today.lighter.skipped ? " " : " Your weights stay the same, with about half of the sets. Stop at the number shown, also when you can do more. "}<PlanLighter from={today.lighter.from} take={today.lighter.skipped} /></p>
          </div>
        )}
        {view.hevy && view.hevy.ready.length > 0 && (
          <div>
            <h2 className="part">Pick one in Hevy and start</h2>
            <ul className="mt-2 flex flex-wrap gap-x-8 gap-y-1">{view.hevy.ready.map((t) => <li key={t} className="whitespace-nowrap">{t}</li>)}</ul>
          </div>
        )}
      </div>

      <Part title="Exercises">
        <ol className="rows max-w-[860px]">
          {today.lifts.map((l) => <LiftRow key={l.name} lift={l} workout={today.workout} day={(d) => `On ${date.format(new Date(`${d}T12:00:00Z`))}`} />)}
        </ol>
      </Part>

      <Part title="All workouts" under="You do the next one whenever you go. There are no fixed days.">
        <ol className="rows max-w-[860px] pb-14">
          {view.row.map((w, i) => (
            <li key={w.name}>
              <IntentLink href={href(i === view.next ? undefined : i, undefined)} aria-current={i === today.workout ? "true" : undefined} className={`flex min-h-12 items-center justify-between gap-6 py-3 hover:underline hover:underline-offset-4 ${i === today.workout ? "font-[750]" : ""}`}>
                <span>{w.name}</span>
                <span className={`shrink-0 ${i === view.next ? "font-[650] text-hot" : "font-[450] text-soft"}`}>{i === view.next ? "Next" : w.last ? date.format(new Date(w.last)) : "Not done yet"}</span>
              </IntentLink>
            </li>
          ))}
        </ol>
      </Part>
    </Scene>
  );
}
