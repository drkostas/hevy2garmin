"use client";

import { useEffect, useRef, useState } from "react";
import { withBasePath } from "@/lib/base-path";

/**
 * The timezone, asked for during setup (#639).
 *
 * It used to live only in Settings, and the README documented it under "My
 * activity shows the wrong time on Strava" — a symptom you meet after a batch of
 * workouts is already on Garmin at the wrong time. Asking here moves it before
 * the damage, and the browser already knows the answer, so in the normal case
 * there is nothing to type and the only action is Save.
 *
 * The field is uncontrolled on purpose. The browser's zone is only knowable on
 * the client, so a controlled value would either mismatch the server's HTML at
 * hydration or need a setState inside the effect, which
 * `react-hooks/set-state-in-effect` rejects and which does cause the cascading
 * render it warns about. Writing the DOM node from the effect is the case that
 * rule is written to allow.
 */
export function SetupTimezone({ current }: { current: string | null }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Only when nothing is stored and nothing has been typed: a value the user
    // already chose must never be replaced by the browser's guess.
    if (current) return;
    const el = ref.current;
    if (!el || el.value) return;
    try {
      el.value = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      /* a browser that cannot say leaves the field blank, as before */
    }
  }, [current]);

  async function save() {
    const value = (ref.current?.value ?? "").trim();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const res = await fetch(withBasePath("/api/settings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_profile: { timezone: value } }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      setSaved(value || "blank, so times stay in UTC");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className="block">
        <span className="mb-1.5 block">
          {current ? `${current} is saved now.` : "Your browser says this one. Without it a workout of the morning can stand in the night."}
        </span>
        <input ref={ref} id="setup-timezone" type="text" defaultValue={current ?? ""} placeholder="Europe/Paris" className="field" />
      </label>
      <button type="submit" disabled={busy} className="btn w-full">
        {busy ? "Saving" : "Save"}
      </button>
      {saved && <p role="status">Saved as {saved}.</p>}
      {error && (
        <p role="alert" className="font-[650] text-alarm">
          {error}
        </p>
      )}
    </form>
  );
}
