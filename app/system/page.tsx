import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Ambulance,
  ArrowLeft,
  Bot,
  Download,
  ExternalLink,
  MonitorCheck,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Full System — PulseShield',
  description:
    'Explore the PulseShield Admin Control Room web app with AI Autopilot dispatch and download the Ambulance Responder App.',
};

const ADMIN_WEBAPP_URL = 'https://pulseshieldadmin.vercel.app/';
const AMBULANCE_APP_URL =
  'https://drive.google.com/file/d/1RX1kTkNb1KKBB8IjuuqI2P4cmkTZfhws/view?usp=drivesdk';

export default function FullSystemPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      {/* Return Link */}
      <div>
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-[#6E6E73] transition-colors hover:text-[#1D1D1F] whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Back to Home</span>
        </Link>
      </div>

      {/* Page Intro */}
      <section className="mt-4 max-w-3xl">
        <p className="text-xs font-medium tracking-wide text-[#6E6E73] sm:text-sm">
          Driver App
          <span className="mx-2 text-[#1D1D1F]/25" aria-hidden="true">
            ·
          </span>
          Admin Control Room
          <span className="mx-2 text-[#1D1D1F]/25" aria-hidden="true">
            ·
          </span>
          Ambulance Dispatch
        </p>
        <h1 className="mt-2.5 text-balance text-3xl font-bold tracking-tight text-[#1D1D1F] sm:text-4xl lg:text-5xl">
          Try the Full PulseShield System.
        </h1>
        <p className="mt-3 text-base leading-relaxed text-[#6E6E73] sm:text-lg">
          When an SOS alert is triggered from the Driver HUD, it flows directly
          to the Admin Control Room and dispatches an ambulance responder unit
          in real time.
        </p>
      </section>

      {/* Two Core System Modules */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-stretch">
        {/* 01. Admin Control Room Web App */}
        <section
          aria-labelledby="admin-webapp-heading"
          className="flex flex-col justify-between rounded-3xl border border-white/80 bg-white/80 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:p-8"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
                <MonitorCheck className="h-6 w-6" aria-hidden="true" />
              </div>
              <span className="font-mono text-xs font-semibold text-[#6E6E73] tabular-nums">
                01 · Control Room Web App
              </span>
            </div>

            <h2
              id="admin-webapp-heading"
              className="mt-5 text-balance text-2xl font-semibold tracking-tight text-[#1D1D1F]"
            >
              Admin Control Room &amp; AI Autopilot
            </h2>

            <p className="mt-3 text-sm leading-relaxed text-[#6E6E73] sm:text-base">
              The Admin web app receives live SOS notifications the moment a
              driver needs help, showing their GPS location, Medical ID, and
              alert details. Operators can review and dispatch an ambulance
              immediately—or turn on{' '}
              <strong className="font-semibold text-[#1D1D1F]">
                AI Autopilot Mode
              </strong>{' '}
              to automate verification and ambulance assignment automatically
              when needed.
            </p>

            <div className="mt-5 border-t border-black/5 pt-4 text-xs text-[#6E6E73] sm:text-sm">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 shrink-0 text-[#0071E3]" aria-hidden="true" />
                <span>
                  Supports manual operator review and automated AI Autopilot
                  dispatch
                </span>
              </div>
            </div>
          </div>

          <div className="mt-7">
            <a
              href={ADMIN_WEBAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#0071E3] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all duration-150 hover:bg-[#0077ED] active:scale-[0.98] whitespace-nowrap sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] focus-visible:ring-offset-2"
            >
              <span>Try Control Room</span>
              <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </section>

        {/* 02. Ambulance Responder App */}
        <section
          aria-labelledby="ambulance-app-heading"
          className="flex flex-col justify-between rounded-3xl border border-white/80 bg-white/80 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:p-8"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#059669]/10 text-[#059669]">
                <Ambulance className="h-6 w-6" aria-hidden="true" />
              </div>
              <span className="font-mono text-xs font-semibold text-[#6E6E73] tabular-nums">
                02 · Responder Mobile App
              </span>
            </div>

            <h2
              id="ambulance-app-heading"
              className="mt-5 text-balance text-2xl font-semibold tracking-tight text-[#1D1D1F]"
            >
              Ambulance Responder App
            </h2>

            <p className="mt-3 text-sm leading-relaxed text-[#6E6E73] sm:text-base">
              Once the Admin Control Room confirms an incident is a critical
              event, it dispatches the assignment directly to the Ambulance App.
              Paramedics receive the driver&apos;s exact location, medical
              profile, and route guidance, while sharing live ambulance tracking
              back to the driver&apos;s screen until arrival.
            </p>

            <div className="mt-5 border-t border-black/5 pt-4 text-xs text-[#6E6E73] sm:text-sm">
              <span>
                Receives confirmed critical dispatches
                <span className="mx-2 text-[#1D1D1F]/25" aria-hidden="true">
                  ·
                </span>
                Streams live arrival updates
              </span>
            </div>
          </div>

          <div className="mt-7">
            <a
              href={AMBULANCE_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#1D1D1F] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-black/15 transition-all duration-150 hover:bg-[#333336] active:scale-[0.98] whitespace-nowrap sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1D1F] focus-visible:ring-offset-2"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Download Ambulance App</span>
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
