import { connection } from "next/server";
import { IntentLink } from "@/components/intent-link";
import { Scene } from "@/components/look/scene";
import { PlanButton } from "@/components/plan-button";
import { PlanForm } from "@/components/plan-form";
import { demoMode } from "@/lib/demo";
import { demoQuestions } from "@/lib/demo-plan";
import { loadQuestions, type Questions } from "@/lib/gym-plan";
import { MINUTES, partsOf, type Answers } from "@/lib/gym-wishes";
import type { Plan } from "@/lib/hevy-next";
import { weightFromKg } from "@/lib/weight-units";

function answersOf({ wishes, unit }: Questions): Answers {
  const step = (kg: number | undefined) => (kg === undefined ? null : Math.round(weightFromKg(kg, unit) * 100) / 100);
  return { workouts: wishes?.workouts ?? 3, minutes: wishes?.minutes ?? 45, parts: partsOf(wishes?.more), never: wishes?.never ?? [], barbell: step(wishes?.steps?.barbell), dumbbell: step(wishes?.steps?.dumbbell) };
}

function Draft({ draft, hasPlan }: { draft: Plan; hasPlan: boolean }) {
  return (
    <Scene
      title="Your new plan"
      under={`${draft.workouts.length} workouts${draft.wishes ? ` of up to ${draft.wishes.minutes} minutes` : ""}, one after the other. ${hasPlan ? "Your present plan stays until you take this one." : "It starts when you take it."}`}
      action={
        <div className="flex flex-wrap items-center gap-2.5">
          <PlanButton path="/api/plan/draft" method="PUT" to="/plan" className="btn" waiting="One moment">Take this plan</PlanButton>
          <IntentLink href="/plan/new?answers=1" className="ghost">Change the answers</IntentLink>
        </div>
      }
    >
      <div className="edge grid gap-x-16 gap-y-12 pb-16 pt-12 md:grid-cols-2">
        {draft.workouts.map((w, i) => (
          <section key={w.name} aria-label={w.name}>
            <h2 className="part">{i + 1}. {w.name}</h2>
            <ul className="rows mt-3">
              {w.lifts.map((l) => (
                <li key={l.name} className="flex items-baseline justify-between gap-6 py-2.5">
                  <span>{l.title}</span>
                  <span className="shrink-0 text-soft">{l.sets} × {l.reps[0]} to {l.reps[1]}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Scene>
  );
}

export default async function NewPlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const demo = demoMode();
  if (!demo) await connection();
  const again = (await searchParams).answers !== undefined, q = demo ? demoQuestions() : await loadQuestions();
  if (q.draft && !again) return <Draft draft={q.draft} hasPlan={q.hasPlan} />;
  return (
    <Scene title="Plan your gym workouts" under="Answer five questions. You see the plan first, and nothing changes in Hevy before you say so." action={q.hasPlan ? <IntentLink href="/plan" className="ghost">Keep my plan</IntentLink> : undefined}>
      {q.problem && <p className="edge max-w-[66ch] pt-8 text-hot">{q.problem === "reading" ? "Your older workouts are still being read, so a plan does not know all your exercises yet. Open this page again in a minute." : q.problem === "off" ? "Keeping your sets is turned off in the settings, so the plan knows none of your weights." : "Hevy did not give your workouts, so the plan may not know your last ones."}</p>}
      <PlanForm start={answersOf(q)} unit={q.unit} minutes={MINUTES} exercises={[...new Set([...q.exercises, ...(q.wishes?.never ?? [])])]} />
    </Scene>
  );
}
