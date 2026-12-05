'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Ambulance,
  ArrowRight,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import { useActiveEmergency } from './ActiveEmergencyProvider';
import { buildReturnToAmbulanceSummary } from '@/lib/activeEmergency';

export function ReturnToAmbulanceBar() {
  const pathname = usePathname();
  const {
    activeEmergency,
    liveAmbulance,
    patientProgress,
    ambulanceTelemetry,
    effectiveProgressStatus,
  } = useActiveEmergency();

  if (!activeEmergency || pathname === '/hud') {
    return null;
  }

  const summary = buildReturnToAmbulanceSummary({
    emergency: activeEmergency,
    liveAmbulance,
    patientProgress,
    ambulanceTelemetry,
    progressStatus: effectiveProgressStatus,
  });

  const toneStyles =
    summary.tone === 'waiting'
      ? {
          shell:
            'border-red-400/50 bg-red-600 text-white shadow-[0_8px_24px_rgba(220,38,38,0.22)]',
          button: 'bg-white text-red-700 hover:bg-red-50',
          detail: 'text-white/90',
        }
      : summary.tone === 'completed'
        ? {
            shell:
              'border-emerald-400/50 bg-emerald-700 text-white shadow-[0_8px_24px_rgba(5,150,105,0.2)]',
            button: 'bg-white text-emerald-800 hover:bg-emerald-50',
            detail: 'text-white/90',
          }
        : {
            shell:
              'border-emerald-400/50 bg-emerald-600 text-white shadow-[0_8px_24px_rgba(16,185,129,0.22)]',
            button: 'bg-white text-emerald-800 hover:bg-emerald-50',
            detail: 'text-white/90',
          };

  const Icon =
    summary.tone === 'waiting'
      ? ShieldAlert
      : summary.tone === 'completed'
        ? CheckCircle2
        : Ambulance;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="return-to-ambulance-bar"
      className="mx-auto mt-2.5 w-full max-w-6xl px-3 sm:px-4"
    >
      <Link
        href="/hud"
        className={`flex min-h-[44px] items-center justify-between gap-3 rounded-2xl border px-3.5 py-2 transition-transform active:scale-[0.99] sm:px-4 ${toneStyles.shell}`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold leading-tight sm:text-sm">
              {summary.headline}
            </p>
            <p
              className={`truncate text-[11px] leading-tight sm:text-xs ${toneStyles.detail}`}
            >
              {summary.detail}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${toneStyles.button}`}
        >
          <span>{summary.ctaLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </Link>
    </div>
  );
}
