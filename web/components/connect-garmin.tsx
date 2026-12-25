"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";

/**
 * Connect-Garmin form for the setup page. Three modes:
 *   1. email/password → POST /api/garmin-login
 *   2. two-factor code → POST /api/garmin-login-mfa (when step 1 returns needs_mfa)
 *   3. manual ticket fallback → sign in on Garmin's own widget, paste the
 *      resulting ST-… ticket, exchange it for DI tokens (at the CF Worker
 *      /exchange, or with `directLogin` at this server's
 *      /api/garmin-ticket-exchange), then POST /api/garmin-ticket. Revealed when Garmin forces a
 *      captcha (needs_captcha), or on demand via "having trouble?".
 *
 * Credentials are forwarded to the login Worker only to obtain a token and are
 * never stored or echoed back. With `directLogin` (H2G_DIRECT_GARMIN_LOGIN, #685)
 * no Worker is involved: the server signs in to Garmin itself.
 *
 * With `visitor` the form belongs to the page where somebody tries the demo (#910). It asks the
 * try-out routes, which keep the sign-in in the visitor's own browser, and it has no third mode,
 * because a ticket would leave a token that can renew itself.
 */

// The Garmin embed sign-in widget (opens in a new tab); after login the URL
// carries the ST-… ticket the user pastes back.
const GARMIN_SSO_URL =
  "https://sso.garmin.com/sso/signin?id=gauth-widget&embedWidget=true" +
  "&gauthHost=https://sso.garmin.com/sso" +
  "&service=https://sso.garmin.com/sso/embed" +
  "&source=https://sso.garmin.com/sso/embed" +
  "&redirectAfterAccountLoginUrl=https://sso.garmin.com/sso/embed" +
  "&redirectAfterAccountCreationUrl=https://sso.garmin.com/sso/embed";
// The ticket exchange on the shared Garmin SSO worker (garmin-auth's
// DEFAULT_SSO_WORKER_URL). The old hevy2garmin-exchange-di worker was deleted
// in 2026-09 (garmin-auth#47) and answers 404.
export const WORKER_EXCHANGE_URL = "https://garmin-auth-sso.gkos.workers.dev/exchange";

/** Pull the ST-… ticket out of a pasted embed URL, or accept a raw ticket. */
function extractTicket(raw: string): string | null {
  const m = raw.match(/ticket=([^&\s]+)/);
  if (m) return m[1];
  const t = raw.trim();
  return t.startsWith("ST-") ? t : null;
}

/** What the form tells the page of a visitor. `ended` means that Hevy wants a new sign-in first. */
export interface VisitorSignIn {
  onSuccess: () => void;
  onHevyEnded: () => void;
}

export function ConnectGarmin({ connected, directLogin = false, visitor }: { connected: boolean; directLogin?: boolean; visitor?: VisitorSignIn }) {
  const router = useRouter();
  const routes = visitor ? { password: "/api/try/garmin", code: "/api/try/garmin/code" } : { password: "/api/garmin-login", code: "/api/garmin-login-mfa" };
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [ticketUrl, setTicketUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  type Reply = { status?: string; error?: string; session_id?: string; code?: string };

  function onSuccess() {
    setPassword("");
    setMfaCode("");
    setTicketUrl("");
    setSessionId(null);
    setManual(false);
    if (visitor) return visitor.onSuccess();
    setOkMsg("Garmin is connected.");
    router.refresh();
  }

  function onRefused(d: Reply, status: number) {
    if (visitor && d.code === "hevy") return visitor.onHevyEnded();
    setError(d.error ?? `Request failed (${status}).`);
  }

  async function startLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOkMsg(null);
    if (!email.trim() || !password) {
      setError("Write your Garmin email and password first.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(withBasePath(routes.password), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const d = (await res.json().catch(() => ({}))) as Reply;
      if (d.status === "connected") {
        onSuccess();
      } else if (d.status === "needs_mfa") {
        setSessionId(d.session_id ?? "");
        setError(null);
      } else if (d.status === "needs_captcha" && visitor) {
        setError("Garmin wants to see on its own page that you are a person, and this page cannot show you that. Please try again later.");
      } else if (d.status === "needs_captcha") {
        // Garmin wants a captcha the automated flow can't clear → manual ticket.
        setManual(true);
        setError(null);
      } else {
        onRefused(d, res.status);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitMfa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!mfaCode.trim()) {
      setError("Write the code first.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(withBasePath(routes.code), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionId, mfa_code: mfaCode.trim() }),
      });
      const d = (await res.json().catch(() => ({}))) as Reply;
      if (d.status === "connected") onSuccess();
      else onRefused(d, res.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitTicket(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const ticket = extractTicket(ticketUrl);
    if (!ticket) {
      setError("Paste the whole address after you signed in. It has ?ticket=ST- in it.");
      return;
    }
    setBusy(true);
    try {
      // Exchange the ticket for DI tokens: at the CF Worker, or on this server
      // when direct login is on, so the ticket goes nowhere but Garmin.
      const ex = await fetch(directLogin ? withBasePath("/api/garmin-ticket-exchange") : WORKER_EXCHANGE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket }),
      });
      const tokens = (await ex.json().catch(() => ({}))) as {
        di_token?: string;
        di_refresh_token?: string;
        di_client_id?: string;
        error?: string;
      };
      if (!ex.ok || !tokens.di_token || !tokens.di_refresh_token || !tokens.di_client_id) {
        setError(tokens.error ?? "That ticket could not be exchanged. Sign in again for a fresh one.");
        return;
      }
      const res = await fetch(withBasePath("/api/garmin-ticket"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokens: {
            di_token: tokens.di_token,
            di_refresh_token: tokens.di_refresh_token,
            di_client_id: tokens.di_client_id,
          },
        }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && d.ok) onSuccess();
      else setError(d.error ?? `Could not store the session (${res.status}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const said = error && (
    <p role="alert" className="font-[650] text-alarm">
      {error}
    </p>
  );

  // Mode 3: manual ticket-paste fallback
  if (manual) {
    return (
      <form onSubmit={submitTicket} className="space-y-4">
        <p>Garmin wants you to sign in on its own page.</p>
        <ol className="list-decimal space-y-1.5 pl-6">
          <li>
            <a href={GARMIN_SSO_URL} target="_blank" rel="noreferrer" className="link">
              Sign in to Garmin
            </a>{" "}
            in the new tab.
          </li>
          <li>When it is done, copy the whole address of that tab.</li>
          <li>Paste it here.</li>
        </ol>
        <input
          type="text"
          value={ticketUrl}
          onChange={(e) => setTicketUrl(e.target.value)}
          placeholder="https://sso.garmin.com/sso/embed?ticket=ST-…"
          className="field"
          aria-label="Garmin ticket URL"
        />
        <button type="submit" disabled={busy} className="btn w-full">
          {busy ? "Connecting" : "Connect"}
        </button>
        {said}
        <button type="button" onClick={() => { setManual(false); setError(null); }} disabled={busy} className="link">
          Use the password instead
        </button>
      </form>
    );
  }

  // Mode 2: verification code
  if (sessionId !== null) {
    return (
      <form onSubmit={submitMfa} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block">Garmin asks for a code. It is in your authenticator app, a text message or an email.</span>
          <input type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="Verification code" className="field" />
        </label>
        <button type="submit" disabled={busy} className="btn w-full">
          {busy ? "Trying the code" : "Send the code"}
        </button>
        {said}
        <button type="button" onClick={() => { setSessionId(null); setMfaCode(""); setError(null); }} disabled={busy} className="link">
          Start again
        </button>
      </form>
    );
  }

  // Mode 1: email + password
  return (
    <form onSubmit={startLogin} className="space-y-4">
      <input type="email" autoComplete="off" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Garmin email" className="field" aria-label="Garmin email" />
      <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Garmin password" className="field" aria-label="Garmin password" />
      <button type="submit" disabled={busy} className="btn w-full">
        {busy ? "Connecting" : connected ? "Sign in again" : "Connect Garmin"}
      </button>
      {okMsg && <p role="status">{okMsg}</p>}
      {said}
      <p className="text-[15px] leading-snug text-soft">
        {directLogin ? (
          "This server signs in to Garmin directly, so your password stays on your server and is never stored."
        ) : (
          <>
            Garmin blocks sign-in from cloud servers, so your email and password go once to a{" "}
            <a href="https://github.com/drkostas/garmin-auth/blob/main/worker/index.js" target="_blank" rel="noreferrer" className="link">
              Cloudflare Worker
            </a>{" "}
            that signs in and gives back only a token. It does not store or log your password.
          </>
        )}
      </p>
      {!visitor && (
        <button type="button" onClick={() => { setManual(true); setError(null); }} className="link text-left">
          It does not work, sign in on Garmin&apos;s site
        </button>
      )}
    </form>
  );
}
