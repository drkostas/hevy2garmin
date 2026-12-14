"use client";

import { useEffect, useState } from "react";
import { withBasePath } from "@/lib/base-path";

export type VersionInfo = {
  commit?: string | null;
  short?: string | null;
  ref?: string | null;
};

export function VersionFooterView({ version }: { version: VersionInfo | null }) {
  const commit = version?.short || version?.commit?.slice(0, 7) || "unknown";
  const ref = version?.ref || "unknown";

  return (
    <footer className="mt-8 border-t border-border pt-4 text-center text-xs text-text-muted">
      Version: {commit} · {ref}
    </footer>
  );
}

export function VersionFooter() {
  const [version, setVersion] = useState<VersionInfo | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetch(withBasePath("/api/version"), { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: VersionInfo | null) => {
        if (!cancelled) setVersion(data);
      })
      .catch(() => {
        if (!cancelled) setVersion(null);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return <VersionFooterView version={version} />;
}
