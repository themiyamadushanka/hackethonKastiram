import type { AmbulanceProgressStatus, EmergencyStatus } from './types';

export type HomePrimaryTone = 'blue' | 'emerald' | 'red';

export interface HomeHeroCtaInput {
  authReady: boolean;
  isSignedIn: boolean;
  activeEmergencyStatus: EmergencyStatus | null | undefined;
  progressStatus: AmbulanceProgressStatus | null | undefined;
}

export interface HomeHeroCtaState {
  showSignIn: boolean;
  primaryLabel: string;
  primaryTone: HomePrimaryTone;
  primaryHref: '/hud';
}

/**
 * Computes the Home hero CTA buttons from authentication and active emergency state.
 * - Hides the Sign In button while auth is resolving (prevents signed-in flash) and whenever signed in.
 * - Adapts the single primary CTA when a signed-in driver has an active SOS or dispatched ambulance.
 */
export function getHomeHeroCtaState({
  authReady,
  isSignedIn,
  activeEmergencyStatus,
  progressStatus,
}: HomeHeroCtaInput): HomeHeroCtaState {
  const showSignIn = authReady && !isSignedIn;

  if (isSignedIn && activeEmergencyStatus === 'DISPATCHED') {
    const isCompleted = progressStatus === 'COMPLETED';
    if (!isCompleted) {
      return {
        showSignIn: false,
        primaryLabel:
          progressStatus === 'ARRIVED'
            ? 'Ambulance Arrived · Open Live'
            : 'Open Live Ambulance',
        primaryTone: 'emerald',
        primaryHref: '/hud',
      };
    }
  }

  if (isSignedIn && activeEmergencyStatus === 'CRITICAL') {
    return {
      showSignIn: false,
      primaryLabel: 'View Active SOS',
      primaryTone: 'red',
      primaryHref: '/hud',
    };
  }

  return {
    showSignIn,
    primaryLabel: 'Launch Driver HUD',
    primaryTone: 'blue',
    primaryHref: '/hud',
  };
}
