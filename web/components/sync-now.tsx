"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { IntentLink } from "@/components/intent-link";
import { withBasePath } from "@/lib/base-path";
import { errorText, initialLoopState, loopPercent, stepLoop, type LoopState, type SyncOneLike } from "@/lib/sync-loop";

/** What /api/sync-one says, as far as this button shows it. */
interface OneResult extends SyncOneLike {
  fitStats?: { exercises: number; totalSets: number; calories: number; avgHr: number | null; durationS: number } | null;
  existingGarminActivityId?: number | null;
}

/** What /api/sync says. */
interface AllResult {
  mode?: "preview" | "dispatch" | "inline";
  candidates?: number;
  totalSynced?: number;
  totalSkipped?: number;
  totalDeferred?: number;
  totalError?: number;
  error?: string;
}

const DECISION: Record<string, string> = {
  would_upload: "It is not on Garmin yet, so it will be sent.",
  already_synced: "It is on Garmin already.",
  existing_garmin_activity: "Garmin has this workout already. A sync joins the two, so nothing is sent twice.",
  claim_lost: "Another sync is sending this workout at the moment.",
  no_candidates: "Nothing waits. Every workout is on Garmin already.",
  no_start_time: "The next workout has no start time, so nobody can say if Garmin has it already.",
};

const minutes = (seconds: number): string => {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

async function post<T>(url: string, body: object): Promise<{ status: number; ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(withBasePath(url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}

/**
 * One row in the list of syncs for the whole run. The loop asks /api/sync-one once for every
 * workout, so the totals go once, here, where the run ends (#611). The sync itself is over by then,
 * so a row that could not be written is never told as a sync that failed.
 */
async function recordRun(state: LoopState): Promise<void> {
  await post("/api/sync-run", { synced: state.synced, skipped: state.skipped, failed: state.errorKind ? 1 : 0 }).catch(() => {});
}

type Busy = null | "all" | "one" | "look" | "server";

/**
 * "Sync now" and everything behind it: send all that wait, send only the next one, look first
 * without sending, or let the server send them. A sync writes to Garmin, so the button opens a
 * box that says what will happen, and the box holds the button that starts it.
 */
export function SyncNow({ ready, waiting = null, onServer = false }: { ready: boolean; waiting?: number | null; onServer?: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const stop = useRef(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [loop, setLoop] = useState<LoopState | null>(null);
  const [said, setSaid] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  if (!ready) {
    return (
      <div className="first">
        <IntentLink href="/setup" className="btn">
          Connect Hevy and Garmin
        </IntentLink>
      </div>
    );
  }

  async function run(what: Exclude<Busy, null>, work: () => Promise<void>) {
    setBusy(what);
    setError(null);
    setSaid([]);
    setLoop(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const sendAll = () =>
    run("all", async () => {
      stop.current = false;
      let now: LoopState = { ...initialLoopState };
      setLoop(now);
      // The number of steps is bounded, so a server that never says "none" cannot keep it running.
      for (let i = 0; i < 500; i++) {
        if (stop.current) {
          now = { ...now, done: true, message: `Stopped after ${now.synced + now.skipped}. The others still wait.` };
          break;
        }
        try {
          const { status, data } = await post<SyncOneLike>("/api/sync-one?live=1&batch=1", { live: 1 });
          const step = stepLoop(now, { httpStatus: status, result: data });
          now = step.state;
          setLoop(now);
          if (!step.cont) break;
        } catch (err) {
          now = { ...now, done: true, errorKind: "generic", message: err instanceof Error ? err.message : "Network error." };
          break;
        }
      }
      setLoop(now);
      await recordRun(now);
      if (now.synced > 0) router.refresh();
    });

  const sendOne = () =>
    run("one", async () => {
      const { ok, status, data } = await post<OneResult>("/api/sync-one?live=1", { live: 1 });
      if (!ok || data.status === "error") throw new Error(data.error ?? `Request failed (${status}).`);
      const name = data.workout?.title || "The workout";
      setSaid([data.status === "synced" ? `${name} is on Garmin now.` : (DECISION[data.dedupDecision ?? ""] ?? data.dedupDecision ?? "Nothing was sent.")]);
      if (data.status === "synced") router.refresh();
    });

  const look = () =>
    run("look", async () => {
      const [one, all] = await Promise.all([post<OneResult>("/api/sync-one", {}), post<AllResult>("/api/sync", {})]);
      const broken = [one, all].find((r) => !r.ok || r.data.error);
      if (broken) throw new Error(broken.data.error ?? `Request failed (${broken.status}).`);
      const count = all.data.candidates ?? 0;
      const { workout, fitStats: fit, dedupDecision = "", existingGarminActivityId: there } = one.data;
      setSaid(
        [
          count === 0 ? null : count === 1 ? "One workout waits." : `${count} workouts wait.`,
          workout ? `The next one is ${workout.title || "a workout without a name"}.` : null,
          fit ? `It has ${fit.exercises} exercises and ${fit.totalSets} sets, ${minutes(fit.durationS)}, ${fit.calories} kcal${fit.avgHr ? `, average heart rate ${fit.avgHr}` : ""}.` : null,
          DECISION[dedupDecision] ?? dedupDecision,
          there ? `Its number on Garmin is ${there}.` : null,
          "Nothing was sent.",
        ].filter((line): line is string => Boolean(line)),
      );
    });

  const sendOnServer = () =>
    run("server", async () => {
      const { ok, status, data } = await post<AllResult>("/api/sync?live=1", { live: 1 });
      if (!ok) throw new Error(data.error ?? `Request failed (${status}).`);
      if (data.mode === "dispatch") setSaid(["GitHub sends them now. They arrive in a few minutes, and you can close this page."]);
      else {
        const left = (data.totalSkipped ?? 0) + (data.totalDeferred ?? 0);
        setSaid([`${data.totalSynced ?? 0} sent${left ? `, ${left} left out` : ""}${data.totalError ? `, ${data.totalError} did not arrive` : ""}.`]);
      }
      router.refresh();
    });

  const percent = loop ? loopPercent(loop) : 0;

  return (
    <>
      <div className="first">
        <button type="button" className="btn md:min-w-[136px]" onClick={() => box.current?.showModal()}>
          Sync now
        </button>
      </div>
      <dialog ref={box} className="sheet" aria-labelledby="sync-now-title" onClick={(e) => e.target === e.currentTarget && busy === null && e.currentTarget.close()}>
        <h2 id="sync-now-title" className="part">
          Send your workouts to Garmin
        </h2>
        <p className="mt-2 text-soft">
          {waiting ? `${waiting === 1 ? "One workout waits" : `${waiting} workouts wait`} in Hevy. ` : "hevy2garmin asks Hevy for new workouts. "}
          Each one is compared with what Garmin has before it goes, so none arrives twice.
        </p>

        <div className="mt-6 flex flex-col gap-3">
          {busy === "all" ? (
            <button type="button" className="btn" onClick={() => (stop.current = true)}>
              Stop after this one
            </button>
          ) : (
            <button type="button" className="btn" disabled={busy !== null} onClick={sendAll}>
              Send all that wait
            </button>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" className="ghost" disabled={busy !== null} onClick={sendOne}>
              {busy === "one" ? "Sending…" : "Only the next one"}
            </button>
            <button type="button" className="ghost" disabled={busy !== null} onClick={look}>
              {busy === "look" ? "Looking…" : "Look first, send nothing"}
            </button>
          </div>
        </div>

        {loop && (
          <div className="mt-6" aria-live="polite">
            <div className="h-3 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Sent" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-hot transition-[width] duration-300" style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-3">
              {loop.synced} sent{loop.skipped > 0 && `, ${loop.skipped} left out`}, {loop.remaining} still wait
              {busy === "all" && loop.currentTitle ? `. The last one was ${loop.currentTitle}` : ""}.
            </p>
            {loop.done && loop.message && (
              <p className={`mt-1 ${loop.errorKind ? "text-alarm" : ""}`} role={loop.errorKind ? "alert" : undefined}>
                {loop.errorKind ? errorText(loop.errorKind, loop.message) : loop.message}
              </p>
            )}
          </div>
        )}
        {said.length > 0 && (
          <div className="mt-6 space-y-1" role="status">
            {said.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        {error && (
          <p className="mt-6 text-alarm" role="alert">
            {error}
          </p>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t-[1.5px] border-line pt-5">
          <button type="button" className="link cursor-pointer disabled:opacity-55" disabled={busy !== null} onClick={sendOnServer}>
            {busy === "server" ? "Starting…" : onServer ? "Let the server send them" : "Let GitHub send them"}
          </button>
          <button type="button" className="link cursor-pointer disabled:opacity-55" disabled={busy !== null} onClick={() => box.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </>
  );
}
