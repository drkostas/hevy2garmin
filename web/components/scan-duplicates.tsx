"use client";

import { useState } from "react";
import { ActionRow } from "@/components/action-row";
import { withBasePath } from "@/lib/base-path";

/** Looks for workouts that stand on Garmin twice. /api/scan-duplicates reports and never deletes. */
export function ScanDuplicates() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function scan() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(withBasePath("/api/scan-duplicates"), { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; count?: number; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      const n = d.count ?? 0;
      setResult(n === 0 ? "No workout is there twice." : `${n === 1 ? "One workout" : `${n} workouts`} may be there twice. Garmin Connect shows both activities.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ActionRow
      title="Look for duplicates"
      said={result}
      wrong={error}
      buttons={
        <button type="button" onClick={scan} disabled={busy} className="ghost">
          {busy ? "Looking" : "Look"}
        </button>
      }
    >
      Checks whether a workout of the last weeks is on Garmin twice, once from here and once from the watch. It deletes nothing.
    </ActionRow>
  );
}
