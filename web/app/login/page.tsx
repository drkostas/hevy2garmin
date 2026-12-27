"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CableCar } from "@/components/look/pictures";
import { Scene } from "@/components/look/scene";
import { withBasePath } from "@/lib/base-path";

function LoginForm() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const params = useSearchParams();
  // Surface a server-provided ?error= on first render (e.g. an expired session
  // redirect), matching the Python login form's error passthrough.
  const initialError = params.get("error") ?? "";
  const [shownInitial, setShownInitial] = useState(false);
  if (initialError && !shownInitial) {
    setShownInitial(true);
    setError(initialError);
  }

  function safeNext(raw: string | null): string {
    if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
    return raw;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const next = safeNext(params.get("next"));
    try {
      const res = await fetch(withBasePath(`/api/login?next=${encodeURIComponent(next)}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; next?: string; error?: string };
      if (res.ok && data.ok) {
        router.push(safeNext(data.next ?? next));
        router.refresh();
      } else {
        // Server message covers both "Incorrect password" and the rate-limit
        // "Too many attempts. Try again in …" cooldown (HTTP 429).
        setError(data.error ?? "Incorrect password");
        setLoading(false);
      }
    } catch {
      setError("Something went wrong. Try again.");
      setLoading(false);
    }
  }

  return (
    <Scene title="hevy2garmin" under="Your workouts travel from Hevy to Garmin." picture={<CableCar hevy garmin />}>
      <form onSubmit={onSubmit} className="mx-auto w-full space-y-4 px-6 pt-10 md:max-w-[380px] md:px-0 md:pt-12">
        <label className="block">
          <span className="mb-1.5 block">Your password</span>
          <input type="password" autoComplete="current-password" data-testid="login-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="field" />
        </label>
        {error && (
          <p role="alert" className="font-[650] text-alarm">
            {error}
          </p>
        )}
        <button type="submit" data-testid="login-submit" disabled={loading || password.length === 0} className="btn w-full">
          {loading ? "Signing in" : "Sign in"}
        </button>
      </form>
    </Scene>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
