"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { withBasePath } from "@/lib/base-path";

interface Option { name: string; title: string }
export interface Replaced { ok?: boolean; error?: string; replacements?: Option[] }

const REASONS = [
  { value: "busy", label: "It is busy right now", effect: "Only this time" },
  { value: "missing", label: "My gym does not have it", effect: "Never plan it again" },
  { value: "disliked", label: "I do not like it", effect: "Never plan it again" },
];

const choice = "flex min-h-12 w-full cursor-pointer items-center justify-between gap-4 py-3 text-left font-[650] hover:underline hover:underline-offset-4 disabled:opacity-55";

/** Replaces one exercise in two steps: which one instead, and why. The planner asks for the reason and never guesses it.
 * `visitor` takes both steps on the demo site, where no plan is stored: without a choice it gives the exercises to choose from. */
export function PlanReplace({ workout, name, title, visitor }: { workout: number; name: string; title: string; visitor?: (choice?: { to: string; reason: string }) => Promise<Replaced> }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<Option[] | null>(null);
  const [to, setTo] = useState<Option | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fetched(path: string, body?: unknown): Promise<Replaced> {
    const res = await fetch(withBasePath(path), body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
    const d = (await res.json().catch(() => ({}))) as Replaced;
    return res.ok && d.ok ? d : { error: d.error ?? `Request failed (${res.status}).` };
  }

  async function call(ask: () => Promise<Replaced>) {
    setBusy(true);
    setError(null);
    try {
      const d = await ask();
      if (d.ok) return d;
      setError(d.error ?? "This did not work. Try again.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
    return null;
  }

  async function open() {
    const d = await call(() => visitor?.() ?? fetched(`/api/plan/replacements?workout=${workout}&from=${encodeURIComponent(name)}`));
    if (!d) return;
    setOptions(d.replacements ?? []);
    box.current?.showModal();
  }

  async function save(reason: string) {
    if (!(await call(() => visitor?.({ to: to!.name, reason }) ?? fetched("/api/plan/replace", { workout, from: name, to: to!.name, reason })))) return;
    close();
    if (!visitor) router.refresh();
  }

  const close = () => box.current?.close();

  function reset() {
    setOptions(null);
    setTo(null);
    setError(null);
  }

  const problem = error && <p role="alert" className="mt-3 text-alarm">{error}</p>;

  return (
    <div>
      <button type="button" onClick={open} disabled={busy} aria-label={`Replace ${title}`} className="ghost small">{busy && !options ? "Looking…" : "Replace"}</button>
      {!options && problem}
      <dialog ref={box} className="sheet" aria-label={`Replace ${title}`} onClose={reset} onClick={(e) => e.target === e.currentTarget && close()}>
        <h2 className="part">{to ? `Why ${to.title} and not ${title}?` : options?.length ? `Which exercise instead of ${title}?` : "No other exercise trains the same muscles here."}</h2>
        <div className="rows mt-4">
          {!to && options?.map((o) => <button key={o.name} type="button" onClick={() => setTo(o)} className={choice}>{o.title}</button>)}
          {to && REASONS.map((r) => (
            <button key={r.value} type="button" onClick={() => save(r.value)} disabled={busy} className={choice}>
              <span>{r.label}</span>
              <span className="shrink-0 font-[450] text-soft">{r.effect}</span>
            </button>
          ))}
        </div>
        {options && problem}
        <button type="button" onClick={close} className="ghost small mt-6">Cancel</button>
      </dialog>
    </div>
  );
}
