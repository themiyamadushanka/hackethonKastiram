import Link from 'next/link';
import { ArrowLeft, ShieldAlert } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center justify-center px-4">
      <div className="w-full rounded-3xl border border-white/80 bg-white/75 p-8 text-center shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
          Page Not Found
        </h1>
        <p className="mt-1.5 text-sm text-[#6E6E73]">
          Return to PulseShield to resume monitoring.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white/80 px-5 py-2.5 text-sm font-medium text-[#1D1D1F] transition-all hover:bg-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Home</span>
          </Link>
          <Link
            href="/hud"
            className="inline-flex items-center rounded-full bg-[#0071E3] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED]"
          >
            Launch HUD
          </Link>
        </div>
      </div>
    </div>
  );
}
