"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Outline, summit } from "@/components/look/pictures";
import { Facts, NoDatabase, Nothing, Part, Scene } from "@/components/look/scene";
import { withBasePath } from "@/lib/base-path";
import { scaleOf, type DrawnSet, type Scale } from "@/lib/look/mountains";
import { cadence, plannedDay } from "@/lib/look/words";

export interface BoardRoutine {
  id: string;
  title: string;
  /** `success`, `failed`, `skipped` or `missing_on_garmin` as the last send left it, `hevy` when it was never sent. */
  status: string;
  garminId: string | null;
  /** When it was sent, in the words of the page. */
  sent: string | null;
  entries: Array<{ scheduleId: string; date: string }>;
  sets: DrawnSet[];
  exercises: number | null;
}

interface FromHevy {
  id: string;
  title: string;
  exercises: number;
  sets?: DrawnSet[];
}

type Said = { ok: boolean; text: string };

const onGarmin = (r: BoardRoutine): boolean => r.garminId !== null && r.status !== "missing_on_garmin";
const ahead = (r: BoardRoutine, today: string): string[] => r.entries.map((e) => e.date.slice(0, 10)).filter((d) => d >= today).sort();

/** What the page says when Hevy gave no list, with the reason for whoever has to repair it. */
const noAnswer = (why: string): string => `Hevy did not answer, so only the routines on Garmin stand here. The reason was "${why.replace(/\.$/, "")}".`;

/** The day, or why there is none. */
function wordsOf(r: BoardRoutine, days: string[]): { text: string; alarm: boolean } {
  if (r.status === "missing_on_garmin") return { text: "Deleted on Garmin", alarm: true };
  if (r.status === "failed") return { text: "Did not reach Garmin", alarm: true };
  if (days.length) return { text: cadence(days), alarm: false };
  return { text: onGarmin(r) ? "No day yet" : "Not on Garmin yet", alarm: false };
}

/** The routines on Garmin and the ones that are only in Hevy as one list. The next day comes first. */
function together(sent: BoardRoutine[], hevy: FromHevy[], today: string): BoardRoutine[] {
  const plans = new Map(hevy.map((h) => [h.id, h]));
  const known = new Set(sent.map((r) => r.id));
  const all = sent.map((r) => {
    const plan = plans.get(r.id);
    return { ...r, title: r.title || plan?.title || "", sets: r.sets.length ? r.sets : (plan?.sets ?? []), exercises: plan?.exercises ?? r.exercises };
  });
  for (const h of hevy) {
    if (!known.has(h.id)) all.push({ id: h.id, title: h.title, status: "hevy", garminId: null, sent: null, entries: [], sets: h.sets ?? [], exercises: h.exercises });
  }
  const place = (r: BoardRoutine) => ahead(r, today)[0] ?? (onGarmin(r) ? "8" : "9");
  return all.map((r, i) => ({ r, i, p: place(r) })).sort((a, b) => (a.p < b.p ? -1 : a.p > b.p ? 1 : a.i - b.i)).map((x) => x.r);
}

function Card({ r, scale, today, open }: { r: BoardRoutine; scale: Scale; today: string; open: () => void }) {
  const days = ahead(r, today);
  const next = days[0] ? plannedDay({ day: days[0] }, new Date(`${today}T12:00:00Z`)) : null;
  const words = wordsOf(r, days);
  const top = summit(r.sets, scale);
  const name = r.title.trim() || "Untitled routine";
  return (
    <li className="relative flex items-end justify-between gap-4 border-b-2 border-ink pt-5 max-md:min-h-[104px] md:flex-col-reverse md:items-stretch md:justify-end md:gap-0 md:border-0 md:pt-0">
      <div className="flex min-w-0 items-start gap-3 pb-4 max-md:self-center max-md:pb-2 md:justify-between md:gap-5 md:pb-10 md:pt-6 md:text-on">
        <span aria-hidden="true" className={`mt-[7px] h-3 w-3 shrink-0 rounded-full md:hidden ${words.alarm ? "bg-red" : next ? "bg-hot" : "border-2 border-ink"}`} />
        <div className="min-w-0">
          <h2 className="line-clamp-2 text-[19px] leading-tight md:text-[23px]">{name}</h2>
          {next && <p className="mt-1 text-[16px] md:hidden">{next}</p>}
          <p className={`mt-1 text-[16px] leading-snug md:text-[17px] ${words.alarm ? "font-[650] md:text-alarm" : ""} ${next && !words.alarm ? "max-md:hidden" : ""}`}>{words.text}</p>
        </div>
        <button
          type="button"
          onClick={open}
          aria-label={`${next ? "Change" : "Choose a day for"} ${name}`}
          className="ghost small shrink-0 max-md:absolute max-md:inset-0 max-md:border-transparent max-md:text-transparent"
        >
          {next ? "Change" : "Choose a day"}
        </button>
      </div>
      <div className="relative w-[38%] max-w-[180px] shrink-0 md:w-full md:max-w-[400px] md:pt-[62px]">
        <div className="relative h-[78px] md:h-[174px]">
          <Outline sets={r.sets} scale={scale} stroke={next ? "var(--next)" : "var(--ink)"} className="absolute inset-0 h-full w-full" />
          {next && (
            <span aria-hidden="true" className="absolute max-md:hidden" style={{ left: `${top.left * 100}%`, top: `${top.top * 100}%` }}>
              <span className="absolute bottom-0 left-[-1.5px] h-[48px] w-[3px] bg-hot" />
              <span className={`absolute bottom-[18px] whitespace-nowrap bg-hot px-2.5 py-0.5 font-[650] text-cabin ${top.left > 0.62 ? "right-0" : "left-0"}`}>{next}</span>
            </span>
          )}
        </div>
      </div>
    </li>
  );
}

/** Everything one routine can do: its days in Garmin's calendar, sending it, and removing it. */
function Sheet({ r, today, close }: { r: BoardRoutine; today: string; close: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const [date, setDate] = useState("");
  const [weekly, setWeekly] = useState(false);
  const [weeks, setWeeks] = useState("4");
  const [removing, setRemoving] = useState(false);
  // It went to Garmin in this box, and the page behind has not been read again yet.
  const [sentHere, setSentHere] = useState(false);
  const there = onGarmin(r) || sentHere;
  const name = r.title.trim() || "This routine";

  async function post(step: string, body?: object): Promise<{ status?: string; scheduled?: number; total?: number }> {
    const res = await fetch(withBasePath(`/api/routines/${encodeURIComponent(r.id)}/${step}`), {
      method: "POST",
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; status?: string; scheduled?: number; total?: number };
    if (!res.ok || !d.ok) throw new Error(d.error ?? `Request failed (${res.status}).`);
    return d;
  }

  async function run(what: string, work: () => Promise<string>) {
    setBusy(what);
    setSaid(null);
    try {
      setSaid({ ok: true, text: await work() });
      router.refresh();
    } catch (err) {
      setSaid({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  }

  const send = () =>
    run("send", async () => {
      const d = await post("sync");
      setSentHere(true);
      return d.status === "skipped" ? "Garmin has it already, so nothing changed." : "It is on Garmin as a planned workout.";
    });

  function plan() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setSaid({ ok: false, text: "Choose a day first." });
      return;
    }
    return run("plan", async () => {
      if (!there) {
        await post("sync");
        setSentHere(true);
      }
      const day = plannedDay({ day: date });
      if (!weekly) {
        await post("schedule", { date });
        return `It stands in Garmin's calendar on ${day}.`;
      }
      const d = await post("schedule", { mode: "recurring", weekday: new Date(`${date}T12:00:00Z`).getUTCDay(), start_date: date, weeks: Number.parseInt(weeks || "1", 10) });
      return d.scheduled !== undefined && d.total !== undefined && d.scheduled < d.total
        ? `Garmin took ${d.scheduled} of the ${d.total} days.`
        : `It stands in Garmin's calendar every week, the first time on ${day}.`;
    });
  }

  return (
    <>
      <h2 id="routine-title" className="text-[28px] leading-tight">
        {name}
      </h2>
      <p className="mt-2 text-soft">
        {there ? "It is on Garmin as a planned workout." : r.status === "missing_on_garmin" ? "It was deleted on Garmin. You can send it again." : "It is only in Hevy. It goes to Garmin first, and then into the calendar."}
        {r.exercises !== null && ` ${r.exercises} exercise${r.exercises === 1 ? "" : "s"}.`}
      </p>

      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          void plan();
        }}
      >
        <label className="block font-[650]" htmlFor="routine-day">
          {weekly ? "First day" : "Day"}
        </label>
        <input id="routine-day" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="field mt-2" />
        <div className="mt-4 flex min-h-[46px] items-center justify-between gap-4">
          <span id="routine-weekly">Every week on this weekday</span>
          <button type="button" role="switch" aria-checked={weekly} aria-labelledby="routine-weekly" className="switch" onClick={() => setWeekly((v) => !v)} />
        </div>
        {weekly && (
          <label className="mt-2 flex items-center justify-between gap-4">
            <span>For how many weeks</span>
            <input type="number" min={1} max={52} value={weeks} onChange={(e) => setWeeks(e.target.value)} className="field !w-[96px] text-right tabular-nums" />
          </label>
        )}
        <button type="submit" className="btn mt-5 w-full" disabled={busy !== null}>
          {busy === "plan" ? "Putting it there…" : "Put it in Garmin's calendar"}
        </button>
      </form>

      {said && (
        <p role={said.ok ? "status" : "alert"} className={`mt-4 ${said.ok ? "" : "text-alarm"}`}>
          {said.text}
        </p>
      )}

      {r.entries.length > 0 && (
        <div className="mt-8">
          <h3 className="text-[19px]">Days in the calendar</h3>
          <ul className="rows mt-2">
            {r.entries.map((e) => (
              <li key={e.scheduleId} className="flex items-center justify-between gap-4 py-2.5">
                <span className="tabular-nums">{e.date ? plannedDay({ day: e.date.slice(0, 10) }) : "Without a day"}</span>
                <button
                  type="button"
                  className="link cursor-pointer disabled:opacity-55"
                  disabled={busy !== null}
                  onClick={() =>
                    run(e.scheduleId, async () => {
                      await post("unschedule", { scheduleId: e.scheduleId });
                      return "The day is free again.";
                    })
                  }
                >
                  {busy === e.scheduleId ? "Taking it out…" : "Take it out"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-8 flex flex-wrap gap-3">
        <button type="button" className="ghost small" disabled={busy !== null} onClick={send}>
          {busy === "send" ? "Sending…" : there ? "Send it again" : "Only send it to Garmin"}
        </button>
        {r.status !== "hevy" && !removing && (
          <button type="button" className="ghost small alarm" disabled={busy !== null} onClick={() => setRemoving(true)}>
            Remove it from Garmin
          </button>
        )}
      </div>
      {removing && (
        <div className="mt-5 border-l-4 border-alarm pl-5" role="group" aria-label="Remove it from Garmin">
          <p>This deletes the planned workout on Garmin and its days in the calendar. The routine stays in Hevy.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              className="btn small alarm"
              disabled={busy !== null}
              onClick={async () => {
                await run("remove", async () => {
                  await post("remove");
                  setRemoving(false);
                  setSentHere(false);
                  return "It is not on Garmin any more.";
                });
              }}
            >
              {busy === "remove" ? "Removing…" : "Remove"}
            </button>
            <button type="button" className="ghost small" disabled={busy !== null} onClick={() => setRemoving(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <div className="mt-8 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-3">
        <span className="text-[15px] text-soft tabular-nums">
          {r.garminId && `Garmin workout ${r.garminId}`}
          {r.garminId && r.sent && `, sent ${r.sent}`}
        </span>
        <button type="button" className="link cursor-pointer" onClick={close}>
          Close
        </button>
      </div>
    </>
  );
}

interface Bulk {
  running: boolean;
  total: number;
  sent: number;
  failed: number;
}

/**
 * The routines, three beside each other as the outlines of their sets. A flag stands on a routine
 * that has a day in Garmin's calendar. The ones on Garmin come with the page. The ones that are
 * only in Hevy are read from /api/hevy-routines after it, so the page never waits for Hevy.
 */
export function RoutineBoard({ sent, today, configured }: { sent: BoardRoutine[]; today: string; configured: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const stop = useRef(false);
  const [hevy, setHevy] = useState<FromHevy[]>([]);
  const [asking, setAsking] = useState(configured);
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [bulk, setBulk] = useState<Bulk | null>(null);

  useEffect(() => {
    if (!configured) return;
    let here = true;
    fetch(withBasePath("/api/hevy-routines"))
      .then((res) => res.json())
      .then((d: { routines?: FromHevy[]; error?: string; demo?: boolean }) => {
        if (!here) return;
        setHevy(Array.isArray(d.routines) ? d.routines : []);
        // A demo is not a failure, so it must not be phrased as one (#634).
        setNote(d.demo ? "The demo has no Hevy account, so only the routines on Garmin stand here." : d.error ? noAnswer(d.error) : null);
      })
      .catch((err) => here && setNote(noAnswer(err instanceof Error ? err.message : String(err))))
      .finally(() => here && setAsking(false));
    return () => {
      here = false;
    };
  }, [configured]);

  const all = together(sent, hevy, today);
  const wanted = query.trim().toLowerCase();
  const shown = wanted ? all.filter((r) => r.title.toLowerCase().includes(wanted)) : all;
  const rows = Array.from({ length: Math.ceil(shown.length / 3) }, (_, i) => shown.slice(i * 3, i * 3 + 3));
  const scale = scaleOf(all.map((r) => r.sets));
  const chosen = all.find((r) => r.id === open);
  const inHevy = new Set(hevy.map((h) => h.id));
  const sendable = shown.filter((r) => inHevy.has(r.id));

  // One at a time, because each one writes a planned workout on Garmin.
  async function sendAll() {
    setSure(false);
    stop.current = false;
    const now: Bulk = { running: true, total: sendable.length, sent: 0, failed: 0 };
    setBulk({ ...now });
    for (const r of sendable) {
      if (stop.current) break;
      try {
        const res = await fetch(withBasePath(`/api/routines/${encodeURIComponent(r.id)}/sync`), { method: "POST" });
        const d = (await res.json().catch(() => ({}))) as { ok?: boolean };
        if (res.ok && d.ok) now.sent += 1;
        else now.failed += 1;
      } catch {
        now.failed += 1;
      }
      setBulk({ ...now });
    }
    setBulk({ ...now, running: false });
    router.refresh();
  }

  return (
    <Scene
      title="Routines"
      under={
        // A phone has no room for the flags, and there the whole line is the button.
        <>
          Your plans from Hevy. <span className="max-md:hidden">A flag shows the day in Garmin&apos;s calendar.</span>
          <span className="md:hidden">Touch one to choose its day in Garmin&apos;s calendar.</span>
        </>
      }
      action={
        all.length > 3 && (
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search routines" className="field on-sky w-full md:!w-[260px]" />
        )
      }
      picture={
        rows.length > 0 && (
          <div className="max-md:px-6 max-md:pb-10">
            {rows.map((row, i) => (
              <ul key={i} className="routine-row md:grid md:grid-cols-3 md:gap-x-10 md:px-16 lg:gap-x-[76px]">
                {row.map((r) => (
                  <Card
                    key={r.id}
                    r={r}
                    scale={scale}
                    today={today}
                    open={() => {
                      setOpen(r.id);
                      box.current?.showModal();
                    }}
                  />
                ))}
              </ul>
            ))}
          </div>
        )
      }
    >
      {!configured && <NoDatabase />}
      <div className="edge pt-8 md:pt-4">
        {wanted && shown.length === 0 && <Nothing>No routine is called &ldquo;{query.trim()}&rdquo;.</Nothing>}
        {asking && <Nothing>Asking Hevy for your routines…</Nothing>}
        {!asking && note && <Nothing>{note}</Nothing>}
        {!asking && !note && all.length === 0 && configured && <Nothing>No routines yet. Make one in Hevy, and it stands here.</Nothing>}
      </div>
      {all.length > 0 && (
        <Part title="All of them">
          <Facts
            facts={[
              { name: "On Garmin", value: all.filter(onGarmin).length },
              { name: "With a day", value: all.filter((r) => ahead(r, today).length > 0).length },
              ...(hevy.length ? [{ name: "In Hevy", value: hevy.length }] : []),
            ]}
          />
          {sendable.length > 0 && (
            <div className="mt-8" aria-live="polite">
              {bulk?.running ? (
                <button type="button" className="ghost" onClick={() => (stop.current = true)}>
                  Stop
                </button>
              ) : sure ? (
                <div className="border-l-4 border-hot pl-5" role="group" aria-label="Send them to Garmin">
                  <p>
                    This writes {sendable.length} planned workout{sendable.length === 1 ? "" : "s"} on Garmin, one after the other.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button type="button" className="btn small" onClick={sendAll}>
                      Send them
                    </button>
                    <button type="button" className="ghost small" onClick={() => setSure(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="ghost" onClick={() => setSure(true)}>
                  Send {wanted ? `these ${sendable.length}` : `all ${sendable.length}`} to Garmin
                </button>
              )}
              {bulk && (
                <p className="mt-4 tabular-nums">
                  {bulk.sent} of {bulk.total} {bulk.running ? "sent so far" : "are on Garmin"}
                  {bulk.failed > 0 && <span className="text-alarm">, {bulk.failed} did not arrive</span>}.
                </p>
              )}
            </div>
          )}
        </Part>
      )}
      <div className="pb-16" />
      <dialog ref={box} className="sheet" aria-labelledby="routine-title" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
        {chosen && <Sheet key={chosen.id} r={chosen} today={today} close={() => box.current?.close()} />}
      </dialog>
    </Scene>
  );
}
