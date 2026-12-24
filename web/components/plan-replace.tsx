"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";

interface Option { name: string; title: string }

const REASONS = [
  { value: "busy", label: "It is busy right now", effect: "Only this time" },
  { value: "missing", label: "My gym does not have it", effect: "Never plan it again" },
  { value: "disliked", label: "I do not like it", effect: "Never plan it again" },
];

const choice = "flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left text-sm text-text transition-colors hover:bg-surface-hover disabled:opacity-50";

/** Replaces one exercise in two steps: which one instead, and why. The planner asks for the reason and never guesses it. */
export function PlanReplace({ workout, name, title }: { workout: number; name: string; title: string }) {
  const router = useRouter();
  const [options, setOptions] = useState<Option[] | null>(null);
  const [to, setTo] = useState<Option | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath(path), body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; replacements?: Option[] };
      if (res.ok && d.ok) return d;
      setError(d.error ?? `Request failed (${res.status}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
    return null;
  }

  async function open() {
    const d = await call(`/api/plan/replacements?workout=${workout}&from=${encodeURIComponent(name)}`);
    if (d) setOptions(d.replacements ?? []);
  }

  async function save(reason: string) {
    if (!(await call("/api/plan/replace", { workout, from: name, to: to!.name, reason }))) return;
    close();
    router.refresh();
  }

  function close() {
    setOptions(null);
    setTo(null);
    setError(null);
  }

  return (
    <div className="mt-3">
      {!options && (
        <button type="button" onClick={open} disabled={busy} aria-label={`Replace ${title}`} className="min-h-11 rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover disabled:opacity-50">
          {busy ? "Looking…" : "Replace"}
        </button>
      )}
      {options && (
        <div className="rounded-lg border border-border bg-surface p-3">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-text">{to ? `Why ${to.title} and not ${title}?` : options.length ? "Which exercise instead?" : "No other exercise trains the same muscles here."}</p>
            <button type="button" onClick={close} className="min-h-11 px-2 text-sm text-text-muted hover:text-text">Cancel</button>
          </div>
          <div className="space-y-2">
            {!to && options.map((o) => (
              <button key={o.name} type="button" onClick={() => setTo(o)} className={choice}>{o.title}</button>
            ))}
            {to && REASONS.map((r) => (
              <button key={r.value} type="button" onClick={() => save(r.value)} disabled={busy} className={choice}>
                <span>{r.label}</span>
                <span className="text-xs text-text-muted">{r.effect}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
