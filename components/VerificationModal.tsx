'use client';

import { ShieldCheck, Volume2 } from 'lucide-react';

interface VerificationModalProps {
  secondsLeft: number;
  totalSeconds: number;
  recoveryProgress: number;
  onCancel: () => void;
}

export function VerificationModal({
  secondsLeft,
  totalSeconds,
  recoveryProgress,
  onCancel,
}: VerificationModalProps) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.max(0, Math.min(1, secondsLeft / totalSeconds));
  const strokeOffset = circumference * (1 - ratio);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="verification-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D1D1F]/35 p-4 backdrop-blur-xl"
    >
      <div className="w-full max-w-md rounded-3xl border border-red-400/50 bg-white/85 p-8 text-center shadow-[0_24px_64px_rgba(239,68,68,0.22)] backdrop-blur-2xl">
        <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-red-400/30 bg-red-500/10 px-3.5 py-1 text-xs font-semibold text-red-700">
          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Voice Check Active</span>
        </div>

        <h2
          id="verification-modal-title"
          className="mt-4 text-2xl font-semibold tracking-tight text-[#1D1D1F]"
        >
          Are you okay?
        </h2>
        <p className="mt-1 text-sm text-[#6E6E73]">
          Tap cancel or sit upright with eyes open.
        </p>

        {/* Animated 10s SVG Circular Countdown */}
        <div className="relative mx-auto my-6 flex h-44 w-44 items-center justify-center">
          <svg
            className="h-44 w-44 -rotate-90"
            viewBox="0 0 160 160"
            aria-label={`${secondsLeft} seconds until emergency dispatch`}
          >
            <circle
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke="rgba(239, 68, 68, 0.14)"
              strokeWidth="12"
            />
            <circle
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke="#EF4444"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeOffset}
              className="transition-all duration-300 ease-linear"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              data-testid="countdown-value"
              className="font-mono text-5xl font-bold tracking-tight text-red-600 tabular-nums"
            >
              {secondsLeft}
            </span>
            <span className="mt-1 text-xs font-medium text-[#6E6E73]">
              seconds to ER alert
            </span>
          </div>
        </div>

        {/* Auto-cancel recovery bar when camera detects open eyes & upright head */}
        {recoveryProgress > 0 && (
          <div className="mb-5">
            <div className="mb-1 flex items-center justify-between text-xs font-medium text-emerald-700">
              <span>Wake recovery detected</span>
              <span className="font-mono tabular-nums">
                {Math.round(recoveryProgress * 100)}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-emerald-500/15">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-150"
                style={{ width: `${Math.min(100, recoveryProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onCancel}
          className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-emerald-400/50 bg-emerald-500 px-6 py-4 text-base font-semibold text-white shadow-lg shadow-emerald-500/30 transition-all duration-200 hover:bg-emerald-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/50"
        >
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          <span>I&apos;M OKAY — CANCEL</span>
        </button>

        <p className="mt-3 text-xs text-[#6E6E73]">
          Canceling aborts dispatch. Nothing is sent.
        </p>
      </div>
    </div>
  );
}
