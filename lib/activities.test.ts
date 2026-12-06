import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeActivitySummary,
  filterActivities,
  mergeActivitiesWithCloudEmergencies,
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
