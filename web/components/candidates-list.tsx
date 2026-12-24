"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Nothing, Part } from "@/components/look/scene";
import { withBasePath } from "@/lib/base-path";

interface Candidate {
  hevy_id: string;
  title: string | null;
  start_time: string | null;
}

interface SyncResult {
  status: string;
  dryRun: boolean;
  wouldUpload: boolean;
  dedupDecision: string;
  garminActivityId: number | null;
  error: string | null;
}

const DECISION_LABEL: Record<string, string> = {
  would_upload: "It is not on Garmin yet, so it will be sent.",
  existing_garmin_activity: "Garmin has it already. A sync joins the two, so nothing is sent twice.",
  already_synced: "It is on Garmin already.",
  no_start_time: "It has no start time, so nobody can say if Garmin has it already.",
  no_candidates: "It does not wait any more.",
};

function fmtDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function CandidateRow({ c, onSynced }: { c: Candidate; onSynced: (id: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<null | "preview" | "live">(null);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(live: boolean) {
    setBusy(live ? "live" : "preview");
    setError(null);
    try {
      const res = await fetch(withBasePath(`/api/sync/${encodeURIComponent(c.hevy_id)}${live ? "?live=1" : ""}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(live ? { live: 1 } : {}),
      });
      const d = (await res.json().catch(() => ({}))) as SyncResult & { error?: string };
      if (!res.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      setResult(d);
      if (live && d.status === "synced") {
        onSynced(c.hevy_id);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="truncate font-[600]">{c.title || "Workout"}</div>
          <div className="text-[15px] text-soft">{fmtDate(c.start_time)}</div>
        </div>
        <div className="flex gap-3">
          <button type="button" onClick={() => run(true)} disabled={busy !== null} className="btn small">
            {busy === "live" ? "Sending…" : "Send it now"}
          </button>
          <button type="button" onClick={() => run(false)} disabled={busy !== null} className="ghost small">
            {busy === "preview" ? "Looking…" : "Look first"}
          </button>
        </div>
      </div>
      {result && !error && (
        <p className="mt-2" role="status">
          {result.status === "synced" ? "It is on Garmin now." : (DECISION_LABEL[result.dedupDecision] ?? result.dedupDecision)}
          {result.dryRun && " Nothing was sent."}
        </p>
      )}
      {error && (
        <p className="mt-2 text-alarm" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

/**
 * The workouts that wait in Hevy, for a user who does not keep the sets (#918). With kept sets they
 * are known here and stand in the list of all workouts. Without them this asks Hevy, through
 * /api/candidates, after the page is there. Each one can be sent, or looked at without sending.
 */
export function CandidatesList() {
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [note, setNote] = useState<string | null>(null);
  // A demo is not a failure, so it must not be phrased as one (#634).
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(withBasePath("/api/candidates"))
      .then((r) => r.json())
      .then((d: { candidates?: Candidate[]; error?: string; demo?: boolean }) => {
        if (d.demo) setDemo(true);
        if (!alive) return;
        setCandidates(Array.isArray(d.candidates) ? d.candidates : []);
        if (d.error) setNote(d.error);
        setPhase("ready");
      })
      .catch((err) => {
        if (!alive) return;
        setNote(err instanceof Error ? err.message : String(err));
        setPhase("error");
      });
    return () => {
      alive = false;
    };
  }, []);

  const onSynced = (id: string) => setCandidates((cs) => cs.filter((c) => c.hevy_id !== id));

  return (
    <Part title="Waiting in Hevy">
      {phase === "loading" ? (
        <Nothing>Asking Hevy for workouts that are not on Garmin…</Nothing>
      ) : candidates.length === 0 ? (
        <Nothing>
          {demo
            ? "The demo has no Hevy account, so nothing waits here."
            : note
              ? `Hevy could not be asked. ${note}`
              : "Nothing waits. Every workout in Hevy is on Garmin."}
        </Nothing>
      ) : (
        <ul className="rows">
          {candidates.map((c) => (
            <CandidateRow key={c.hevy_id} c={c} onSynced={onSynced} />
          ))}
        </ul>
      )}
    </Part>
  );
}
