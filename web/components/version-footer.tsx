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
  const label = [commit, version?.ref].filter(Boolean).join(", ") || "unknown";

  return (
    <footer className="edge flex flex-wrap items-baseline justify-between gap-x-10 gap-y-3 pt-16 pb-8 text-[15px] text-soft">
      <p>
        <a href="https://github.com/drkostas/soma" className="font-[650] text-on underline underline-offset-4">
          part of soma
        </a>
        <span className="ml-2">a self-hosted dashboard for Garmin, Hevy and Strava data</span>
      </p>
      <p>Version: {label}</p>
    </footer>
  );
}
