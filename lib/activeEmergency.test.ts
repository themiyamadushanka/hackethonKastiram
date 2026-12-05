import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReturnToAmbulanceSummary,
  selectLatestActiveCloudEmergency,
  serializeActiveEmergencySnapshot,
  shouldLockDriverMonitoring,
} from './activeEmergency';
import type { EmergencyRecord } from './types';

function makeEmergency(overrides: Partial<EmergencyRecord> = {}): EmergencyRecord {
  return {
    id: 'em_100',
    driverId: 'uid_1',
    driverName: 'Alex Mercer',
    snapshotBase64: 'data:image/jpeg;base64,HUGE_BLOB',
    gps: { lat: 7.0715, lng: 79.9002 },
    medicalProfile: {
      name: 'Alex Mercer',
      bloodType: 'O+',
      allergies: 'Penicillin',
      conditions: 'None reported',
      emergencyContact: 'Sarah Mercer • 0777777777',
    },
    triageBrief: 'Driver unresponsive',
    timestamp: '2026-12-05T10:00:00.000Z',
    status: 'CRITICAL',
    hospitalEta: null,
    assignedAmbulanceId: null,
    ...overrides,
  };
}

test('serializeActiveEmergencySnapshot strips base64 image data for lightweight persistence', () => {
  const serialized = serializeActiveEmergencySnapshot({
    emergency: makeEmergency(),
    liveAmbulance: null,
    patientProgress: null,
    triageError: null,
    webhookDispatched: false,
    savedAtMs: 1796400000000,
  });

  assert.equal(serialized.emergency.snapshotBase64, '');
  assert.equal(serialized.emergency.id, 'em_100');
  assert.equal(serialized.savedAtMs, 1796400000000);
});

test('selectLatestActiveCloudEmergency picks newest CRITICAL or DISPATCHED record and ignores RESOLVED', () => {
  const olderCritical = makeEmergency({
    id: 'em_old',
    status: 'CRITICAL',
    timestamp: '2026-12-05T08:00:00.000Z',
  });
  const newestResolved = makeEmergency({
    id: 'em_done',
    status: 'RESOLVED',
    timestamp: '2026-12-05T11:00:00.000Z',
  });
  const activeDispatched = makeEmergency({
    id: 'em_live',
    status: 'DISPATCHED',
    assignedAmbulanceId: '1990-HDYB',
    timestamp: '2026-12-05T10:30:00.000Z',
  });

  const picked = selectLatestActiveCloudEmergency([
    olderCritical,
    newestResolved,
    activeDispatched,
  ]);
  assert.equal(picked?.id, 'em_live');

  const noneActive = selectLatestActiveCloudEmergency([newestResolved]);
  assert.equal(noneActive, null);
});

test('shouldLockDriverMonitoring locks during Waiting, Dispatched, and Completed until cleared', () => {
  assert.equal(shouldLockDriverMonitoring(null), false);
  assert.equal(
    shouldLockDriverMonitoring(makeEmergency({ status: 'CRITICAL' })),
    true
  );
  assert.equal(
    shouldLockDriverMonitoring(
      makeEmergency({ status: 'DISPATCHED', assignedAmbulanceId: 'AMB-104' })
    ),
    true
  );
  assert.equal(
    shouldLockDriverMonitoring(makeEmergency({ status: 'RESOLVED' })),
    true
  );
});

test('buildReturnToAmbulanceSummary produces accurate cross-tab bar labels for waiting, dispatched, and completed states', () => {
  const waiting = buildReturnToAmbulanceSummary({
    emergency: makeEmergency({ status: 'CRITICAL' }),
    liveAmbulance: null,
    patientProgress: null,
    ambulanceTelemetry: null,
    progressStatus: null,
  });
  assert.equal(waiting.tone, 'waiting');
  assert.equal(waiting.ctaLabel, 'Open Alert');

  const dispatched = buildReturnToAmbulanceSummary({
    emergency: makeEmergency({
      status: 'DISPATCHED',
      assignedAmbulanceId: 'AMB-104',
      hospitalEta: '4 min',
    }),
    liveAmbulance: {
      id: 'AMB-104',
      lat: 7.08,
      lng: 79.895,
      unitNumber: 'AMB-104',
      driverName: 'Kamal Silva',
      status: 'EN_ROUTE',
      lastUpdatedMs: Date.now(),
    },
    patientProgress: null,
    ambulanceTelemetry: {
      distanceKm: 1.4,
      etaMinutes: 4,
      etaLabel: '4 min',
      isRoadDistance: true,
    },
    progressStatus: 'EN_ROUTE',
  });
  assert.equal(dispatched.tone, 'dispatched');
  assert.equal(dispatched.ctaLabel, 'Track Live');
  assert.ok(dispatched.detail.includes('AMB-104'));
  assert.ok(dispatched.detail.includes('1.4 km'));

  const completed = buildReturnToAmbulanceSummary({
    emergency: makeEmergency({
      status: 'RESOLVED',
      assignedAmbulanceId: 'AMB-104',
    }),
    liveAmbulance: null,
    patientProgress: null,
    ambulanceTelemetry: null,
    progressStatus: 'COMPLETED',
  });
  assert.equal(completed.tone, 'completed');
  assert.equal(completed.ctaLabel, 'Return to HUD');
});
