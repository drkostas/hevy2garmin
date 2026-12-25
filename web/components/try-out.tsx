"use client";

import { useCallback, useEffect, useState } from "react";
import { ConnectGarmin } from "@/components/connect-garmin";
import { CableCar } from "@/components/look/pictures";
import { Nothing, Part, Scene, Side } from "@/components/look/scene";
import { Opened } from "@/components/opened";
import { withBasePath } from "@/lib/base-path";
import { backFromHevy, NOBODY, offeredFacts, tryTitle, type Sent, type Visitor } from "@/lib/try-words";

const README = "https://github.com/drkostas/hevy2garmin#readme";
type Answer<T> = Partial<T> & { error?: string; code?: string };

async function ask<T>(path: string, body?: unknown): Promise<Answer<T> & { ok: boolean }> {
  const res = await fetch(withBasePath(path), body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const said = (await res.json().catch(() => ({}))) as Answer<T>;
  return { ...said, ok: res.ok, ...(res.ok ? {} : { error: said.error ?? `The server answered with an error (${res.status}).` }) };
}
const NO_ANSWER = "The server did not answer. Please try again in a moment.";

/**
 * Sign in to Hevy, sign in to Garmin, choose a workout, send it. The picture says how far the visitor
 * is: a mountain has snow when its app is signed in, and the cable car goes when both are.
 */
export function TryOut({ directLogin }: { directLogin: boolean }) {
  const [who, setWho] = useState<Visitor>(NOBODY);
  const [chosen, setChosen] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await ask<Visitor>("/api/try/me");
      if (!me.ok) return setError(me.error ?? NO_ANSWER);
      setWho({ hevy: me.hevy ?? null, garmin: me.garmin ?? false, workouts: me.workouts ?? [] });
    } catch {
      setError(NO_ANSWER);
    }
  }, []);

  useEffect(() => {
    const said = backFromHevy(new URLSearchParams(window.location.search).get("hevy"));
    if (said) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is known only in the browser, because the page is stored
      setError(said);
      window.history.replaceState(null, "", window.location.pathname);
    }
    void load();
  }, [load]);

  const hevy = who.hevy !== null;
  const { garmin, workouts } = who;
  const choice = workouts.find((w) => w.id === chosen) ?? workouts[0];

  async function send() {
    if (!choice) return;
    setSending(true);
    setError(null);
    setSent(null);
    try {
      const d = await ask<Sent>("/api/try/send", { id: choice.id });
      if (d.ok && d.status) setSent({ status: d.status, url: d.url ?? null, title: choice.title });
      else {
        if (d.code === "hevy") setWho(NOBODY);
        if (d.code === "garmin") setWho((w) => ({ ...w, garmin: false }));
        setError(d.error ?? NO_ANSWER);
      }
    } catch {
      setError("The answer did not arrive. Look in Garmin Connect before you send it again.");
    } finally {
      setSending(false);
    }
  }

  async function leave() {
    setError(null);
    try {
      const d = await ask("/api/try/forget", {});
      if (!d.ok) return setError(d.error ?? NO_ANSWER);
      setWho(NOBODY);
      setSent(null);
      setChosen(null);
    } catch {
      setError(NO_ANSWER);
    }
  }

  return (
    <Scene
      {...tryTitle(who, sending, sent)}
      action={
        sent?.url ? (
          <a href={sent.url} target="_blank" rel="noreferrer" className="btn">
            Open it on Garmin
          </a>
        ) : (
          hevy && garmin && choice && !sent && (
            <div className="first">
              <button type="button" className="btn" disabled={sending} onClick={send}>
                {sending ? "Sending" : "Send it to Garmin"}
              </button>
            </div>
          )
        )
      }
      picture={<CableCar hevy={hevy} garmin={garmin} />}
    >
      {error && (
        <p role="alert" className="edge max-w-[80ch] pt-8 font-[650] text-alarm">
          {error}
        </p>
      )}

      <div className="grid gap-x-10 gap-y-12 px-6 pt-10 md:grid-cols-3 md:px-[10.7%] md:pt-11">
        <Side title="Hevy" under={hevy ? "Signed in" : "Hevy asks you if this page may read your workouts"}>
          {!hevy && (
            <a href={withBasePath("/api/try/hevy")} className="btn w-full md:w-[200px]">
              Sign in with Hevy
            </a>
          )}
        </Side>
        <Side title="Garmin" under={garmin ? "Signed in" : hevy ? "So your workout can go to your account" : "Comes after Hevy"} className="md:order-3">
          {hevy && !garmin && (
            <Opened label="Sign in to Garmin" first>
              <ConnectGarmin connected={false} directLogin={directLogin} visitor={{ onSuccess: () => { setError(null); setWho((w) => ({ ...w, garmin: true })); }, onHevyEnded: () => { setWho(NOBODY); setError("Sign in with Hevy again."); } }} />
            </Opened>
          )}
        </Side>
        <Side title="What stays here" under="No workout and no password. Both sign-ins end by themselves within an hour." className="md:order-2">
          {hevy && (
            <button type="button" className="ghost w-full md:w-[200px]" disabled={sending} onClick={leave}>
              End them now
            </button>
          )}
        </Side>
      </div>

      {hevy && (
        <Part title={sent ? "Your last workouts in Hevy" : "Which one should go?"}>
          {workouts.length === 0 ? (
            <Nothing>Hevy shows no workout in this account yet. Log one in the Hevy app and open this page again.</Nothing>
          ) : (
            <fieldset className="rows max-w-[760px]" disabled={sending}>
              <legend className="sr-only">Your last workouts in Hevy</legend>
              {workouts.map((w) => (
                <label key={w.id} className="flex cursor-pointer items-center gap-4 py-3.5">
                  <input
                    type="radio"
                    name="workout"
                    className="size-5 flex-none accent-hot"
                    checked={w.id === choice?.id}
                    onChange={() => {
                      setChosen(w.id);
                      setSent(null);
                      setError(null);
                    }}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-[600]">{w.title}</span>
                    <span className="block text-[15px] text-soft">{offeredFacts(w)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
        </Part>
      )}

      <Part title="For every workout, without a press">
        <p className="max-w-[66ch] pb-14 text-soft">
          This page sends one workout at a time. Your own copy of hevy2garmin is free and sends each new workout by itself, with your heart rate when your watch has it.{" "}
          <a href={README} target="_blank" rel="noreferrer" className="link text-on">
            See how to start it
          </a>
          . hevy2garmin is a project of its own, not made by Hevy or Garmin.
        </p>
      </Part>
    </Scene>
  );
}
