'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldPlus, ArrowRight, User } from 'lucide-react';
import { useAuth } from './AuthProvider';

const NAV_ITEMS = [
  { label: 'Home', href: '/' },
  { label: 'Live HUD', href: '/hud' },
  { label: 'Medical ID', href: '/profile' },
] as const;

export function Navbar() {
  const pathname = usePathname();
  const { session, syncStatus } = useAuth();

  const initials = session?.name
    ? session.name
        .split(' ')
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : null;

  return (
    <header className="sticky top-4 z-40 mx-auto w-full max-w-6xl px-4">
      <div className="flex items-center justify-between gap-2 rounded-full border border-white/80 bg-white/75 px-2.5 py-2 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:gap-4 sm:px-4">
        {/* Left: PulseShield Brand + Live Firebase Sync Pill */}
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/"
            aria-label="PulseShield Home"
            className="flex shrink-0 items-center gap-2 rounded-full py-0.5 pl-0.5 pr-1 text-base font-semibold text-[#1D1D1F] transition-opacity hover:opacity-80 whitespace-nowrap"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0071E3] text-white shadow-sm shadow-blue-500/30">
              <ShieldPlus className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="hidden sm:inline">PulseShield</span>
          </Link>

          <span
            className="hidden items-center gap-1.5 rounded-full border border-black/5 bg-white/60 px-2.5 py-1 text-xs font-medium text-[#1D1D1F] backdrop-blur-md whitespace-nowrap md:inline-flex"
            aria-label={
              syncStatus === 'Synced'
                ? 'Firebase Cloud Synced'
                : 'Demo Auth Mode'
            }
          >
            <span
              className={`h-2 w-2 rounded-full ${
                syncStatus === 'Synced' ? 'bg-emerald-500' : 'bg-[#0071E3]'
              }`}
              aria-hidden="true"
            />
            {syncStatus}
          </span>
        </div>

        {/* Center: Segmented Glass Links */}
        <nav
          aria-label="Primary"
          className="flex items-center gap-0.5 rounded-full border border-black/5 bg-black/[0.04] p-1 sm:gap-1"
        >
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors duration-200 whitespace-nowrap shrink-0 sm:px-4 sm:text-sm ${
                  active
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: User Avatar / Sign In + Launch HUD CTA */}
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/login"
            aria-label={session ? `Account: ${session.name}` : 'Sign In'}
            className="inline-flex items-center gap-2 rounded-full border border-black/5 bg-white/60 px-2.5 py-1.5 text-xs font-medium text-[#1D1D1F] backdrop-blur-md transition-all hover:bg-white/90 whitespace-nowrap shrink-0 sm:px-3 sm:text-sm"
          >
            {initials ? (
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1D1D1F] text-[11px] font-semibold text-white">
                {initials}
              </span>
            ) : (
              <User className="h-4 w-4 text-[#6E6E73]" aria-hidden="true" />
            )}
            <span className="hidden md:inline">
              {session ? session.name.split(' ')[0] : 'Sign In'}
            </span>
          </Link>

          <Link
            href="/hud"
            className="hidden items-center gap-1.5 rounded-full bg-[#0071E3] px-4 py-2 text-xs font-medium text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED] whitespace-nowrap shrink-0 sm:inline-flex sm:text-sm"
          >
            <span>Launch HUD</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}
