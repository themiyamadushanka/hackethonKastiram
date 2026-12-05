'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  Ambulance,
  HeartPulse,
  History,
  Home,
  ShieldPlus,
  User,
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { useActiveEmergency } from './ActiveEmergencyProvider';

const NAV_ITEMS = [
  { label: 'Home', mobileLabel: 'Home', href: '/', Icon: Home },
  { label: 'Live HUD', mobileLabel: 'Live HUD', href: '/hud', Icon: Activity },
  {
    label: 'Activities',
    mobileLabel: 'Activities',
    href: '/activities',
    Icon: History,
  },
  {
    label: 'Medical ID',
    mobileLabel: 'Medical ID',
    href: '/profile',
    Icon: HeartPulse,
  },
] as const;

export function Navbar() {
  const pathname = usePathname();
  const { session, syncStatus } = useAuth();
  const { activeEmergency, emergencyMapVisibility } = useActiveEmergency();

  const hasActiveEmergency = Boolean(activeEmergency);
  const emergencyIsDispatched =
    emergencyMapVisibility === 'live_map' ||
    emergencyMapVisibility === 'completed';

  const initials = session?.name
    ? session.name
        .split(' ')
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : null;

  return (
    <>
      {/* Top Bar: Slim Mobile Header (< md) & 3-Zone Desktop Glass Bar (md+) */}
      <header className="sticky top-0 z-40 w-full border-b border-black/[0.06] bg-white/85 backdrop-blur-2xl md:top-4 md:mx-auto md:max-w-6xl md:border-b-0 md:bg-transparent md:px-4 md:backdrop-blur-none">
        <div className="flex h-[52px] items-center justify-between gap-3 px-4 md:h-auto md:gap-6 md:rounded-full md:border md:border-white/80 md:bg-white/80 md:px-4 md:py-2 md:shadow-[0_8px_32px_rgba(0,0,0,0.04)] md:backdrop-blur-2xl">
          {/* Zone 1: Brand Wordmark + Live Sync State */}
          <div className="flex shrink-0 items-center gap-2.5">
            <Link
              href="/"
              aria-label="PulseShield Home"
              className="flex min-h-[44px] shrink-0 items-center gap-2 text-base font-semibold tracking-tight text-[#1D1D1F] transition-opacity hover:opacity-80 whitespace-nowrap md:min-h-0"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0071E3] text-white shadow-sm shadow-blue-500/30">
                <ShieldPlus className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>PulseShield</span>
            </Link>

            <span
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73] whitespace-nowrap"
              aria-label={
                syncStatus === 'Synced'
                  ? 'Firebase Cloud Synced'
                  : 'Demo Auth Mode'
              }
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  syncStatus === 'Synced' ? 'bg-emerald-500' : 'bg-[#0071E3]'
                }`}
                aria-hidden="true"
              />
              <span>{syncStatus}</span>
            </span>
          </div>

          {/* Zone 2: Desktop Segmented Glass Navigation (Hidden on Mobile — Mobile uses iOS Bottom Tab Bar) */}
          <nav
            aria-label="Primary"
            className="hidden items-center gap-1 rounded-full border border-black/5 bg-black/[0.04] p-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              const isEmergencyHud = item.href === '/hud' && hasActiveEmergency;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition-colors duration-200 whitespace-nowrap shrink-0 ${
                    active
                      ? isEmergencyHud
                        ? emergencyIsDispatched
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'bg-red-600 text-white shadow-sm'
                        : 'bg-white text-[#1D1D1F] shadow-sm'
                      : isEmergencyHud
                        ? emergencyIsDispatched
                          ? 'text-emerald-700 hover:bg-emerald-500/10'
                          : 'text-red-700 hover:bg-red-500/10'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {isEmergencyHud && (
                    <Ambulance className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{isEmergencyHud ? 'Live SOS' : item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Zone 3: Single Clean Account / Sign In Action (Unusable Launch HUD button removed) */}
          <div className="flex shrink-0 items-center">
            <Link
              href="/login"
              aria-label={session ? `Account: ${session.name}` : 'Sign In'}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-full border border-black/[0.06] bg-white/80 px-2.5 py-1.5 text-xs font-medium text-[#1D1D1F] backdrop-blur-md transition-all hover:bg-white whitespace-nowrap shrink-0 md:min-h-0 md:min-w-0 md:px-3.5 md:text-sm"
            >
              {initials ? (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1D1D1F] text-[11px] font-semibold text-white md:h-6 md:w-6">
                  {initials}
                </span>
              ) : (
                <User className="h-4 w-4 text-[#6E6E73]" aria-hidden="true" />
              )}
              <span className="max-w-[92px] truncate sm:max-w-[120px]">
                {session ? session.name.split(' ')[0] : 'Sign In'}
              </span>
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile Fixed iOS Bottom Tab Bar (< md) */}
      <nav
        aria-label="Mobile Navigation"
        data-testid="mobile-bottom-tab-bar"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-black/[0.08] bg-white/92 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(0,0,0,0.06)] backdrop-blur-2xl md:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-4 items-center px-1">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            const isEmergencyHud = item.href === '/hud' && hasActiveEmergency;
            const TabIcon = isEmergencyHud ? Ambulance : item.Icon;

            const activeColor = isEmergencyHud
              ? emergencyIsDispatched
                ? 'text-emerald-600'
                : 'text-red-600'
              : 'text-[#0071E3]';

            const inactiveColor = isEmergencyHud
              ? emergencyIsDispatched
                ? 'text-emerald-700'
                : 'text-red-600'
              : 'text-[#6E6E73]';

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 transition-colors active:scale-95 ${
                  active ? activeColor : inactiveColor
                }`}
              >
                <span
                  className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                    active
                      ? isEmergencyHud
                        ? emergencyIsDispatched
                          ? 'bg-emerald-500/15'
                          : 'bg-red-500/15'
                        : 'bg-[#0071E3]/12'
                      : ''
                  }`}
                >
                  <TabIcon className="h-[21px] w-[21px]" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-medium leading-none tracking-tight whitespace-nowrap">
                  {isEmergencyHud ? 'Live SOS' : item.mobileLabel}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
