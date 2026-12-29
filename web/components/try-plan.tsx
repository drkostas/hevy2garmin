"use client";

import { useEffect, useState } from "react";
import { IntentLink } from "@/components/intent-link";
import { Part, Scene } from "@/components/look/scene";
import { PLAN_FORM, PlanForm } from "@/components/plan-form";
import { PlanReplace, type Replaced } from "@/components/plan-replace";
import { PlanScene } from "@/components/plan-scene";
import { MINUTES, type Answers } from "@/lib/gym-wishes";
import { ask, NO_ANSWER } from "@/lib/try-ask";
import { readFrom, type TryPlanned, type TryStart } from "@/lib/try-words";
import type { WeightUnit } from "@/lib/weight-units";

const README = "https://github.com/drkostas/hevy2garmin#readme";
const top = () => window.scrollTo({ top: 0 });

/**
 * A gym plan from the visitor's own workouts. The server keeps nothing, so this page holds the sealed workouts and
 * the sealed plan while it is open, and closing it ends both.
 */
export function TryPlan() {
  const [start, setStart] = useState<TryStart | null>(null);
  const [answers, setAnswers] = useState<{ a: Answers; unit: WeightUnit } | null>(null);
  const [made, setMade] = useState<TryPlanned | null>(null);
  const [asking, setAsking] = useState(true);
  const [at, setAt] = useState<{ workout?: number; minutes?: number }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ words: string; signIn: boolean } | null>(null);

  useEffect(() => {
    let here = true;
    ask<TryStart>("/api/try/plan")
      .then((d) => {
        if (!here) return;
        if (d.ok) setStart(d as TryStart & { ok: boolean });
        else setProblem({ words: d.error ?? NO_ANSWER, signIn: d.code === "hevy" });
      })
      .catch(() => here && setProblem({ words: NO_ANSWER, signIn: false }));
    return () => {
      here = false;
    };
  }, []);

  const back = <IntentLink href="/try" className="ghost">Back to the try-out</IntentLink>;

  if (problem || !start) {
    return (
      <Scene
        title={problem ? (problem.signIn ? "First sign in with Hevy" : "Your workouts did not arrive") : "Reading your workouts"}
        under={problem ? (problem.signIn ? "The plan comes from the workouts that you logged there." : problem.words) : "Hevy gives the last six months. This takes a few seconds."}
        action={problem ? (problem.signIn ? <IntentLink href="/try" className="btn">Go to the sign-in</IntentLink> : back) : undefined}
      />
    );
  }

  async function make(a: Answers, unit: WeightUnit): Promise<string | null> {
    setBusy(true);
    const d = await ask<TryPlanned>("/api/try/plan", { log: start!.log, unit, answers: a }).finally(() => setBusy(false));
    if (!d.ok || !d.view) {
      if (d.code === "hevy") setProblem({ words: d.error ?? NO_ANSWER, signIn: true });
      return d.error ?? NO_ANSWER;
    }
    setAnswers({ a, unit });
    setMade(d as TryPlanned & { ok: boolean });
    setAt({});
    setAsking(false);
    top();
    return null;
  }

  if (asking || !made || !answers) {
    return (
      <Scene
        title="Plan your gym workouts"
        under={readFrom(start.workouts)}
        action={
          <div className="flex flex-wrap items-center gap-2.5">
            <button type="submit" form={PLAN_FORM} disabled={busy} className="btn">{busy ? "Looking for the best week" : "Show me the plan"}</button>
            {made ? <button type="button" className="ghost" onClick={() => { setAsking(false); top(); }}>Keep my plan</button> : back}
          </div>
        }
      >
        <PlanForm start={answers?.a ?? start.start} unit={answers?.unit ?? "kg"} minutes={MINUTES} exercises={[...new Set([...start.exercises, ...(answers?.a.never ?? [])])]} visitor={make} />
      </Scene>
    );
  }

  const { view, plan } = made;
  const minutes = at.minutes ?? view.usual, days = view.days[minutes]!, today = days[at.workout ?? view.next]!;

  async function replace(from: string, choice?: { to: string; reason: string }): Promise<Replaced> {
    const d = await ask<TryPlanned & Replaced>("/api/try/plan/replace", { log: start!.log, plan, workout: today.workout, from, ...choice });
    if (d.ok && d.view && d.plan) setMade({ plan: d.plan, view: d.view });
    return d;
  }

  return (
    <PlanScene
      today={today}
      unit={answers.unit}
      next={view.next}
      minutes={minutes}
      lengths={view.lengths}
      usual={view.usual}
      row={days.map((d, i) => ({ name: d.name, last: view.last[i] ?? null, lifts: d.lifts }))}
      pick={(to, { className, current }, children) => (
        <button type="button" aria-pressed={current} className={`cursor-pointer ${className}`} onClick={() => { setAt(to); if (to.workout !== at.workout) top(); }}>{children}</button>
      )}
      replace={(l) => <PlanReplace key={l.name} workout={today.workout} name={l.name} title={l.title} visitor={(choice) => replace(l.name, choice)} />}
      change={<button type="button" className="ghost small" onClick={() => { setAsking(true); top(); }}>Change my plan</button>}
      after={
        <Part title="Take it to the gym">
          <p className="max-w-[66ch] text-soft">
            This page only reads your Hevy, so the plan ends when you close it. Your own copy of hevy2garmin is free. It keeps the plan, puts it in Hevy as routines and gives them the new weights after each workout.{" "}
            <a href={README} target="_blank" rel="noreferrer" className="link text-on">See how to start it</a>.
          </p>
          <p className="pb-14 pt-6">{back}</p>
        </Part>
      }
    >
      {today.lighter && (
        <div className="max-w-[66ch]">
          <h2 className="part text-hot">This is a lighter week</h2>
          <p className="mt-2">You trained five weeks without a break. Your weights stay the same, with about half of the sets. Stop at the number shown, also when you can do more.</p>
        </div>
      )}
    </PlanScene>
  );
}
