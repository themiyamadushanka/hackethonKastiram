import test from 'node:test';
import assert from 'node:assert/strict';
import { getHomeHeroCtaState } from './homeCta';

test('hides Sign In while auth is still initializing to avoid flicker', () => {
  const state = getHomeHeroCtaState({
    authReady: false,
    isSignedIn: false,
    activeEmergencyStatus: null,
    progressStatus: null,
  });

  assert.equal(state.showSignIn, false);
  assert.equal(state.primaryLabel, 'Launch Driver HUD');
  assert.equal(state.primaryTone, 'blue');
});

test('shows Sign In when auth is ready and user is signed out', () => {
  const state = getHomeHeroCtaState({
    authReady: true,
    isSignedIn: false,
    activeEmergencyStatus: null,
    progressStatus: null,
  });

  assert.equal(state.showSignIn, true);
  assert.equal(state.primaryLabel, 'Launch Driver HUD');
  assert.equal(state.primaryTone, 'blue');
});

test('hides Sign In when user is signed in without an active emergency', () => {
  const state = getHomeHeroCtaState({
    authReady: true,
    isSignedIn: true,
    activeEmergencyStatus: null,
    progressStatus: null,
  });

  assert.equal(state.showSignIn, false);
  assert.equal(state.primaryLabel, 'Launch Driver HUD');
  assert.equal(state.primaryTone, 'blue');
});

test('adapts primary CTA to View Active SOS while waiting for ambulance allocation', () => {
  const state = getHomeHeroCtaState({
    authReady: true,
    isSignedIn: true,
    activeEmergencyStatus: 'CRITICAL',
    progressStatus: null,
  });

  assert.equal(state.showSignIn, false);
  assert.equal(state.primaryLabel, 'View Active SOS');
  assert.equal(state.primaryTone, 'red');
});

test('adapts primary CTA to Open Live Ambulance when an ambulance is dispatched', () => {
  const enRoute = getHomeHeroCtaState({
    authReady: true,
    isSignedIn: true,
    activeEmergencyStatus: 'DISPATCHED',
    progressStatus: 'EN_ROUTE',
  });
  assert.equal(enRoute.showSignIn, false);
  assert.equal(enRoute.primaryLabel, 'Open Live Ambulance');
  assert.equal(enRoute.primaryTone, 'emerald');

  const arrived = getHomeHeroCtaState({
    authReady: true,
    isSignedIn: true,
    activeEmergencyStatus: 'DISPATCHED',
    progressStatus: 'ARRIVED',
  });
  assert.equal(arrived.showSignIn, false);
  assert.equal(arrived.primaryLabel, 'Ambulance Arrived · Open Live');
  assert.equal(arrived.primaryTone, 'emerald');
});

test('returns to normal Launch Driver HUD once emergency is resolved or completed', () => {
  const resolved = getHomeHeroCtaState({
    authReady: true,
    isSignedIn: true,
    activeEmergencyStatus: 'RESOLVED',
    progressStatus: 'COMPLETED',
  });

  assert.equal(resolved.showSignIn, false);
  assert.equal(resolved.primaryLabel, 'Launch Driver HUD');
  assert.equal(resolved.primaryTone, 'blue');
});
