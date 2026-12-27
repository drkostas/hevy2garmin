"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";

/** Creates the routines again that the user deleted in Hevy. */
export function PlanRestore() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function restore() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/plan/restore"), { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) setError(d.error ?? `Request failed (${res.status}).`);
      router.refresh();
    } catch {
      setError("The page did not answer. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <><button type="button" disabled={busy} onClick={restore} className="link cursor-pointer font-[650] disabled:opacity-55">Put back</button>{error && <span role="alert" className="text-alarm"> {error}</span>}</>;
}
