"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";

/**
 * Takes the key of Hevy's API. /api/connect-hevy tries it with a read and keeps it only when it
 * works. The key never comes back to the browser.
 */
export function ConnectHevy({ connected }: { connected: boolean }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOkMsg(null);
    const trimmed = key.trim();
    if (!trimmed) {
      setError("Paste your key first.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(withBasePath("/api/connect-hevy"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: trimmed }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; valid?: boolean; workout_count?: number; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      setKey("");
      setOkMsg(`Hevy is connected, with ${d.workout_count === 1 ? "one workout" : `${d.workout_count ?? 0} workouts`}.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block">
          {connected ? "A new key replaces the one that is saved." : "Your key is in the Hevy app under Settings, then API. Hevy gives one to people with Hevy Pro."}
        </span>
        <input type="password" autoComplete="off" autoFocus value={key} onChange={(e) => setKey(e.target.value)} placeholder="Hevy API key" className="field" />
      </label>
      <button type="submit" disabled={busy} className="btn w-full">
        {busy ? "Trying the key" : "Save the key"}
      </button>
      {okMsg && <p role="status">{okMsg}</p>}
      {error && (
        <p role="alert" className="font-[650] text-alarm">
          {error}
        </p>
      )}
    </form>
  );
}
