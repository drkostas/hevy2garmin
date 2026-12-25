"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { resyncOutcome } from "@/lib/resync-row";

export interface ActionItem {
  id: string;
  /** `pending` is in the queue of uploads, `terminal` is settled, `none` only waits in Hevy. */
  kind: "terminal" | "pending" | "none";
  status: string;
  garminId: string | null;
}

type Said = { ok: boolean; text: string };
type Reply = { ok?: boolean; status?: string; error?: string; dedupDecision?: string };

const LOOK: Record<string, string> = {
  would_upload: "It is not on Garmin yet, so it will be sent as a new activity.",
  existing_garmin_activity: "Garmin has it already. A sync joins the two, so nothing is sent twice.",
  already_synced: "It is on Garmin already.",
  no_start_time: "It has no start time, so nobody can say if Garmin has it already.",
  no_candidates: "It does not wait any more.",
  claim_lost: "Another sync is sending it at the moment.",
};

/** One request at a time, and what it said. */
function useAct() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);

  async function act(name: string, url: string, body: object | undefined, read: (d: Reply, ok: boolean, status: number) => Said, refresh = true) {
    setBusy(name);
    setSaid(null);
    try {
      const res = await fetch(withBasePath(url), {
        method: "POST",
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      const now = read((await res.json().catch(() => ({}))) as Reply, res.ok, res.status);
      setSaid(now);
      if (now.ok && refresh) router.refresh();
      return now.ok;
    } catch (err) {
      setSaid({ ok: false, text: err instanceof Error ? err.message : String(err) });
      return false;
    } finally {
      setBusy(null);
    }
  }
  return { busy, said, act };
}

const plain = (done: string) => (d: Reply, ok: boolean, status: number): Said =>
  ok && d.ok !== false ? { ok: true, text: done } : { ok: false, text: d.error ?? `Request failed (${status}).` };

function Words({ said }: { said: Said | null }) {
  if (!said) return null;
  return (
    <p role={said.ok ? "status" : "alert"} className={said.ok ? "" : "text-alarm"}>
      {said.text}
    </p>
  );
}

const path = (id: string) => encodeURIComponent(id);

/** The one thing to do with a workout that is not on Garmin. It stands beside the title. */
export function WorkoutFirst({ item }: { item: ActionItem }) {
  const { busy, said, act } = useAct();
  if (item.kind === "terminal") return null;

  const press =
    item.kind === "none"
      ? () =>
          act("send", `/api/sync/${path(item.id)}?live=1`, { live: 1 }, (d, ok, status) =>
            !ok || d.status === "error"
              ? { ok: false, text: d.error ?? `Request failed (${status}).` }
              : { ok: true, text: d.status === "synced" ? "It is on Garmin now." : (LOOK[d.dedupDecision ?? ""] ?? "Nothing was sent.") },
          )
      : () => act("send", `/api/pending/${path(item.id)}/retry`, { confirm: item.id }, plain("It is on its way to Garmin."));

  return (
    <div className="first flex flex-col items-stretch gap-3 md:max-w-[340px] md:items-end md:text-right">
      {said && (
        <p role={said.ok ? "status" : "alert"} className="order-first md:order-last">
          {said.text}
        </p>
      )}
      <button type="button" className="btn md:min-w-[150px]" disabled={busy !== null} onClick={press}>
        {busy ? "Sending…" : item.kind === "none" ? "Send it now" : "Try again"}
      </button>
    </div>
  );
}

type Ask = { name: string; question: string; text: string; yes: string; run: () => Promise<boolean> };

/** Everything else you can do with one workout. What changes Garmin or the list asks first. */
export function WorkoutMore({ item }: { item: ActionItem }) {
  const { busy, said, act } = useAct();
  const [ask, setAsk] = useState<Ask | null>(null);
  const id = path(item.id);

  const mine = (
    <button key="mine" type="button" className="ghost" disabled={busy !== null}
      onClick={() => act("mine", `/api/workout/${id}/mark-synced`, { reason: "resolved from web" }, plain("It counts as sent now."))}>
      I added it myself
    </button>
  );
  const leave = (
    <button key="leave" type="button" className="ghost" disabled={busy !== null}
      onClick={() => act("leave", `/api/workout/${id}/skip`, { reason: "resolved from web" }, plain("It stays in Hevy and does not go to Garmin."))}>
      Leave it out
    </button>
  );

  const buttons: React.ReactNode[] = [];
  if (item.kind === "none") {
    buttons.push(
      <button key="look" type="button" className="ghost" disabled={busy !== null}
        onClick={() =>
          act("look", `/api/sync/${id}`, {}, (d, ok, status) =>
            ok && d.status !== "error"
              ? { ok: true, text: `${LOOK[d.dedupDecision ?? ""] ?? d.dedupDecision ?? ""} Nothing was sent.` }
              : { ok: false, text: d.error ?? `Request failed (${status}).` }, false)
        }>
        {busy === "look" ? "Looking…" : "Look first, send nothing"}
      </button>,
      mine,
      leave,
    );
  } else if (item.kind === "pending") {
    buttons.push(
      mine,
      leave,
      <button key="check" type="button" className="ghost" disabled={busy !== null}
        onClick={() =>
          act("check", `/api/pending/${id}/reconcile`, undefined, (d, ok, status) =>
            !ok || !d.ok
              ? { ok: false, text: d.error ?? `Request failed (${status}).` }
              : { ok: true, text: d.status === "reconciled_synced" ? "Garmin has it already." : "It is not on Garmin yet." })
        }>
        {busy === "check" ? "Looking…" : "Look on Garmin"}
      </button>,
      <button key="drop" type="button" className="ghost" disabled={busy !== null}
        onClick={() =>
          setAsk({
            name: "drop",
            question: "Begin again with this workout?",
            text: "The attempt that did not finish is forgotten. The next sync looks at the workout as if it were new, and sends it when Garmin does not have it.",
            yes: "Begin again",
            run: () => act("drop", `/api/pending/${id}/abandon`, undefined, plain("The next sync takes it again.")),
          })
        }>
        Begin again
      </button>,
    );
  } else {
    if (item.status === "success" && item.garminId) {
      buttons.push(
        <button key="resync" type="button" className="ghost" disabled={busy !== null}
          onClick={() =>
            setAsk({
              name: "resync",
              question: "Resync from Hevy?",
              text: "This replaces the exercises, sets, name and description of this Garmin activity with the current Hevy version. Any changes made to them in Garmin Connect will be lost. Heart rate and other watch data are kept. For activities hevy2garmin uploaded, duration and calories keep their original values.",
              yes: "Resync",
              run: () =>
                act("resync", `/api/sync/${id}`, { live: true, resync: true }, (d, ok) => {
                  const outcome = resyncOutcome(ok, d);
                  return { ok: outcome.kind === "success", text: outcome.text };
                }),
            })
          }>
          Resync from Hevy
        </button>,
      );
    }
    buttons.push(
      <button key="unsync" type="button" className="ghost" disabled={busy !== null}
        onClick={() =>
          setAsk({
            name: "unsync",
            question: "Let this workout sync again?",
            text: "hevy2garmin forgets that this workout is done, so the next sync looks at it again. The activity on Garmin is not deleted.",
            yes: "Unsync",
            run: () => act("unsync", `/api/unsync/${id}`, undefined, plain("The next sync looks at it again.")),
          })
        }>
        Unsync
      </button>,
    );
  }

  return (
    <div>
      <div className="flex flex-wrap gap-3">{buttons}</div>
      {ask && (
        <div className="mt-5 max-w-[66ch] border-l-4 border-hot pl-5" role="group" aria-label={ask.question}>
          <p className="font-[650]">{ask.question}</p>
          <p className="mt-1 text-soft">{ask.text}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" className="btn small" disabled={busy !== null} onClick={async () => (await ask.run()) && setAsk(null)}>
              {busy === ask.name ? "Working…" : ask.yes}
            </button>
            <button type="button" className="ghost small" disabled={busy !== null} onClick={() => setAsk(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <div className="mt-4 empty:hidden">
        <Words said={said} />
      </div>
    </div>
  );
}
