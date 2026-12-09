import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActivityDocumentId,
  computeActivitySummary,
  filterActivities,
  mergeActivitiesWithCloudEmergencies,
  mergeAllActivities,
  sanitizeActivityPayload,
  upsertActivityEntry,
} from './activities';
import type { ActivityLogEntry, EmergencyRecord } from './types';

test('upsertActivityEntry deduplicates same (emergencyId, type) and sorts newest-first', () => {
  let list: ActivityLogEntry[] = [];
  list = upsertActivityEntry(list, {
    emergencyId: 'em_1',
    type: 'EMERGENCY_TRIGGERED',
    title: 'SOS Sent',
    description: 'Triggered',
    timestamp: '2026-12-05T08:00:00.000Z',
  });
  list = upsertActivityEntry(list, {
    emergencyId: 'em_1',
    type: 'AMBULANCE_ALLOCATED',
    title: 'Ambulance Allocated',
    description: 'Unit 1990-HDYB',
    unitNumber: '1990-HDYB',
    timestamp: '2026-12-05T08:01:00.000Z',
  });
  list = upsertActivityEntry(list, {
    emergencyId: 'em_1',
    type: 'AMBULANCE_ALLOCATED',
    title: 'Ambulance Allocated Updated',
    description: 'Unit 1990-HDYB · Kamal',
    unitNumber: '1990-HDYB',
    timestamp: '2026-12-05T08:01:30.000Z',
  });

  assert.equal(list.length, 2);
  assert.equal(list[0].type, 'AMBULANCE_ALLOCATED');
  assert.equal(list[0].title, 'Ambulance Allocated Updated');
  assert.equal(list[1].type, 'EMERGENCY_TRIGGERED');
});

test('filterActivities and computeActivitySummary categorize ambulance dispatches, completed trips, and cancellations accurately', () => {
  const entries: ActivityLogEntry[] = [
    {
      id: '1',
      emergencyId: 'em_1',
      type: 'AMBULANCE_COMPLETED',
      title: 'Trip Completed',
      description: 'Done',
      timestamp: '2026-12-05T08:15:00.000Z',
      unitNumber: '1990-HDYB',
    },
    {
      id: '2',
      emergencyId: 'em_1',
      type: 'AMBULANCE_ALLOCATED',
      title: 'Ambulance Allocated',
      description: 'Assigned',
      timestamp: '2026-12-05T08:05:00.000Z',
      unitNumber: '1990-HDYB',
    },
    {
      id: '3',
      emergencyId: 'em_2',
      type: 'AMBULANCE_CANCELLED',
      title: 'Ambulance Cancelled',
      description: 'User cancelled',
      timestamp: '2026-12-05T07:50:00.000Z',
    },
    {
      id: '4',
      emergencyId: 'em_2',
      type: 'EMERGENCY_TRIGGERED',
      title: 'SOS Triggered',
      description: 'Fainting detected',
      timestamp: '2026-12-05T07:49:00.000Z',
    },
  ];

  assert.equal(filterActivities(entries, 'all').length, 4);
  assert.equal(filterActivities(entries, 'ambulance').length, 2);
  assert.equal(filterActivities(entries, 'cancelled').length, 1);
  assert.equal(filterActivities(entries, 'alerts').length, 1);

  const summary = computeActivitySummary(entries);
  assert.equal(summary.total, 4);
  assert.equal(summary.dispatched, 1);
  assert.equal(summary.completed, 1);
  assert.equal(summary.cancelled, 1);
});

test('mergeActivitiesWithCloudEmergencies appends unseen cloud incidents without duplicating local logs', () => {
  const local: ActivityLogEntry[] = [
    {
      id: 'loc_1',
      emergencyId: 'em_local',
      type: 'AMBULANCE_ALLOCATED',
      title: 'Ambulance Dispatched',
      description: 'Local log',
      timestamp: '2026-12-05T09:00:00.000Z',
      source: 'local',
    },
  ];
  const cloud: EmergencyRecord[] = [
    {
      id: 'em_local',
      driverId: 'u1',
      driverName: 'Themiya',
      snapshotBase64: '',
      gps: { lat: 7.07, lng: 79.9 },
      medicalProfile: {
        name: 'Themiya',
        bloodType: 'B-',
        allergies: 'none',
        conditions: '',
        emergencyContact: '0777777777',
      },
      triageBrief: 'Brief',
      timestamp: '2026-12-05T09:00:00.000Z',
      status: 'DISPATCHED',
      hospitalEta: '5 min',
      assignedAmbulanceId: '1990-HDYB',
    },
    {
      id: 'em_cloud_only',
      driverId: 'u1',
      driverName: 'Themiya',
      snapshotBase64: '',
      gps: { lat: 7.07, lng: 79.9 },
      medicalProfile: {
        name: 'Themiya',
        bloodType: 'B-',
        allergies: 'none',
        conditions: '',
        emergencyContact: '0777777777',
      },
      triageBrief: 'Brief',
      timestamp: '2026-12-05T08:30:00.000Z',
      status: 'RESOLVED',
      hospitalEta: '4 min',
      assignedAmbulanceId: 'AMB-201',
    },
  ];

  const merged = mergeActivitiesWithCloudEmergencies(local, cloud);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].emergencyId, 'em_local');
  assert.equal(merged[1].emergencyId, 'em_cloud_only');
  assert.equal(merged[1].type, 'AMBULANCE_COMPLETED');
  assert.equal(merged[1].source, 'cloud');
});

test('buildActivityDocumentId enforces Firestore ID pattern and 128-char bound', () => {
  const cleanId = buildActivityDocumentId('em_1733500000_abc', 'AMBULANCE_ALLOCATED');
  assert.equal(cleanId, 'em_1733500000_abc_AMBULANCE_ALLOCATED');
  assert.match(cleanId, /^[a-zA-Z0-9_-]{1,128}$/);

  const messyId = buildActivityDocumentId(
    '../../bad$id/' + 'x'.repeat(200),
    'AMBULANCE_COMPLETED'
  );
  assert.match(messyId, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.ok(messyId.length <= 128);
});

test('sanitizeActivityPayload bounds fields to match firebase-blueprint.json and rejects invalid IDs', () => {
  assert.equal(
    sanitizeActivityPayload('', {
      emergencyId: 'em_1',
      type: 'EMERGENCY_TRIGGERED',
      title: 'SOS',
      description: 'Desc',
    }),
    null
  );

  const sanitized = sanitizeActivityPayload('uid_123', {
    emergencyId: 'em_999',
    type: 'AMBULANCE_ARRIVED',
    title: 'A'.repeat(220),
    description: 'B'.repeat(700),
    ambulanceId: '1990-HDYB',
    unitNumber: 'U'.repeat(90),
    driverName: 'D'.repeat(150),
    distanceKm: 0.3456,
    etaLabel: 'E'.repeat(60),
    gps: { lat: 6.9271, lng: 79.8612 },
  });

  assert.ok(sanitized);
  assert.equal(sanitized.activityId, 'em_999_AMBULANCE_ARRIVED');
  assert.equal(sanitized.payload.driverId, 'uid_123');
  assert.equal(sanitized.payload.title.length, 160);
  assert.equal(sanitized.payload.description.length, 500);
  assert.equal(sanitized.payload.unitNumber?.length, 64);
  assert.equal(sanitized.payload.driverName?.length, 100);
  assert.equal(sanitized.payload.etaLabel?.length, 40);
  assert.equal(sanitized.payload.distanceKm, 0.35);
  assert.deepEqual(sanitized.payload.gps, { lat: 6.9271, lng: 79.8612 });

  const invalidNumbers = sanitizeActivityPayload('uid_123', {
    emergencyId: 'em_999',
    type: 'AMBULANCE_CANCELLED',
    title: 'Cancelled',
    description: 'Cancelled by user',
    distanceKm: -5,
    gps: { lat: 999, lng: 0 },
  });
  assert.ok(invalidNumbers);
  assert.equal(invalidNumbers.payload.distanceKm, null);
  assert.equal(invalidNumbers.payload.gps, null);
});

test('mergeAllActivities prioritizes cloud subcollection records over local cache and legacy emergencies', () => {
  const cloudActivities: ActivityLogEntry[] = [
    {
      id: 'em_1_AMBULANCE_ALLOCATED',
      emergencyId: 'em_1',
      type: 'AMBULANCE_ALLOCATED',
      title: 'Cloud Allocated · 1990-HDYB',
      description: 'From Firestore subcollection',
      timestamp: '2026-12-06T10:05:00.000Z',
      unitNumber: '1990-HDYB',
      driverName: 'Kamal',
      source: 'cloud',
    },
  ];
  const localEntries: ActivityLogEntry[] = [
    {
      id: 'loc_dup',
      emergencyId: 'em_1',
      type: 'AMBULANCE_ALLOCATED',
      title: 'Local Duplicate',
      description: 'Should be deduped by cloud record',
      timestamp: '2026-12-06T10:04:00.000Z',
      source: 'local',
    },
    {
      id: 'loc_only',
      emergencyId: 'em_1',
      type: 'EMERGENCY_TRIGGERED',
      title: 'Local SOS Triggered',
      description: 'Not yet uploaded',
      timestamp: '2026-12-06T10:00:00.000Z',
      source: 'local',
    },
  ];
  const legacyEmergencies: EmergencyRecord[] = [
    {
      id: 'em_1',
      driverId: 'u1',
      driverName: 'Themiya',
      snapshotBase64: '',
      gps: { lat: 7.07, lng: 79.9 },
      medicalProfile: {
        name: 'Themiya',
        bloodType: 'B-',
        allergies: '',
        conditions: '',
        emergencyContact: '',
      },
      triageBrief: 'Brief',
      timestamp: '2026-12-06T10:00:00.000Z',
      status: 'DISPATCHED',
      hospitalEta: '4 min',
      assignedAmbulanceId: '1990-HDYB',
    },
    {
      id: 'em_legacy',
      driverId: 'u1',
      driverName: 'Themiya',
      snapshotBase64: '',
      gps: { lat: 7.07, lng: 79.9 },
      medicalProfile: {
        name: 'Themiya',
        bloodType: 'B-',
        allergies: '',
        conditions: '',
        emergencyContact: '',
      },
      triageBrief: 'Brief',
      timestamp: '2026-12-05T08:00:00.000Z',
      status: 'RESOLVED',
      hospitalEta: '3 min',
      assignedAmbulanceId: 'AMB-99',
    },
  ];

  const merged = mergeAllActivities(
    cloudActivities,
    localEntries,
    legacyEmergencies
  );
  assert.equal(merged.length, 3);
  assert.equal(merged[0].title, 'Cloud Allocated · 1990-HDYB');
  assert.equal(merged[0].source, 'cloud');
  assert.equal(merged[1].title, 'Local SOS Triggered');
  assert.equal(merged[1].source, 'local');
  assert.equal(merged[2].emergencyId, 'em_legacy');
  assert.equal(merged[2].source, 'cloud');
});
