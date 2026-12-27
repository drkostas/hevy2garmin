"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionRow } from "@/components/action-row";
import { withBasePath } from "@/lib/base-path";

/**
 * Forgets which workouts are on Garmin, so every one can be sent again. It clears the rows of
 * `synced_workouts` and deletes nothing on Garmin. One more press confirms it.
 */
export function DangerZone({ syncedCount }: { syncedCount: number }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);

  async function unsyncAll() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/unsync-all"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "RESET" }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; count?: number; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      setDone(d.count ?? 0);
      setConfirming(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ActionRow
      title="Unsync all workouts"
      alarm
      said={done !== null && `hevy2garmin forgot ${done} ${done === 1 ? "workout" : "workouts"}.`}
      wrong={error}
      buttons={
        confirming ? (
          <>
            <button type="button" onClick={unsyncAll} disabled={busy} className="btn alarm">
              {busy ? "Forgetting" : `Forget all ${syncedCount}`}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="ghost">
              Keep them
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} disabled={busy || syncedCount === 0} title={syncedCount === 0 ? "Nothing is synced yet" : undefined} className="ghost alarm">
            Unsync all
          </button>
        )
      }
    >
      hevy2garmin forgets that {syncedCount === 1 ? "one workout is" : `${syncedCount} workouts are`} on Garmin, so a sync can send every workout again. The activities on Garmin stay there, so a workout can stand on Garmin twice after it.
    </ActionRow>
  );
}
