"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionRow } from "@/components/action-row";
import { withBasePath } from "@/lib/base-path";

/** Ends every session on every device (POST /api/logout-all), this one too. */
export function SessionsCard() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOutAll() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/logout-all"), { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      router.push("/login");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ActionRow
      title="Sign out everywhere"
      wrong={error}
      buttons={
        confirming ? (
          <>
            <button type="button" onClick={signOutAll} disabled={busy} className="btn">
              {busy ? "Signing out" : "Sign out all devices"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="ghost">
              Stay signed in
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="ghost">
            Sign out everywhere
          </button>
        )
      }
    >
      Every phone and computer needs the password again, this one too. That helps when you lost one of them.
    </ActionRow>
  );
}
