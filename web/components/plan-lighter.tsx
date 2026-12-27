"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";

/** Lets the user train as usual in a lighter week, or take it after all. */
export function PlanLighter({ from, take }: { from: string; take: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/plan/lighter"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from, take }) });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) setError(d.error ?? `Request failed (${res.status}).`);
      router.refresh();
    } catch {
      setError("The page did not answer. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <><button type="button" disabled={busy} onClick={save} className="link cursor-pointer font-[650] disabled:opacity-55">{take ? "Take the lighter week" : "Train as usual"}</button>{error && <span role="alert" className="text-alarm"> {error}</span>}</>;
}
