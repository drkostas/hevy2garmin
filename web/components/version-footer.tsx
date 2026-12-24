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
      <p className="mb-2">
        <a
          href="https://github.com/drkostas/soma"
          className="inline-block rounded bg-teal/20 px-2 py-0.5 font-medium text-teal"
        >
          part of soma
        </a>{" "}
        <span className="mt-1.5 block sm:mt-0 sm:inline">
          a self-hosted dashboard for Garmin, Hevy and Strava data
        </span>
      </p>
      Version: {label}
    </footer>
  );
}
