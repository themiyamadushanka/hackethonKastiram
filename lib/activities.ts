import type {
  ActivityEventType,
  ActivityFilter,
  ActivityLogEntry,
  EmergencyRecord,
} from './types';

export const ACTIVITIES_UPDATED_EVENT = 'pulseshield-activities-updated';
const MAX_LOCAL_ACTIVITIES = 100;

function storageKeyForUser(uid: string): string {
  const safeUid = (uid || 'guest').trim() || 'guest';
  return `pulseshield_activities_${safeUid}`;
}

export function loadLocalActivities(uid: string): ActivityLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKeyForUser(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ActivityLogEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.emergencyId === 'string' &&
        typeof item.type === 'string' &&
        typeof item.title === 'string' &&
        typeof item.timestamp === 'string'
    );
  } catch {
    return [];
  }
}

function saveLocalActivities(uid: string, entries: ActivityLogEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      storageKeyForUser(uid),
      JSON.stringify(entries.slice(0, MAX_LOCAL_ACTIVITIES))
    );
    window.dispatchEvent(new CustomEvent(ACTIVITIES_UPDATED_EVENT));
  } catch {
    // Ignore storage quota issues safely
  }
}

/**
 * Pure helper to append an activity entry while preventing duplicate
 * (emergencyId, type) entries and keeping entries sorted newest-first.
 */
export function upsertActivityEntry(
  existing: ActivityLogEntry[],
  incoming: Omit<ActivityLogEntry, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
  }
): ActivityLogEntry[] {
  const timestamp = incoming.timestamp || new Date().toISOString();
  const id =
    incoming.id ||
    `act_${incoming.emergencyId}_${incoming.type}_${Date.now()}`;

  const entry: ActivityLogEntry = {
    ...incoming,
    id,
    timestamp,
    source: incoming.source ?? 'local',
  };

  // Deduplicate by (emergencyId, type) so live snapshot re-fires never spam identical rows
  const filtered = existing.filter(
    (item) =>
      !(item.emergencyId === entry.emergencyId && item.type === entry.type)
  );

  return [entry, ...filtered]
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, MAX_LOCAL_ACTIVITIES);
}

export function appendActivityLog(
  uid: string,
  incoming: Omit<ActivityLogEntry, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
  }
): ActivityLogEntry[] {
  const current = loadLocalActivities(uid);
  const next = upsertActivityEntry(current, incoming);
  saveLocalActivities(uid, next);
  return next;
}

export interface CloudActivityPayload {
  driverId: string;
  emergencyId: string;
  type: ActivityEventType;
  title: string;
  description: string;
  ambulanceId: string | null;
  unitNumber: string | null;
  driverName: string | null;
  distanceKm: number | null;
  etaLabel: string | null;
  gps: { lat: number; lng: number } | null;
}

const VALID_ACTIVITY_TYPES = new Set<ActivityEventType>([
  'EMERGENCY_TRIGGERED',
  'AMBULANCE_ALLOCATED',
  'AMBULANCE_ARRIVED',
  'AMBULANCE_COMPLETED',
  'AMBULANCE_CANCELLED',
]);

export function sanitizeActivityId(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
}

/**
 * Deterministic, Firestore-rule-safe document ID (`^[a-zA-Z0-9_\-]+$`, <= 128 chars)
 * for `(emergencyId, type)` so live refreshes never create duplicate cloud activity docs.
 */
export function buildActivityDocumentId(
  emergencyId: string,
  type: ActivityEventType
): string {
  const safeType = VALID_ACTIVITY_TYPES.has(type)
    ? type
    : 'EMERGENCY_TRIGGERED';
  const maxPrefixLen = Math.max(1, 128 - safeType.length - 1);
  const safeEmergency = sanitizeActivityId(emergencyId).slice(0, maxPrefixLen);
  const prefix = safeEmergency || 'incident';
  return `${prefix}_${safeType}`;
}

/**
 * Sanitizes and bounds an outgoing activity entry to match `firebase-blueprint.json`
 * and `isValidDriverActivity` in `firestore.rules` verbatim.
 */
export function sanitizeActivityPayload(
  uid: string,
  incoming: Omit<ActivityLogEntry, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
  }
): { activityId: string; payload: CloudActivityPayload } | null {
  const safeUid = sanitizeActivityId(uid);
  const safeEmergencyId = sanitizeActivityId(incoming.emergencyId || '');
  if (!safeUid || !safeEmergencyId) return null;

  const safeType: ActivityEventType = VALID_ACTIVITY_TYPES.has(incoming.type)
    ? incoming.type
    : 'EMERGENCY_TRIGGERED';

  const title = (incoming.title || '').trim().slice(0, 160) || 'Emergency Activity';
  const description =
    (incoming.description || '').trim().slice(0, 500) ||
    'PulseShield emergency milestone recorded.';

  const rawAmbId =
    typeof incoming.ambulanceId === 'string'
      ? sanitizeActivityId(incoming.ambulanceId)
      : '';
  const ambulanceId = rawAmbId ? rawAmbId.slice(0, 128) : null;

  const rawUnit =
    typeof incoming.unitNumber === 'string' ? incoming.unitNumber.trim() : '';
  const unitNumber = rawUnit ? rawUnit.slice(0, 64) : null;

  const rawDriver =
    typeof incoming.driverName === 'string' ? incoming.driverName.trim() : '';
  const driverName = rawDriver ? rawDriver.slice(0, 100) : null;

  const distanceKm =
    typeof incoming.distanceKm === 'number' &&
    Number.isFinite(incoming.distanceKm) &&
    incoming.distanceKm >= 0 &&
    incoming.distanceKm <= 5000
      ? Number(incoming.distanceKm.toFixed(2))
      : null;

  const rawEta =
    typeof incoming.etaLabel === 'string' ? incoming.etaLabel.trim() : '';
  const etaLabel = rawEta ? rawEta.slice(0, 40) : null;

  const gps =
    incoming.gps &&
    typeof incoming.gps.lat === 'number' &&
    typeof incoming.gps.lng === 'number' &&
    Number.isFinite(incoming.gps.lat) &&
    Number.isFinite(incoming.gps.lng) &&
    incoming.gps.lat >= -90 &&
    incoming.gps.lat <= 90 &&
    incoming.gps.lng >= -180 &&
    incoming.gps.lng <= 180
      ? { lat: incoming.gps.lat, lng: incoming.gps.lng }
      : null;

  return {
    activityId: buildActivityDocumentId(safeEmergencyId, safeType),
    payload: {
      driverId: safeUid,
      emergencyId: safeEmergencyId,
      type: safeType,
      title,
      description,
      ambulanceId,
      unitNumber,
      driverName,
      distanceKm,
      etaLabel,
      gps,
    },
  };
}

export function markLocalActivitySynced(
  uid: string,
  emergencyId: string,
  type: ActivityEventType
): void {
  if (typeof window === 'undefined') return;
  const current = loadLocalActivities(uid);
  let changed = false;
  const updated = current.map((item) => {
    if (
      item.emergencyId === emergencyId &&
      item.type === type &&
      item.source !== 'cloud'
    ) {
      changed = true;
      return { ...item, source: 'cloud' as const };
    }
    return item;
  });
  if (changed) {
    saveLocalActivities(uid, updated);
  }
}

export function clearLocalActivities(uid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKeyForUser(uid));
    window.dispatchEvent(new CustomEvent(ACTIVITIES_UPDATED_EVENT));
  } catch {
    // ignore
  }
}

/**
 * Merges permanent Firestore `users/{uid}/activities` records (highest priority),
 * unsynced local cache entries, and legacy Firestore `emergencies` records
 * without duplicating `(emergencyId, type)` rows.
 */
export function mergeAllActivities(
  cloudActivities: ActivityLogEntry[],
  localEntries: ActivityLogEntry[],
  cloudEmergencies: EmergencyRecord[]
): ActivityLogEntry[] {
  const seenPairKeys = new Set<string>();
  const seenEmergencyIds = new Set<string>();
  const merged: ActivityLogEntry[] = [];

  for (const entry of cloudActivities) {
    const pairKey = `${entry.emergencyId}::${entry.type}`;
    if (seenPairKeys.has(pairKey)) continue;
    seenPairKeys.add(pairKey);
    seenEmergencyIds.add(entry.emergencyId);
    merged.push({ ...entry, source: 'cloud' });
  }

  for (const entry of localEntries) {
    const pairKey = `${entry.emergencyId}::${entry.type}`;
    if (seenPairKeys.has(pairKey)) continue;
    seenPairKeys.add(pairKey);
    seenEmergencyIds.add(entry.emergencyId);
    merged.push(entry);
  }

  for (const em of cloudEmergencies) {
    if (seenEmergencyIds.has(em.id)) continue;

    let type: ActivityEventType = 'EMERGENCY_TRIGGERED';
    let title = 'Emergency Alert Sent';
    let description = `SOS incident triggered for ${em.driverName}.`;

    if (em.status === 'DISPATCHED' && em.assignedAmbulanceId) {
      type = 'AMBULANCE_ALLOCATED';
      title = `Ambulance Allocated · ${em.assignedAmbulanceId}`;
      description = em.hospitalEta
        ? `ER dispatched unit ${em.assignedAmbulanceId} (ETA ${em.hospitalEta}).`
        : `ER dispatched unit ${em.assignedAmbulanceId}.`;
    } else if (em.status === 'RESOLVED' && em.assignedAmbulanceId) {
      type = 'AMBULANCE_COMPLETED';
      title = `Ambulance Trip Finished · ${em.assignedAmbulanceId}`;
      description = `Incident resolved with unit ${em.assignedAmbulanceId}.`;
    } else if (em.status === 'RESOLVED') {
      type = 'AMBULANCE_CANCELLED';
      title = 'Emergency Cancelled / Resolved';
      description = 'Emergency alert was resolved before ambulance completion.';
    }

    merged.push({
      id: `cloud_${em.id}_${type}`,
      emergencyId: em.id,
      type,
      title,
      description,
      timestamp: em.timestamp,
      ambulanceId: em.assignedAmbulanceId ?? null,
      unitNumber: em.assignedAmbulanceId ?? null,
      driverName: null,
      etaLabel: em.hospitalEta,
      gps: em.gps,
      source: 'cloud',
    });
  }

  return merged.sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
  );
}

/**
 * Merges locally recorded granular activity logs with historical Firestore `emergencies`
 * records so signed-in drivers see cloud history even on a new device without duplicating rows.
 */
export function mergeActivitiesWithCloudEmergencies(
  localEntries: ActivityLogEntry[],
  cloudEmergencies: EmergencyRecord[]
): ActivityLogEntry[] {
  return mergeAllActivities([], localEntries, cloudEmergencies);
}

export function filterActivities(
  entries: ActivityLogEntry[],
  filter: ActivityFilter
): ActivityLogEntry[] {
  switch (filter) {
    case 'ambulance':
      return entries.filter(
        (e) =>
          e.type === 'AMBULANCE_ALLOCATED' ||
          e.type === 'AMBULANCE_ARRIVED' ||
          e.type === 'AMBULANCE_COMPLETED'
      );
    case 'cancelled':
      return entries.filter((e) => e.type === 'AMBULANCE_CANCELLED');
    case 'alerts':
      return entries.filter((e) => e.type === 'EMERGENCY_TRIGGERED');
    case 'all':
    default:
      return entries;
  }
}

export interface ActivitySummary {
  total: number;
  dispatched: number;
  completed: number;
  cancelled: number;
}

export function computeActivitySummary(
  entries: ActivityLogEntry[]
): ActivitySummary {
  const dispatchedIds = new Set<string>();
  const completedIds = new Set<string>();
  const cancelledIds = new Set<string>();

  for (const entry of entries) {
    if (
      entry.type === 'AMBULANCE_ALLOCATED' ||
      entry.type === 'AMBULANCE_ARRIVED' ||
      entry.type === 'AMBULANCE_COMPLETED'
    ) {
      dispatchedIds.add(entry.emergencyId);
    }
    if (entry.type === 'AMBULANCE_COMPLETED') {
      completedIds.add(entry.emergencyId);
    }
    if (entry.type === 'AMBULANCE_CANCELLED') {
      cancelledIds.add(entry.emergencyId);
    }
  }

  return {
    total: entries.length,
    dispatched: dispatchedIds.size,
    completed: completedIds.size,
    cancelled: cancelledIds.size,
  };
}
