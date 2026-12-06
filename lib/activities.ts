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
 * Merges locally recorded granular activity logs with historical Firestore `emergencies`
 * records so signed-in drivers see cloud history even on a new device without duplicating rows.
 */
export function mergeActivitiesWithCloudEmergencies(
  localEntries: ActivityLogEntry[],
  cloudEmergencies: EmergencyRecord[]
): ActivityLogEntry[] {
  const byEmergency = new Set(localEntries.map((item) => item.emergencyId));
  const cloudDerived: ActivityLogEntry[] = [];

  for (const em of cloudEmergencies) {
    if (byEmergency.has(em.id)) continue;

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

    cloudDerived.push({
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

  return [...localEntries, ...cloudDerived].sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
  );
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
