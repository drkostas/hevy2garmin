"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { withBasePath } from "@/lib/base-path";

/** Fifty workouts a step, so this is a history of ten thousand. */
const MAX_STEPS = 200;

/**
 * Reads new workouts, and the older ones that were never read, from Hevy after the page is there
 * (#917). The page never waits for Hevy: it draws what is known, and draws again when more is.
 * It asks for nothing when `stale` is false, and an answer that fails changes nothing.
 */
export function ReadSets({ stale, count }: { stale: boolean; count: number }) {
  const router = useRouter();
  const [read, setRead] = useState<number | null>(null);

  useEffect(() => {
    if (!stale) return;
    let here = true;
    void (async () => {
      let known = count;
      for (let i = 0; i < MAX_STEPS && here; i++) {
        const res = await fetch(withBasePath("/api/workout-sets"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "read" }),
        }).catch(() => null);
        const d = (await res?.json().catch(() => null)) as { ok?: boolean; complete?: boolean; enabled?: boolean; count?: number } | null | undefined;
        if (!here || !d?.ok) break;
        const more = (d.count ?? 0) !== known;
        known = d.count ?? 0;
        // The first pages of the history are the newest, so they are drawn at once.
        if (more && i === 0) router.refresh();
        if (d.complete || d.enabled === false) {
          if (more && i > 0) router.refresh();
          break;
        }
        setRead(known);
      }
      if (here) setRead(null);
    })();
    return () => {
      here = false;
    };
    // Once for each visit. A refresh changes `count`, and that is no reason to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (read === null) return null;
  return (
    <p className="edge pt-6 text-soft" role="status">
      Your older workouts arrive from Hevy, {read} so far.
    </p>
  );
}
