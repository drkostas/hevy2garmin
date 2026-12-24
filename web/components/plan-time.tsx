"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(body: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/plan/time"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) setError(d.error ?? `Request failed (${res.status}).`);
      router.refresh();
    } catch {
      setError("The page did not answer. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save };
}

/** The time that the user has for the next workout. The choice counts for one workout, in Hevy too. */
export function PlanTime({ chosen, options }: { chosen: number | null; options: number[] }) {
  const { busy, error, save } = useSave();
  const chip = (active: boolean) => `inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-50 ${active ? "border-teal bg-teal/15 text-teal" : "border-border text-text-secondary hover:bg-surface-hover"}`;
  return (
    <div className="mb-4">
      <p id="plan-time" className="mb-2 text-sm font-medium text-text">How much time do you have?</p>
      <div role="group" aria-labelledby="plan-time" className="flex flex-wrap gap-2">
        {[null, ...options].map((m) => <button key={m ?? "plan"} type="button" disabled={busy} aria-pressed={chosen === m} onClick={() => save({ minutes: m })} className={chip(chosen === m)}>{m === null ? "As planned" : `${m} min`}</button>)}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

export function PlanRestore() {
  const { busy, error, save } = useSave();
  return <><button type="button" disabled={busy} onClick={() => save({ restore: true })} className="font-semibold underline disabled:opacity-50">Put it back</button>{error && <span role="alert"> {error}</span>}</>;
}
