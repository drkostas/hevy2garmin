"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";

/** One change of the gym plan with one press. `to` is the page that shows the result, when it is another one. */
export function PlanButton({ path, method = "POST", body, children, waiting, className = "link cursor-pointer font-[650] disabled:opacity-55", to }: { path: string; method?: "POST" | "PUT"; body?: unknown; children: React.ReactNode; waiting?: string; className?: string; to?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function press() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath(path), { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      const ok = res.ok && d.ok;
      if (!ok) setError(d.error ?? `Request failed (${res.status}).`);
      if (ok && to) router.push(to);
      router.refresh();
    } catch {
      setError("The page did not answer. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <><button type="button" disabled={busy} onClick={press} className={className}>{(busy && waiting) || children}</button>{error && <span role="alert" className="text-alarm"> {error}</span>}</>;
}
