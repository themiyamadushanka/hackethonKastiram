'use client';

import Link from 'next/link';
import {
  Ambulance,
  ArrowRight,
  Eye,
  HeartPulse,
  History,
  Mic,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { useActiveEmergency } from './ActiveEmergencyProvider';
import { getHomeHeroCtaState, type HomePrimaryTone } from '@/lib/homeCta';

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Camera Watches While You Drive',
    summary:
      'Mount your phone facing you and open Driver HUD. It watches for prolonged eye closure, yawning, or head drop while keeping video private on your device.',
    detail: 'Private on-device watch',
  },
  {
    step: '02',
    title: '10-Second Voice Safety Check',
    summary:
      'If signs of drowsiness or fainting appear, PulseShield chimes and asks "Are you okay?" for 10 seconds. Wake up, sit up, or tap Cancel anytime to stop false alarms.',
    detail: '10s grace countdown',
  },
  {
    step: '03',
    title: 'Automatic SOS & Bystander Screen',
    summary:
      'If you cannot respond after 10 seconds, your GPS location and saved Medical ID are sent for help while a clear, voice-guided First-Aid screen opens on your phone.',
    detail: 'Instant SOS + GPS share',
  },
  {
    step: '04',
    title: 'Live Ambulance & Arrival Lock',
    summary:
      'Once an ambulance is assigned, track its live location, driver name, unit number, and ETA. Within 500 m of arrival, cancellation locks until the driver finishes the trip.',
    detail: '500 m safe arrival lock',
  },
] as const;

const PRIMARY_BUTTON_STYLES: Record<HomePrimaryTone, string> = {
  blue: 'bg-[#0071E3] text-white shadow-lg shadow-blue-500/25 hover:bg-[#0077ED]',
  emerald:
    'bg-[#059669] text-white shadow-lg shadow-emerald-600/25 hover:bg-[#047857]',
  red: 'bg-[#DC2626] text-white shadow-lg shadow-red-600/25 hover:bg-[#B91C1C]',
};

export function HomeLanding() {
  const { session, authReady } = useAuth();
  const { activeEmergency, effectiveProgressStatus } = useActiveEmergency();

  const ctaState = getHomeHeroCtaState({
    authReady,
    isSignedIn: Boolean(session),
    activeEmergencyStatus: activeEmergency?.status ?? null,
    progressStatus: effectiveProgressStatus,
  });

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-7 sm:px-6 sm:pt-10">
      {/* Auth-Aware Hero */}
      <section className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-medium tracking-wide text-[#6E6E73] sm:text-sm">
          In-Car Driver Safety
          <span className="mx-2 text-[#1D1D1F]/25" aria-hidden="true">
            ·
          </span>
          Hands-Free Emergency Response
        </p>

        <h1 className="mt-3 text-balance text-4xl font-bold tracking-tight text-[#1D1D1F] sm:text-5xl lg:text-6xl">
          Zero-Second Emergency Response.
        </h1>

        <p className="mx-auto mt-3.5 max-w-2xl text-base leading-relaxed text-[#6E6E73] sm:text-lg">
          Automatic drowsiness watch, a 10-second voice check, and live
          ambulance tracking built for everyday drives.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href={ctaState.primaryHref}
            className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-7 py-3 text-sm font-semibold transition-all duration-150 active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] focus-visible:ring-offset-2 ${PRIMARY_BUTTON_STYLES[ctaState.primaryTone]}`}
          >
            <span>{ctaState.primaryLabel}</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>

          {ctaState.showSignIn && (
            <Link
              href="/login"
              className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-black/10 bg-white/80 px-7 py-3 text-sm font-semibold text-[#1D1D1F] backdrop-blur-md transition-all duration-150 hover:bg-white active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] focus-visible:ring-offset-2"
            >
              Sign In
            </Link>
          )}
        </div>
      </section>

      {/* Driver-Friendly Cabin Preview */}
      <section aria-label="PulseShield Cabin Preview" className="mt-8 sm:mt-10">
        <div className="overflow-hidden rounded-3xl border border-white/80 bg-white/75 p-2 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:p-2.5">
          <div className="relative h-[220px] w-full overflow-hidden rounded-[20px] bg-gradient-to-br from-slate-200 via-sky-100 to-slate-100 sm:h-[280px] lg:h-[320px]">
            <img
              src="/images/pulseshield_cabin_hero.jpg"
              alt="PulseShield in-car driver safety display mounted in a vehicle cabin"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#1D1D1F]/80 via-[#1D1D1F]/25 to-transparent" />
            <div className="absolute inset-x-5 bottom-4 flex flex-wrap items-end justify-between gap-4 text-white sm:inset-x-7 sm:bottom-6">
              <div>
                <p className="text-xs font-medium text-white/85">
                  In-Car Safety Monitor
                </p>
                <p className="mt-0.5 text-lg font-semibold tracking-tight sm:text-2xl">
                  Always watching. Ready when you need help.
                </p>
              </div>
              <div className="hidden items-center gap-2.5 text-xs font-medium text-white/90 sm:flex">
                <span>Camera Watch</span>
                <span aria-hidden="true">·</span>
                <span>10s Voice Check</span>
                <span aria-hidden="true">·</span>
                <span>Live Ambulance</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Step-by-Step Driver Guide */}
      <section aria-labelledby="how-it-works-heading" className="mt-10 sm:mt-12">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#0071E3]">
              How PulseShield Works
            </p>
            <h2
              id="how-it-works-heading"
              className="mt-1 text-balance text-2xl font-bold tracking-tight text-[#1D1D1F] sm:text-3xl"
            >
              Four automatic steps from drive to rescue.
            </h2>
          </div>
          <p className="text-sm text-[#6E6E73]">
            No buttons needed if you fall asleep or faint behind the wheel.
          </p>
        </div>

        <ol className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {HOW_IT_WORKS_STEPS.map((item) => (
            <li
              key={item.step}
              className="flex flex-col justify-between rounded-3xl border border-white/80 bg-white/75 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:p-6"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-[#0071E3] tabular-nums">
                    {item.step}
                  </span>
                  <span className="text-xs font-medium text-[#6E6E73] tabular-nums">
                    {item.detail}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-semibold tracking-tight text-[#1D1D1F]">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#6E6E73]">
                  {item.summary}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Key Features Built for Drivers (Asymmetric Bento) */}
      <section aria-labelledby="key-features-heading" className="mt-10 sm:mt-12">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#0071E3]">
              Built for Every Trip
            </p>
            <h2
              id="key-features-heading"
              className="mt-1 text-balance text-2xl font-bold tracking-tight text-[#1D1D1F] sm:text-3xl"
            >
              What stays active on your phone.
            </h2>
          </div>
          <p className="text-sm text-[#6E6E73]">
            Quick access to live tracking, medical details, and past trips.
          </p>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-12">
          {/* Featured Wide Card 1: Live Ambulance & Safe Lock */}
          <div className="flex flex-col justify-between rounded-3xl border border-white/80 bg-white/75 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl md:col-span-7">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#059669]/10 text-[#059669]">
                  <Ambulance className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-xs font-medium text-[#6E6E73] tabular-nums">
                  Live GPS · 500 m Cancel Lock
                </span>
              </div>
              <h3 className="mt-5 text-lg font-semibold tracking-tight text-[#1D1D1F]">
                Live Ambulance Tracking &amp; Session Lock
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#6E6E73]">
                While waiting for help, your screen shows a clean waiting status
                with no distracting map. As soon as an ambulance is assigned,
                live movement, driver info, and ETA appear—and stay locked even
                if you refresh or switch tabs until the driver ends the trip.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-black/5">
              <Link
                href="/hud"
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0071E3] transition-colors hover:text-[#0077ED] whitespace-nowrap"
              >
                <span>
                  {activeEmergency && activeEmergency.status !== 'RESOLVED'
                    ? 'Return to Active Alert'
                    : 'Open Driver HUD'}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* Card 2: Bystander First-Aid & Voice Guide */}
          <div className="flex flex-col justify-between rounded-3xl border border-white/80 bg-white/75 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl md:col-span-5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#DC2626]/10 text-[#DC2626]">
                  <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-xs font-medium text-[#6E6E73]">
                  Spoken First-Aid
                </span>
              </div>
              <h3 className="mt-5 text-lg font-semibold tracking-tight text-[#1D1D1F]">
                Bystander First-Aid &amp; Voice Alerts
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#6E6E73]">
                If someone stops to help you, your phone displays your blood
                type, allergies, medical conditions, and emergency contact in
                large readable text and reads safety instructions out loud.
              </p>
            </div>
            <div className="mt-5 flex items-center gap-4 border-t border-black/5 pt-4 text-xs font-medium text-[#6E6E73]">
              <span className="inline-flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                Hands-free detection
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Mic className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                Clear voice prompts
              </span>
            </div>
          </div>

          {/* Card 3: Saved Medical ID */}
          <div className="flex flex-col justify-between rounded-3xl border border-white/80 bg-white/75 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl md:col-span-5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
                  <HeartPulse className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-xs font-medium text-[#6E6E73]">
                  Ready Before You Drive
                </span>
              </div>
              <h3 className="mt-5 text-lg font-semibold tracking-tight text-[#1D1D1F]">
                Saved Medical ID Profile
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#6E6E73]">
                Enter your blood type, allergies, medical conditions, and
                emergency contact once so ambulance crews and nearby helpers
                immediately have accurate details.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-black/5">
              <Link
                href="/profile"
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0071E3] transition-colors hover:text-[#0077ED] whitespace-nowrap"
              >
                <span>Open Medical ID</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* Featured Wide Card 4: Trip & SOS Activities History */}
          <div className="flex flex-col justify-between rounded-3xl border border-white/80 bg-white/75 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl md:col-span-7">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
                  <History className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-xs font-medium text-[#6E6E73]">
                  Automatic Timeline
                </span>
              </div>
              <h3 className="mt-5 text-lg font-semibold tracking-tight text-[#1D1D1F]">
                Trip &amp; SOS Activities History
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#6E6E73]">
                Every SOS alert, assigned ambulance unit, near-arrival update,
                cancellation, and completed emergency trip is logged
                automatically in your Activities tab so you can review past
                incidents anytime.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-black/5">
              <Link
                href="/activities"
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0071E3] transition-colors hover:text-[#0077ED] whitespace-nowrap"
              >
                <span>View Activities</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Full Emergency Ecosystem Callout */}
      <section
        aria-labelledby="full-system-heading"
        className="mt-10 sm:mt-12"
      >
        <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-white/80 bg-white/75 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:flex-row sm:items-center sm:p-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#0071E3]">
              Connected Emergency Network
            </p>
            <h2
              id="full-system-heading"
              className="mt-1 text-balance text-2xl font-bold tracking-tight text-[#1D1D1F]"
            >
              See how the entire rescue pipeline works together.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#6E6E73]">
              Explore the Admin Control Room with AI Autopilot dispatch and
              download the Ambulance Responder App to test the full end-to-end
              emergency workflow.
            </p>
          </div>

          <Link
            href="/system"
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#0071E3] px-7 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all duration-150 hover:bg-[#0077ED] active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] focus-visible:ring-offset-2"
          >
            <span>Try Full System</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}
