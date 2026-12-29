import { redirect } from "next/navigation";
import { after, connection } from "next/server";
import { IntentLink } from "@/components/intent-link";
import { PlanButton } from "@/components/plan-button";
import { PlanReplace } from "@/components/plan-replace";
import { Notice, PlanScene } from "@/components/plan-scene";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoPlan } from "@/lib/demo-plan";
import { loadDisplayZone } from "@/lib/display-time";
import { loadPlan, pushNext } from "@/lib/gym-plan";
import { untilText } from "@/lib/sport-sessions";

const PROBLEM = { refused: "Hevy refused the key", silent: "Hevy did not answer", reading: "Your older workouts are still being read", off: "Keeping your sets is turned off in the settings" } as const;
const href = (workout: number | undefined, minutes: number | undefined) => {
  const q = new URLSearchParams({ ...(workout === undefined ? {} : { workout: String(workout) }), ...(minutes === undefined ? {} : { minutes: String(minutes) }) }).toString();
  return q ? `/plan?${q}` : "/plan";
};

const whole = (x: string | string[] | undefined, low: number, high: number) => { const n = Number(x); return typeof x === "string" && Number.isInteger(n) && n >= low && n <= high ? n : undefined; };

export default async function PlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const demo = demoMode();
  if (!demo) await connection();
  const q = await searchParams, asked = whole(q.workout, 0, 20), minutes = whole(q.minutes, 15, 180);
  const [view, zone] = demo ? [demoPlan({ minutes, workout: asked }), undefined] : await Promise.all([loadPlan({ minutes, workout: asked }), loadDisplayZone(getDb())]);
  if (!view) redirect("/plan/new");
  if (!demo) after(() => pushNext()); // a workout that was logged since the last time changes the routines in Hevy
  const { today } = view, isNext = today.workout === view.next;
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: zone });

  return (
    <PlanScene
      {...view}
      zone={zone}
      pick={(to, { className, current }, children) => <IntentLink href={href(to.workout, to.minutes)} aria-current={current ? "true" : undefined} className={className}>{children}</IntentLink>}
      replace={(l) => <PlanReplace key={l.name} workout={today.workout} name={l.name} title={l.title} />}
      change={<IntentLink href="/plan/new" className="ghost small">Change my plan</IntentLink>}
    >
      {view.problem && <Notice>{PROBLEM[view.problem]}, so {view.logAt ? `the weights come from what it had on ${date.format(new Date(view.logAt))}` : "there are no weights yet"}.</Notice>}
      {view.hevy?.failed && <Notice>Hevy did not take the newest weights yet. The page tries again by itself.</Notice>}
      {view.hevy && view.hevy.gone.length > 0 && <Notice>You deleted {view.hevy.gone.join(", ")} in Hevy, so that stays deleted. <PlanButton path="/api/plan/restore">Put back</PlanButton></Notice>}
      {view.hevy && view.hevy.old.length > 0 && <Notice>{view.hevy.old.join(", ")} in Hevy {view.hevy.old.length === 1 ? "is" : "are"} from your last plan. You can delete {view.hevy.old.length === 1 ? "it" : "them"} there.</Notice>}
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
          <p className="mt-2">You trained five weeks without a break.{today.lighter.skipped ? " " : " Your weights stay the same, with about half of the sets. Stop at the number shown, also when you can do more. "}<PlanButton path="/api/plan/lighter" body={{ from: today.lighter.from, take: today.lighter.skipped }}>{today.lighter.skipped ? "Take the lighter week" : "Train as usual"}</PlanButton></p>
        </div>
      )}
      {view.hevy && view.hevy.ready.length > 0 && (
        <div>
          <h2 className="part">Pick one in Hevy and start</h2>
          <ul className="mt-2 flex flex-wrap gap-x-8 gap-y-1">{view.hevy.ready.map((t) => <li key={t} className="whitespace-nowrap">{t}</li>)}</ul>
        </div>
      )}
      {!view.hevy && (
        <div className="max-w-[66ch]">
          <h2 className="part">Do this workout in Hevy</h2>
          <p className="mt-2 mb-4">Your Hevy gets a routine for each kind of workout, in three lengths. They get the new weights after you train, at the latest when you open this page. Your own routines and your workouts stay as they are.</p>
          <PlanButton path="/api/plan/hevy" body={{ on: true }} className="btn max-sm:w-full" waiting="Writing to Hevy">Put the routines in Hevy</PlanButton>
        </div>
      )}
    </PlanScene>
  );
}
