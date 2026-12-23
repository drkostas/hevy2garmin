export type VersionInfo = {
  commit?: string | null;
  short?: string | null;
  ref?: string | null;
};

export function VersionFooterView({
  version,
}: {
  version: VersionInfo | null;
}) {
  const commit = version?.short || version?.commit?.slice(0, 7);
  const ref = version?.ref;
  const label = [commit, ref].filter(Boolean).join(" · ") || "unknown";

  return (
    <footer className="mt-8 border-t border-border pt-4 text-center text-xs text-text-muted">
      Version: {label}
    </footer>
  );
}
