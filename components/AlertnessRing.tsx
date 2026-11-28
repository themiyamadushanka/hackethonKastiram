'use client';

interface AlertnessRingProps {
  score: number;
  blinksPerMin: number;
  statusLabel: string;
}

export function AlertnessRing({
  score,
  blinksPerMin,
  statusLabel,
}: AlertnessRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    clamped >= 75 ? '#0071E3' : clamped >= 45 ? '#F59E0B' : '#EF4444';

  return (
    <div className="rounded-3xl border border-white/80 bg-white/70 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl transition-all duration-300 ease-out hover:bg-white/85 hover:shadow-[0_12px_40px_rgba(0,113,227,0.08)]">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#1D1D1F]">Alertness</h2>
        <span className="text-xs font-medium text-[#6E6E73]">{statusLabel}</span>
      </div>

      <div className="mt-4 flex items-center gap-5">
        <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
          <svg
            className="h-28 w-28 -rotate-90"
            viewBox="0 0 120 120"
            role="img"
            aria-label={`Driver alertness ${clamped} percent`}
          >
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="rgba(29, 29, 31, 0.08)"
              strokeWidth="10"
            />
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={strokeColor}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              className="transition-[stroke-dashoffset] duration-300 ease-out"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-2xl font-bold tracking-tight text-[#1D1D1F] tabular-nums">
              {clamped}%
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div>
            <p className="text-xs text-[#6E6E73]">Blink Cadence</p>
            <p className="font-mono text-lg font-semibold text-[#1D1D1F] tabular-nums">
              Blinks: {blinksPerMin}/min
            </p>
          </div>
          <div className="h-px bg-black/5" />
          <p className="text-xs font-medium text-[#6E6E73]">
            {clamped >= 75
              ? 'Optimal focus'
              : clamped >= 45
                ? 'Fatigue signs'
                : 'Unresponsive'}
          </p>
        </div>
      </div>
    </div>
  );
}
