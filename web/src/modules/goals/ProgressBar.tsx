/** A goal's progress: 8 px, ink on a pale track. Past the target the bar stays full while the percent keeps counting. */
export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  const filled = Math.min(percent, 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={filled}
      aria-valuetext={`${percent}%`}
      className="h-2 overflow-hidden rounded-full bg-ink/14"
    >
      <div
        className="h-full rounded-full bg-ink transition-[width] duration-300 motion-reduce:transition-none"
        style={{ width: `${filled}%` }}
      />
    </div>
  );
}
