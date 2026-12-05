import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AMBULANCE_CANCEL_LOCK_KM,
  AMBULANCE_FIRESTORE_DATABASE_ID,
  computeAmbulanceTelemetry,
  extractAmbulanceCoordinates,
  formatRelativeLastUpdated,
  getCancellationLockState,
  getEmergencyMapVisibility,
  hasMovedEnoughForReroute,
  isFirestorePermissionError,
  normalizeProgressStatus,
  parseAmbulanceDocument,
  parseEmergencyFallbackAmbulance,
  parsePatientProgressDocument,
  shouldTrackLiveAmbulance,
} from './ambulance';

test('AMBULANCE_FIRESTORE_DATABASE_ID matches Module 4 named Firestore database', () => {
  assert.equal(
    AMBULANCE_FIRESTORE_DATABASE_ID,
    'ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07'
  );
});

test('parseAmbulanceDocument reads top-level lat/lng and falls back to gps.lat/gps.lng', () => {
  const topLevel = parseAmbulanceDocument('amb_01', {
    lat: 7.0812,
    lng: 79.8955,
    unitNumber: 'AMB-104',
    driverName: 'Kamal Silva',
    status: 'EN_ROUTE',
    lastUpdated: { toMillis: () => 1795900000000 },
  });
  assert.ok(topLevel);
  assert.equal(topLevel.lat, 7.0812);
  assert.equal(topLevel.lng, 79.8955);
  assert.equal(topLevel.unitNumber, 'AMB-104');
  assert.equal(topLevel.driverName, 'Kamal Silva');
  assert.equal(topLevel.status, 'EN_ROUTE');
  assert.equal(topLevel.lastUpdatedMs, 1795900000000);

  const nestedGps = parseAmbulanceDocument('amb_02', {
    gps: { lat: 6.9271, lng: 79.8612 },
    unitId: 'UNIT-7',
    driverName: 'Nimal Perera',
    status: 'DISPATCHED',
    lastUpdated: '2026-12-04T09:10:00Z',
  });
  assert.ok(nestedGps);
  assert.equal(nestedGps.lat, 6.9271);
  assert.equal(nestedGps.lng, 79.8612);
  assert.equal(nestedGps.unitNumber, 'UNIT-7');
  assert.equal(nestedGps.driverName, 'Nimal Perera');
  assert.ok(nestedGps.lastUpdatedMs && nestedGps.lastUpdatedMs > 0);
});

test('extractAmbulanceCoordinates ignores invalid or 0,0 coordinates safely', () => {
  assert.equal(extractAmbulanceCoordinates({ lat: 0, lng: 0 }), null);
  assert.equal(extractAmbulanceCoordinates({ lat: 999, lng: 79.8 }), null);
  assert.deepEqual(
    extractAmbulanceCoordinates({ lat: '7.0715', lng: '79.9002' }),
    { lat: 7.0715, lng: 79.9002 }
  );
});

test('parsePatientProgressDocument normalizes DISPATCHED, EN_ROUTE, ARRIVED, COMPLETED', () => {
  assert.equal(normalizeProgressStatus('dispatched'), 'DISPATCHED');
  assert.equal(normalizeProgressStatus('EN ROUTE'), 'EN_ROUTE');
  assert.equal(normalizeProgressStatus('arrived'), 'ARRIVED');
  assert.equal(normalizeProgressStatus('completed'), 'COMPLETED');

  const doc = parsePatientProgressDocument('em_123', {
    status: 'EN_ROUTE',
    unitNumber: 'AMB-104',
    driverName: 'Kamal Silva',
    hospitalEta: '4 min',
    updatedAt: { seconds: 1795900010 },
  });
  assert.ok(doc);
  assert.equal(doc.status, 'EN_ROUTE');
  assert.equal(doc.unitNumber, 'AMB-104');
  assert.equal(doc.hospitalEta, '4 min');
  assert.equal(doc.updatedAtMs, 1795900010000);
});

test('shouldTrackLiveAmbulance enforces active DISPATCHED state and cleans up on RESOLVED, COMPLETED, or sign-out', () => {
  assert.equal(
    shouldTrackLiveAmbulance({
      signedIn: true,
      emergencyStatus: 'DISPATCHED',
      assignedAmbulanceId: 'amb_01',
      patientStatus: 'EN_ROUTE',
    }),
    true
  );

  // Stop when RESOLVED
  assert.equal(
    shouldTrackLiveAmbulance({
      signedIn: true,
      emergencyStatus: 'RESOLVED',
      assignedAmbulanceId: 'amb_01',
      patientStatus: 'EN_ROUTE',
    }),
    false
  );

  // Stop when patient progress is COMPLETED
  assert.equal(
    shouldTrackLiveAmbulance({
      signedIn: true,
      emergencyStatus: 'DISPATCHED',
      assignedAmbulanceId: 'amb_01',
      patientStatus: 'COMPLETED',
    }),
    false
  );

  // Stop when user signs out
  assert.equal(
    shouldTrackLiveAmbulance({
      signedIn: false,
      emergencyStatus: 'DISPATCHED',
      assignedAmbulanceId: 'amb_01',
      patientStatus: 'EN_ROUTE',
    }),
    false
  );

  // Do not attach before ambulance is assigned
  assert.equal(
    shouldTrackLiveAmbulance({
      signedIn: true,
      emergencyStatus: 'DISPATCHED',
      assignedAmbulanceId: null,
      patientStatus: null,
    }),
    false
  );
});

test('computeAmbulanceTelemetry uses road metrics first, falls back to Haversine/hospitalEta, and handles ARRIVED', () => {
  const road = computeAmbulanceTelemetry({
    ambulanceCoords: { lat: 7.0815, lng: 79.8902 },
    patientCoords: { lat: 7.0715, lng: 79.9002 },
    roadDistanceMeters: 2180,
    roadDurationMillis: 240000,
    hospitalEta: '6 min',
    progressStatus: 'EN_ROUTE',
  });
  assert.equal(road.distanceKm, 2.2);
  assert.equal(road.etaMinutes, 4);
  assert.equal(road.etaLabel, '4 min');
  assert.equal(road.isRoadDistance, true);

  const haversine = computeAmbulanceTelemetry({
    ambulanceCoords: { lat: 7.0815, lng: 79.8902 },
    patientCoords: { lat: 7.0715, lng: 79.9002 },
    hospitalEta: null,
    progressStatus: 'EN_ROUTE',
  });
  assert.ok(haversine.distanceKm !== null && haversine.distanceKm > 1.0);
  assert.ok(haversine.etaMinutes !== null && haversine.etaMinutes >= 2);
  assert.equal(haversine.isRoadDistance, false);

  const arrived = computeAmbulanceTelemetry({
    ambulanceCoords: { lat: 7.0715, lng: 79.9002 },
    patientCoords: { lat: 7.0715, lng: 79.9002 },
    progressStatus: 'ARRIVED',
  });
  assert.equal(arrived.etaLabel, 'Arrived');
  assert.equal(arrived.distanceKm, 0);
});

test('hasMovedEnoughForReroute throttles sub-35m GPS jitter and triggers on real movement', () => {
  const p1 = { lat: 7.0715, lng: 79.9002 };
  const jitter = { lat: 7.07155, lng: 79.90025 };
  const moved = { lat: 7.0725, lng: 79.9002 };

  assert.equal(hasMovedEnoughForReroute(null, p1), true);
  assert.equal(hasMovedEnoughForReroute(p1, jitter, 35), false);
  assert.equal(hasMovedEnoughForReroute(p1, moved, 35), true);
});

test('formatRelativeLastUpdated produces clean concise labels', () => {
  const now = 1795900060000;
  assert.equal(formatRelativeLastUpdated(now - 2000, now), 'Just now');
  assert.equal(formatRelativeLastUpdated(now - 18000, now), '18s ago');
  assert.equal(formatRelativeLastUpdated(now - 125000, now), '2m ago');
  assert.equal(formatRelativeLastUpdated(null, now), 'Live');
});

test('isFirestorePermissionError detects permission-denied codes and messages', () => {
  assert.equal(
    isFirestorePermissionError({ code: 'permission-denied', message: 'Denied' }),
    true
  );
  assert.equal(
    isFirestorePermissionError(new Error('Missing or insufficient permissions.')),
    true
  );
  assert.equal(
    isFirestorePermissionError(new Error('Network offline')),
    false
  );
});

test('parseEmergencyFallbackAmbulance reads optional mirrored ambulance fields from emergencies doc', () => {
  const empty = parseEmergencyFallbackAmbulance('1990-HDYB', {
    status: 'DISPATCHED',
    assignedAmbulanceId: '1990-HDYB',
  });
  assert.equal(empty, null);

  const mirrored = parseEmergencyFallbackAmbulance('1990-HDYB', {
    ambulanceLat: 7.08,
    ambulanceLng: 79.895,
    ambulanceDriverName: 'Saman Kumara',
    ambulanceUnitNumber: '1990-HDYB',
    ambulanceStatus: 'EN_ROUTE',
  });
  assert.ok(mirrored);
  assert.equal(mirrored.lat, 7.08);
  assert.equal(mirrored.lng, 79.895);
  assert.equal(mirrored.driverName, 'Saman Kumara');
  assert.equal(mirrored.unitNumber, '1990-HDYB');
  assert.equal(mirrored.status, 'EN_ROUTE');

  const nested = parseEmergencyFallbackAmbulance('1990-HDYB', {
    ambulance: {
      lat: 7.091,
      lng: 79.902,
      unitId: '1990-HDYB',
      driverName: 'Kasun Perera',
      status: 'EN_ROUTE',
    },
  });
  assert.ok(nested);
  assert.equal(nested.lat, 7.091);
  assert.equal(nested.lng, 79.902);
  assert.equal(nested.driverName, 'Kasun Perera');
});

test('getEmergencyMapVisibility hides map before allocation and after trip completion', () => {
  assert.equal(
    getEmergencyMapVisibility({
      emergencyStatus: 'CRITICAL',
      assignedAmbulanceId: null,
      progressStatus: null,
    }),
    'waiting'
  );
  assert.equal(
    getEmergencyMapVisibility({
      emergencyStatus: 'DISPATCHED',
      assignedAmbulanceId: '1990-HDYB',
      progressStatus: 'EN_ROUTE',
    }),
    'live_map'
  );
  assert.equal(
    getEmergencyMapVisibility({
      emergencyStatus: 'DISPATCHED',
      assignedAmbulanceId: '1990-HDYB',
      progressStatus: 'COMPLETED',
    }),
    'completed'
  );
  assert.equal(
    getEmergencyMapVisibility({
      emergencyStatus: 'RESOLVED',
      assignedAmbulanceId: '1990-HDYB',
      progressStatus: 'ARRIVED',
    }),
    'completed'
  );
});

test('getCancellationLockState locks cancellation when ambulance is very near or arrived and unlocks after End Trip', () => {
  const waiting = getCancellationLockState({
    emergencyStatus: 'CRITICAL',
    assignedAmbulanceId: null,
    distanceKm: null,
    progressStatus: null,
  });
  assert.equal(waiting.locked, false);
  assert.equal(waiting.actionLabel, 'Cancel Emergency');

  const farAway = getCancellationLockState({
    emergencyStatus: 'DISPATCHED',
    assignedAmbulanceId: '1990-HDYB',
    distanceKm: 1.8,
    progressStatus: 'EN_ROUTE',
  });
  assert.equal(farAway.locked, false);
  assert.equal(farAway.actionLabel, 'Cancel Ambulance');

  const veryNear = getCancellationLockState({
    emergencyStatus: 'DISPATCHED',
    assignedAmbulanceId: '1990-HDYB',
    distanceKm: AMBULANCE_CANCEL_LOCK_KM,
    progressStatus: 'EN_ROUTE',
  });
  assert.equal(veryNear.locked, true);
  assert.equal(veryNear.actionLabel, 'Cancel Locked');
  assert.ok(veryNear.lockReason?.includes('End Trip'));

  const arrived = getCancellationLockState({
    emergencyStatus: 'DISPATCHED',
    assignedAmbulanceId: '1990-HDYB',
    distanceKm: 1.2,
    progressStatus: 'ARRIVED',
  });
  assert.equal(arrived.locked, true);
  assert.equal(arrived.actionLabel, 'Cancel Locked');

  const completed = getCancellationLockState({
    emergencyStatus: 'DISPATCHED',
    assignedAmbulanceId: '1990-HDYB',
    distanceKm: 0,
    progressStatus: 'COMPLETED',
  });
  assert.equal(completed.locked, false);
  assert.equal(completed.isTripCompleted, true);
  assert.equal(completed.actionLabel, 'Reset to HUD');
});

