/** The heart rate of a workout, from its first minute to its last. */
export function HeartLine({ samples }: { samples: readonly number[] }) {
  const [low, high] = [Math.min(...samples), Math.max(...samples)];
  const range = high - low || 1;
  const [w, h] = [1000, 200];
  // A watch writes a value every second. The screen cannot show more points than it is wide.
  const step = Math.max(1, Math.floor(samples.length / 500));
  const points = samples.filter((_, i) => i % step === 0 || i === samples.length - 1);
  const line = points
    .map((v, i) => `${((i / Math.max(1, points.length - 1)) * w).toFixed(1)},${(h - 8 - ((v - low) / range) * (h - 16)).toFixed(1)}`)
    .join("L");
  const average = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  return (
    <figure>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-[150px] w-full md:h-[200px]" role="img" aria-label={`Heart rate from ${low} to ${high} beats a minute, ${average} on average`}>
        <path d={`M0,${h}L${line}L${w},${h}Z`} fill="var(--floor-2)" />
        <path d={`M${line}`} fill="none" stroke="var(--on)" strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-3 flex flex-wrap gap-x-8 gap-y-1 tabular-nums">
        <span>Lowest {low}</span>
        <span>Average {average}</span>
        <span>Highest {high}</span>
        <span className="text-soft">beats a minute</span>
      </figcaption>
    </figure>
  );
}
