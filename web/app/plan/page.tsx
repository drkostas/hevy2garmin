import { after, connection } from "next/server";
import { IntentLink } from "@/components/intent-link";
import { PlanLighter } from "@/components/plan-lighter";
import { PlanReplace } from "@/components/plan-replace";
import { PlanRestore } from "@/components/plan-restore";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { loadDisplayZone } from "@/lib/display-time";
import { loadPlan, pushNext, type PlanView } from "@/lib/gym-plan";
import { LENGTHS, USUAL } from "@/lib/hevy-next";

type Lift = PlanView["today"]["lifts"][number];

const kg = (x: number) => `${Math.round(x * 10) / 10} kg`;
const PROBLEM = { refused: "Hevy refused the key", silent: "Hevy did not answer", reading: "Your older workouts are still being read", off: "Keeping your sets is turned off in the settings" } as const;
const CHANGE = { up: "More than last time", same: "Same as last time", down: "Less than last time", pause: "Same, after a long pause" } as const;

const href = (workout: number | undefined, minutes: number | undefined) => {
  const q = new URLSearchParams({ ...(workout === undefined ? {} : { workout: String(workout) }), ...(minutes === undefined ? {} : { minutes: String(minutes) }) }).toString();
  return q ? `/plan?${q}` : "/plan";
};

/** "66 kg × 12, 12, 11" when the weight stays the same, and otherwise each set with its weight. */
const sets = (all: { kg: number; reps: number }[]) => (new Set(all.map((s) => s.kg)).size === 1 ? `${kg(all[0]!.kg)} × ${all.map((s) => s.reps).join(", ")}` : all.map((s) => `${kg(s.kg)} × ${s.reps}`).join(", "));

function LiftCard({ lift, workout, day }: { lift: Lift; workout: number; day: (d: string) => string }) {
  return (
    <li className="rounded-xl border border-border bg-surface-elevated p-4">
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-base font-semibold text-text">{lift.title}</h2>
        <div className="shrink-0 text-right">
          <div className="text-xl font-bold tabular-nums text-text">{lift.kg === undefined ? "Your choice" : lift.next ? `Above ${kg(lift.kg)}` : kg(lift.kg)}</div>
          {lift.change && <div className={`text-xs ${lift.change === "up" ? "text-teal" : "text-text-muted"}`}>{lift.change === "up" ? "▲ " : ""}{CHANGE[lift.change]}</div>}
        </div>
      </div>
      <p className="mt-1 text-sm text-text-secondary">{lift.sets} {lift.sets === 1 ? "set" : "sets"} of {lift.reps[0]}{lift.reps[1] > lift.reps[0] && ` to ${lift.reps[1]}`}, rest {lift.rest} s</p>
      {lift.until && <p className="mt-1 text-sm text-teal">{lift.until} or more in each set, then more weight</p>}
      {lift.warmupSets.length > 0 && <p className="mt-1 text-sm text-text-muted">Warm-up {sets(lift.warmupSets)}</p>}
      {lift.last && <p className="mt-1 text-sm text-text-muted">{day(lift.last.date)} you did {sets(lift.last.sets)}</p>}
      <PlanReplace key={lift.name} workout={workout} name={lift.name} title={lift.title} />
    </li>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 rounded-lg border border-warm/40 bg-warm/10 p-4 text-sm text-warm">{children}</div>;
}

function NoPlan() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 md:px-6">
      <h1 className="text-2xl font-bold text-text">Plan</h1>
      <div className="mt-6 rounded-lg border border-border bg-surface p-8 text-center text-sm text-text-secondary">There is no gym plan yet.</div>
    </main>
  );
}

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
  const chip = (active: boolean) => `inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors ${active ? "border-teal bg-teal/15 text-teal" : "border-border text-text-secondary hover:bg-surface-hover"}`;

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 md:px-6">
      <header className="mb-4">
        <p className="text-sm text-text-muted">{isNext ? "Your next workout" : "Another workout of your plan"}</p>
        <h1 className="text-2xl font-bold text-text">{today.name}</h1>
        <p className="mt-1 text-sm text-text-secondary">About {today.minutes} minutes with the warm-up and the rests</p>
      </header>

      {view.problem && <Notice>{PROBLEM[view.problem]}, so {view.logAt ? `the weights come from what it had on ${date.format(new Date(view.logAt))}` : "there are no weights yet"}.</Notice>}

      {view.hevy && view.hevy.ready.length > 0 && <p className="mb-4 text-sm text-text-secondary">Pick one in Hevy and start: {view.hevy.ready.map((t, i) => <span key={t}>{i > 0 && ", "}<strong className="whitespace-nowrap text-text">{t}</strong></span>)}.</p>}
      {view.hevy?.failed && <Notice>Hevy did not take the newest weights yet. The page tries again by itself.</Notice>}
      {view.hevy && view.hevy.gone.length > 0 && <Notice>You deleted {view.hevy.gone.join(", ")} in Hevy, so that stays deleted. <PlanRestore /></Notice>}

      {today.lighter && (
        <div className="mb-4 rounded-lg border border-teal/40 bg-teal/10 p-4 text-sm text-text-secondary">
          <p className="font-semibold text-text">{today.lighter.skipped ? "You train as usual this week" : `Lighter week until ${date.format(new Date(today.lighter.last))}`}</p>
          <p className="mt-1">You trained five weeks without a break.{today.lighter.skipped ? " " : " Your weights stay the same, with about half of the sets. Stop at the number shown, also when you can do more. "}<PlanLighter from={today.lighter.from} take={today.lighter.skipped} /></p>
        </div>
      )}

      <nav aria-label="Minutes" className="mb-4 flex flex-wrap gap-2">
        {LENGTHS.map((m) => <IntentLink key={m} href={href(asked, m === USUAL ? undefined : m)} className={chip(view.minutes === m)}>{m} min</IntentLink>)}
      </nav>
      {today.leftOut.length > 0 && <Notice>Not enough time for {today.leftOut.join(" and ")}. Your plan stays as it is.</Notice>}

      <ol className="space-y-3">
        {today.lifts.map((l) => <LiftCard key={l.name} lift={l} workout={today.workout} day={(d) => `On ${date.format(new Date(`${d}T12:00:00Z`))}`} />)}
      </ol>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-text">All workouts</h2>
        <p className="mb-3 mt-1 text-sm text-text-secondary">You do the next one whenever you go. There are no fixed days.</p>
        <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-elevated">
          {view.row.map((w, i) => (
            <li key={w.name}>
              <IntentLink href={href(i === view.next ? undefined : i, undefined)} className={`flex min-h-12 items-center justify-between gap-4 px-4 py-2 text-sm hover:bg-surface-hover ${i === today.workout ? "font-semibold text-text" : "text-text-secondary"}`}>
                <span>{i + 1}. {w.name}</span>
                <span className="shrink-0 text-xs font-normal text-text-muted">{i === view.next ? "Next" : w.last ? date.format(new Date(w.last)) : "Not done yet"}</span>
              </IntentLink>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
