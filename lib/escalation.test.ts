import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_TRACKER_STATE,
  LEFT_EYE_INDICES,
  RIGHT_EYE_INDICES,
  calculateAlertnessScore,
  computeEyeAspectRatio,
  evaluateVisionFrame,
  formatDistanceKm,
  formatEtaMinutes,
  rankHospitalsByRoadDistance,
  validateMedicalProfile,
  buildFirstAidSpeechScript,
  type NormalizedLandmark,
} from './escalation';

function makeMockEyeLandmarks(verticalGap: number): NormalizedLandmark[] {
  const pts: NormalizedLandmark[] = Array.from({ length: 400 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
  }));
  // Horizontal width in normalized x = 0.06 (with 16:9 aspect -> 0.1067)
  pts[LEFT_EYE_INDICES.outer] = { x: 0.34, y: 0.45 };
  pts[LEFT_EYE_INDICES.inner] = { x: 0.40, y: 0.45 };
  for (const idx of LEFT_EYE_INDICES.upper) {
    pts[idx] = { x: 0.37, y: 0.45 - verticalGap / 2 };
  }
  for (const idx of LEFT_EYE_INDICES.lower) {
    pts[idx] = { x: 0.37, y: 0.45 + verticalGap / 2 };
  }

  pts[RIGHT_EYE_INDICES.inner] = { x: 0.60, y: 0.45 };
  pts[RIGHT_EYE_INDICES.outer] = { x: 0.66, y: 0.45 };
  for (const idx of RIGHT_EYE_INDICES.upper) {
    pts[idx] = { x: 0.63, y: 0.45 - verticalGap / 2 };
  }
  for (const idx of RIGHT_EYE_INDICES.lower) {
    pts[idx] = { x: 0.63, y: 0.45 + verticalGap / 2 };
  }
  return pts;
}

test('computeEyeAspectRatio accurately distinguishes open vs closed eyelids with aspect correction', () => {
  const openPts = makeMockEyeLandmarks(0.032);
  const closedPts = makeMockEyeLandmarks(0.01);

  const openEar = computeEyeAspectRatio(openPts, 16 / 9);
  const closedEar = computeEyeAspectRatio(closedPts, 16 / 9);

  assert.ok(openEar && openEar.avgEar > 0.25);
  assert.ok(closedEar && closedEar.avgEar < 0.15);
});

test('Eye closure triggers reliably via EAR even when blendshapes read moderate (e.g. glasses/lighting)', () => {
  let state = INITIAL_TRACKER_STATE;
  // Blendshapes only read 0.36/0.35 (would have failed old 0.55 threshold), while EAR is 0.14 (closed)
  const r1 = evaluateVisionFrame(state, {
    eyeBlinkLeft: 0.36,
    eyeBlinkRight: 0.35,
    leftEar: 0.14,
    rightEar: 0.14,
    jawOpen: 0.05,
    headPitchDeg: 3,
    deltaMs: 200,
  });
  assert.equal(r1.eyesClosed, true);
  assert.equal(r1.nextState.eyesClosedMs, 200);
});

test('Single-frame jitter does NOT wipe accumulated eye-closure duration', () => {
  let state = INITIAL_TRACKER_STATE;
  // Accumulate 1400ms closed
  for (let i = 0; i < 7; i += 1) {
    state = evaluateVisionFrame(state, {
      eyeBlinkLeft: 0.65,
      eyeBlinkRight: 0.62,
      leftEar: 0.13,
      rightEar: 0.13,
      jawOpen: 0.05,
      headPitchDeg: 3,
      deltaMs: 200,
    }).nextState;
  }
  assert.equal(state.eyesClosedMs, 1400);

  // One noisy 50ms frame dips open -> hysteresis & grace window preserve closure duration
  const jitter = evaluateVisionFrame(state, {
    eyeBlinkLeft: 0.15,
    eyeBlinkRight: 0.15,
    leftEar: 0.27,
    rightEar: 0.27,
    jawOpen: 0.05,
    headPitchDeg: 3,
    deltaMs: 50,
  });
  assert.ok(jitter.nextState.eyesClosedMs >= 1400);

  // Resume closed for 200ms -> crosses 1500ms Stage 1 Drowsy Warning!
  const next = evaluateVisionFrame(jitter.nextState, {
    eyeBlinkLeft: 0.7,
    eyeBlinkRight: 0.7,
    leftEar: 0.12,
    rightEar: 0.12,
    jawOpen: 0.05,
    headPitchDeg: 3,
    deltaMs: 200,
  });
  assert.equal(next.nextState.stage, 'DROWSY_WARNING');
  assert.equal(next.shouldTriggerDrowsyToast, true);

  // Opening eyes continuously for > 300ms cleanly resets eyesClosedMs to 0
  let openState = next.nextState;
  for (let i = 0; i < 4; i += 1) {
    openState = evaluateVisionFrame(openState, {
      eyeBlinkLeft: 0.05,
      eyeBlinkRight: 0.05,
      leftEar: 0.3,
      rightEar: 0.3,
      jawOpen: 0.05,
      headPitchDeg: 3,
      deltaMs: 120,
    }).nextState;
  }
  assert.equal(openState.eyesClosedMs, 0);
  assert.equal(openState.stage, 'MONITORING');
});

test('Stage 1 fatigue triggers immediately on yawn above 0.5 jawOpen', () => {
  const result = evaluateVisionFrame(INITIAL_TRACKER_STATE, {
    eyeBlinkLeft: 0.1,
    eyeBlinkRight: 0.1,
    jawOpen: 0.62,
    headPitchDeg: 4,
    deltaMs: 100,
  });

  assert.equal(result.yawning, true);
  assert.equal(result.nextState.stage, 'DROWSY_WARNING');
  assert.equal(result.shouldTriggerDrowsyToast, true);
  assert.equal(result.shouldStartCountdown, false);
});

test('Stage 1 triggers after 1.5s eye closure and escalates to Stage 2 after 3s', () => {
  let state = INITIAL_TRACKER_STATE;

  const r1 = evaluateVisionFrame(state, {
    eyeBlinkLeft: 0.72,
    eyeBlinkRight: 0.74,
    jawOpen: 0.05,
    headPitchDeg: 5,
    deltaMs: 1000,
  });
  state = r1.nextState;
  const r2 = evaluateVisionFrame(state, {
    eyeBlinkLeft: 0.72,
    eyeBlinkRight: 0.74,
    jawOpen: 0.05,
    headPitchDeg: 5,
    deltaMs: 600,
  });
  assert.equal(r2.nextState.stage, 'DROWSY_WARNING');
  assert.equal(r2.shouldTriggerDrowsyToast, true);
  assert.equal(r2.shouldStartCountdown, false);

  state = r2.nextState;
  const r3 = evaluateVisionFrame(state, {
    eyeBlinkLeft: 0.8,
    eyeBlinkRight: 0.8,
    jawOpen: 0.05,
    headPitchDeg: 5,
    deltaMs: 1000,
  });
  state = r3.nextState;
  const r4 = evaluateVisionFrame(state, {
    eyeBlinkLeft: 0.8,
    eyeBlinkRight: 0.8,
    jawOpen: 0.05,
    headPitchDeg: 5,
    deltaMs: 500,
  });
  assert.equal(r4.nextState.stage, 'VERIFYING');
  assert.equal(r4.shouldStartCountdown, true);
});

test('Stage 2 auto-cancels when driver opens eyes and sits upright for 1.5s', () => {
  const state = {
    ...INITIAL_TRACKER_STATE,
    stage: 'VERIFYING' as const,
  };

  const r1 = evaluateVisionFrame(state, {
    eyeBlinkLeft: 0.1,
    eyeBlinkRight: 0.1,
    jawOpen: 0.05,
    headPitchDeg: 3,
    deltaMs: 1000,
  });
  assert.equal(r1.shouldAutoCancelCountdown, false);
  assert.equal(r1.nextState.stage, 'VERIFYING');

  const r2 = evaluateVisionFrame(r1.nextState, {
    eyeBlinkLeft: 0.1,
    eyeBlinkRight: 0.1,
    jawOpen: 0.05,
    headPitchDeg: 3,
    deltaMs: 600,
  });
  assert.equal(r2.shouldAutoCancelCountdown, true);
  assert.equal(r2.nextState.stage, 'MONITORING');
});

test('Alertness score drops monotonically with prolonged eye closure', () => {
  const alert = calculateAlertnessScore({
    eyesClosedMs: 0,
    headDroppedMs: 0,
    yawning: false,
    blinkRate: 14,
  });
  const fatigued = calculateAlertnessScore({
    eyesClosedMs: 2200,
    headDroppedMs: 0,
    yawning: true,
    blinkRate: 14,
  });
  assert.ok(alert >= 95);
  assert.ok(fatigued < 50);
});

test('rankHospitalsByRoadDistance selects closest genuine hospital by real driving km and filters mis-tagged or closed POIs', () => {
  const origin = { lat: 6.9271, lng: 79.8612 };
  const ranked = rankHospitalsByRoadDistance(origin, [
    {
      placeId: 'mistagged-hotel',
      name: 'Green path hotel',
      address: 'Colombo 01000',
      lat: 6.9272,
      lng: 79.8613,
      primaryType: 'hospital',
      types: ['hospital', 'lodging'],
      businessStatus: 'OPERATIONAL',
      roadDistanceMeters: 200,
      roadDurationMillis: 60000,
    },
    {
      placeId: 'mistagged-dockyard',
      name: '40th anniversary building dockyard',
      address: 'Colombo 01000',
      lat: 6.9273,
      lng: 79.8614,
      primaryType: 'hospital',
      types: ['hospital'],
      businessStatus: 'OPERATIONAL',
      roadDistanceMeters: 220,
      roadDurationMillis: 60000,
    },
    {
      placeId: 'animal-hospital',
      name: 'Animal Hospital',
      address: 'Ja-Ela, Sri Lanka',
      lat: 6.9274,
      lng: 79.8615,
      primaryType: 'hospital',
      types: ['hospital'],
      businessStatus: 'OPERATIONAL',
      roadDistanceMeters: 300,
      roadDurationMillis: 60000,
    },
    {
      placeId: 'closed-one',
      name: 'Closed Clinic',
      address: '10 Main Rd',
      lat: 6.928,
      lng: 79.862,
      businessStatus: 'CLOSED_PERMANENTLY',
      roadDistanceMeters: 400,
      roadDurationMillis: 120000,
    },
    {
      placeId: 'straight-close-road-far',
      name: 'Riverbank Hospital',
      address: '20 River Rd',
      lat: 6.93,
      lng: 79.863,
      businessStatus: 'OPERATIONAL',
      roadDistanceMeters: 5200,
      roadDurationMillis: 720000,
    },
    {
      placeId: 'true-road-nearest',
      name: 'National Hospital Emergency',
      address: '30 Regent St',
      lat: 6.918,
      lng: 79.869,
      businessStatus: 'OPERATIONAL',
      roadDistanceMeters: 1850,
      roadDurationMillis: 300000,
    },
  ]);

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].placeId, 'true-road-nearest');
  assert.equal(ranked[0].distanceKm, 1.9);
  assert.equal(ranked[0].etaMinutes, 5);
  assert.equal(ranked[0].isRoadDistance, true);
  assert.equal(formatDistanceKm(2410), 2.4);
  assert.equal(formatEtaMinutes(240000), 4);
});

test('validateMedicalProfile rejects empty name and non-HTTPS webhook URLs', () => {
  const bad = validateMedicalProfile({
    name: '   ',
    bloodType: 'O+',
    allergies: 'None',
    conditions: 'None',
    emergencyContact: '+1 555 0100',
    webhookUrl: 'http://insecure.example.com/hook',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.webhookUrl);

  const good = validateMedicalProfile({
    name: 'Maya Lin',
    bloodType: 'A-',
    allergies: 'Latex',
    conditions: 'Type 1 Diabetes',
    emergencyContact: 'David Lin • +1 415 555 0123',
    webhookUrl: 'https://hooks.example.com/pulseshield',
  });
  assert.equal(good.valid, true);
  assert.equal(good.sanitized.name, 'Maya Lin');
});

test('buildFirstAidSpeechScript includes driver medical facts and ETA', () => {
  const script = buildFirstAidSpeechScript({
    driverName: 'Maya Lin',
    bloodType: 'A-',
    allergies: 'Latex',
    conditions: 'Type 1 Diabetes',
    emergencyContact: 'David Lin',
    hospitalEta: '4 min',
  });
  assert.match(script, /Maya Lin/);
  assert.match(script, /A-/);
  assert.match(script, /Latex/);
  assert.match(script, /4 min/);
});
