import Link from 'next/link';
import { ArrowRight, Eye, Mic, Radio } from 'lucide-react';

const BENTO_FEATURES = [
  {
    title: 'Vision Shield',
    description: '30 FPS eye & head-drop tracking.',
    metric: '30 FPS',
    icon: Eye,
  },
  {
    title: '10s Voice Check',
    description: 'Zero false alarms. Auto-cancels on wake.',
    metric: '10s Shield',
    icon: Mic,
  },
  {
    title: 'Live Hospital Sync',
    description: 'Real-time Firebase ER dispatch.',
    metric: '0s Relay',
    icon: Radio,
  },
] as const;

export default function LandingPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-7 sm:pt-10">
      {/* Apple Minimalist Hero */}
      <section className="mx-auto max-w-3xl text-center">
        <div className="inline-flex items-center rounded-full border border-black/5 bg-white/65 px-4 py-1.5 text-xs font-medium text-[#1D1D1F] backdrop-blur-md">
          Autonomous In-Car Safety OS
        </div>

        <h1 className="mt-4 text-balance text-4xl font-bold tracking-tight text-[#1D1D1F] sm:text-5xl lg:text-6xl">
          Zero-Second Emergency Response.
        </h1>

        <p className="mx-auto mt-3 max-w-xl text-base text-[#6E6E73] sm:text-lg">
          Real-time vision, voice &amp; hospital sync for every drive.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/hud"
            className="inline-flex items-center gap-2 rounded-full bg-[#0071E3] px-7 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED] whitespace-nowrap"
          >
            <span>Launch Driver HUD</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>

          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-full border border-black/10 bg-white/70 px-7 py-3 text-sm font-semibold text-[#1D1D1F] backdrop-blur-md transition-all hover:bg-white whitespace-nowrap"
          >
            Sign In
          </Link>
        </div>
      </section>

      {/* Architectural Cabin Glass Showcase */}
      <section aria-label="PulseShield Cabin Preview" className="mt-8">
        <div className="overflow-hidden rounded-3xl border border-white/80 bg-white/70 p-2 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:p-2.5">
          <div className="relative h-[220px] w-full overflow-hidden rounded-[20px] bg-gradient-to-br from-slate-200 via-sky-100 to-slate-100 sm:h-[280px] lg:h-[310px]">
            <img
              src="/images/pulseshield_cabin_hero.jpg"
              alt="PulseShield autonomous in-car medical monitoring cabin display"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#1D1D1F]/70 via-[#1D1D1F]/15 to-transparent" />
            <div className="absolute inset-x-5 bottom-4 flex flex-wrap items-end justify-between gap-4 text-white sm:inset-x-7 sm:bottom-6">
              <div>
                <p className="text-xs font-medium text-white/80">
                  Module 1 · Driver Webapp
                </p>
                <p className="mt-0.5 text-lg font-semibold tracking-tight sm:text-2xl">
                  Always watching. Never intrusive.
                </p>
              </div>
              <div className="hidden items-center gap-3 text-xs font-medium text-white/90 sm:flex">
                <span>FaceLandmarker</span>
                <span aria-hidden="true">·</span>
                <span>ER Triage AI</span>
                <span aria-hidden="true">·</span>
                <span>Cloud Firestore</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3-Card Glass Bento Strip */}
      <section
        aria-label="Core Safety Capabilities"
        className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-3"
      >
        {BENTO_FEATURES.map((feature) => {
          const Icon = feature.icon;
          return (
            <div
              key={feature.title}
              className="rounded-3xl border border-white/80 bg-white/70 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl transition-all duration-300 ease-out hover:bg-white/85 hover:shadow-[0_12px_40px_rgba(0,113,227,0.08)]"
            >
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="font-mono text-xs font-semibold text-[#6E6E73] tabular-nums">
                  {feature.metric}
                </span>
              </div>
              <h2 className="mt-5 text-lg font-semibold tracking-tight text-[#1D1D1F]">
                {feature.title}
              </h2>
              <p className="mt-1 text-sm text-[#6E6E73]">
                {feature.description}
              </p>
            </div>
          );
        })}
      </section>
    </div>
  );
}
