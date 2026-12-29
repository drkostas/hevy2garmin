"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Part } from "@/components/look/scene";
import { withBasePath } from "@/lib/base-path";
import { MOST_PARTS, PARTS, STEPS, WORKOUTS, type Answers } from "@/lib/gym-wishes";
import type { WeightUnit } from "@/lib/weight-units";

/** Answers beside each other. The chosen ones are filled. */
function Choices<T extends string | number>({ name, all, chosen, press, word = String, full }: { name: string; all: readonly T[]; chosen: readonly T[]; press: (x: T) => void; word?: (x: T) => string; /** No more can be added. */ full?: boolean }) {
  return (
    <div role="group" aria-label={name} className="flex flex-wrap gap-2.5">
      {all.map((x) => {
        const on = chosen.includes(x);
        return <button key={x} type="button" aria-pressed={on} disabled={full && !on} onClick={() => press(x)} className={`${on ? "btn" : "ghost"} small`}>{word(x)}</button>;
      })}
    </div>
  );
}

function Step({ label, offered, unit, value, set }: { label: string; offered: number[]; unit: WeightUnit; value: number | null; set: (x: number | null) => void }) {
  return (
    <label className="flex min-h-[52px] items-center justify-between gap-4 py-1.5">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(e) => set(e.target.value ? Number(e.target.value) : null)} className="cell shrink-0">
        <option value="">I do not know</option>
        {offered.map((x) => <option key={x} value={x}>{x} {unit}</option>)}
      </select>
    </label>
  );
}

const swap = <T,>(all: T[], x: T) => (all.includes(x) ? all.filter((y) => y !== x) : [...all, x]);

/** A button anywhere on the page can send the answers with `form={PLAN_FORM}`. */
export const PLAN_FORM = "plan-questions";
const UNITS: Record<WeightUnit, string> = { kg: "Kilograms", lb: "Pounds" };

/**
 * The questions before a gym plan. The plan comes back as a draft, so nothing changes before the user takes it.
 * A visitor of the demo site has no settings, so `visitor` also asks for the unit and takes the answers. It gives what went wrong.
 */
export function PlanForm({ start, unit: first, minutes, exercises, visitor }: { start: Answers; unit: WeightUnit; minutes: number[]; exercises: string[]; visitor?: (a: Answers, unit: WeightUnit) => Promise<string | null> }) {
  const router = useRouter();
  const [a, setA] = useState(start);
  const [unit, setUnit] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (change: Partial<Answers>) => setA((old) => ({ ...old, ...change }));

  async function make(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (visitor) return setError(await visitor(a, unit));
      const res = await fetch(withBasePath("/api/plan/draft"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(a) });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) return setError(d.error ?? `Request failed (${res.status}).`);
      router.push("/plan/new");
      router.refresh();
    } catch {
      setError("The page did not answer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form id={PLAN_FORM} onSubmit={make} className="pb-14">
      <Part title="How many workouts in a normal week?" under="There are no fixed days. You do the next one whenever you go, and a week with fewer is no problem.">
        <Choices name="Workouts in a week" all={WORKOUTS} chosen={[a.workouts]} press={(workouts) => set({ workouts })} />
      </Part>
      <Part title="How long is a usual workout?" under="With the warm-up and the rests. On the day you can still choose a shorter or a longer one.">
        <Choices name="Minutes" all={minutes} chosen={[a.minutes]} press={(m) => set({ minutes: m })} word={(m) => `${m} min`} />
      </Part>
      <Part title="What do you want to train more?" under={`Up to ${MOST_PARTS}. Leave it empty to train everything alike.`}>
        <Choices name="Parts of the body" all={PARTS.map((p) => p.name)} chosen={a.parts} press={(p) => set({ parts: swap(a.parts, p) })} full={a.parts.length >= MOST_PARTS} />
      </Part>
      {exercises.length > 0 && (
        <Part title="Which exercises do you not want?" under="These are from your last workouts. The plan prefers the ones that you do often.">
          <Choices name="Exercises that you do not want" all={exercises} chosen={a.never} press={(n) => set({ never: swap(a.never, n) })} />
        </Part>
      )}
      {visitor && (
        <Part title="Which weights do you use?">
          <Choices name="Unit of the weights" all={["kg", "lb"] as const} chosen={[unit]} press={(u) => { if (u !== unit) { setUnit(u); set({ barbell: null, dumbbell: null }); } }} word={(u) => UNITS[u]} />
        </Part>
      )}
      <Part title="What are the smallest steps in your gym?" under="The plan then never asks for a weight that is not there. For machines it uses the weights that you have logged.">
        <div className="rows max-w-[560px]">
          <Step label="Between two weights on the bar" offered={STEPS[unit].barbell} unit={unit} value={a.barbell} set={(barbell) => set({ barbell })} />
          <Step label="Between two dumbbells" offered={STEPS[unit].dumbbell} unit={unit} value={a.dumbbell} set={(dumbbell) => set({ dumbbell })} />
        </div>
      </Part>
      <div className="edge pt-12">
        <button type="submit" disabled={busy} className="btn max-sm:w-full">{busy ? "Looking for the best week" : "Show me the plan"}</button>
        {busy && <p role="status" className="mt-3 text-soft">This takes up to a minute.</p>}
        {error && <p role="alert" className="mt-3 text-alarm">{error}</p>}
      </div>
    </form>
  );
}
