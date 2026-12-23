export function getVersionInfo() {
  const commit =
    process.env.VERCEL_GIT_COMMIT_SHA ??
    process.env.HEVY2GARMIN_COMMIT_SHA ??
    null;

  return {
    commit,
    short: commit ? commit.slice(0, 7) : null,
    ref: process.env.VERCEL_GIT_COMMIT_REF ?? null,
    env: process.env.VERCEL_ENV ?? "self-hosted",
    // Distinguish an unknown commit from a known deployment.
    source: process.env.VERCEL_GIT_COMMIT_SHA
      ? "vercel"
      : process.env.HEVY2GARMIN_COMMIT_SHA
        ? "env"
        : "unknown",
  };
}
