"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import type { KeptSets as Kept } from "@/lib/workout-sets";

/** Fifty workouts a step, so this is a history of ten thousand. It only stops a server that never says complete. */
const MAX_STEPS = 200;

type Busy = null | "read" | "keep" | "delete";

const button =
  "rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-active disabled:opacity-50";
const danger =
  "rounded-lg border border-danger/50 px-3 py-1.5 text-xs font-medium text-danger transition-colors hover:bg-danger/15 disabled:opacity-50";

/**
 * The settings card for the kept exercises and sets (#918): how many workouts are kept, reading
 * the older ones from Hevy, deleting all of them, and keeping them again after that.
 */
export function KeptSets({ initial }: { initial: Kept }) {
  const router = useRouter();
  const [kept, setKept] = useState(initial);
  const [busy, setBusy] = useState<Busy>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function ask(method: "POST" | "DELETE", action?: "read" | "keep"): Promise<Kept> {
    const res = await fetch(withBasePath("/api/workout-sets"), {
      method,
      headers: { "Content-Type": "application/json" },
      ...(action ? { body: JSON.stringify({ action }) } : {}),
    });
    const d = (await res.json().catch(() => ({}))) as Partial<Kept> & { ok?: boolean; error?: string };
    if (!res.ok || !d.ok) throw new Error(d.error ?? `Request failed (${res.status}).`);
    return { enabled: d.enabled !== false, complete: d.complete === true, count: Number(d.count ?? 0) };
  }

  async function run(what: Exclude<Busy, null>, work: () => Promise<void>) {
    setBusy(what);
    setError(null);
    try {
      await work();
      if (alive.current) router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  const read = async () => {
    // A step ends well inside the time one request may take, so a long history needs several. They
    // stop with the page; the next visit goes on where the last step ended.
    for (let i = 0; i < MAX_STEPS && alive.current; i++) {
      const now = await ask("POST", "read");
      setKept(now);
      if (now.complete || !now.enabled) return;
    }
  };

  const workouts = `${kept.count} ${kept.count === 1 ? "workout is" : "workouts are"}`;

  return (
    <div className="mb-4 rounded-xl border border-border bg-surface-elevated p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="text-sm font-semibold text-text">Exercises and sets</h3>
          <p className="mt-0.5 text-xs text-text-muted" data-testid="kept-sets">
            {kept.enabled
              ? `${workouts} kept in your own database with the exercises, weights and repetitions, so a page can show what you lifted without asking Hevy again. Notes and photos are not kept.`
              : "Not kept. A sync still sends the sets to Garmin, and this app does not remember them."}
          </p>
          {busy === "read" && (
            <p className="mt-1 text-xs text-text-secondary" role="status">
              Reading from Hevy, {kept.count} so far…
            </p>
          )}
        </div>
        {!kept.enabled ? (
          <button type="button" disabled={busy !== null} className={button}
            onClick={() => run("keep", async () => setKept(await ask("POST", "keep")))}>
            Keep them
          </button>
        ) : confirming ? (
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-text-muted">Delete all of them and stop keeping them?</span>
            <button type="button" disabled={busy !== null} className={danger}
              onClick={() => run("delete", async () => setKept(await ask("DELETE")))}>
              {busy === "delete" ? "Deleting…" : "Delete"}
            </button>
            <button type="button" disabled={busy !== null} className={button} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            {!kept.complete && (
              <button type="button" disabled={busy !== null} className={button} onClick={() => run("read", read)}>
                {busy === "read" ? "Reading…" : "Read the older ones"}
              </button>
            )}
            <button type="button" disabled={busy !== null} className={button} onClick={() => setConfirming(true)}>
              Delete them
            </button>
          </span>
        )}
      </div>
      {error && (
        <p className="mt-2 text-xs text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
