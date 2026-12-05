import type {
  AmbulanceProgressStatus,
  EmergencyRecord,
  LiveAmbulanceData,
  PatientDispatchProgress,
} from './types';
import { formatProgressLabel, type AmbulanceTelemetry } from './ambulance';

const ACTIVE_EMERGENCY_PREFIX = 'pulseshield_active_emergency_v1_';

export interface PersistedActiveEmergencySnapshot {
  emergency: EmergencyRecord;
  liveAmbulance: LiveAmbulanceData | null;
  patientProgress: PatientDispatchProgress | null;
  triageError: string | null;
  webhookDispatched: boolean;
  savedAtMs: number;
}

function storageKeyForUid(uid: string): string {
  const safeUid = (uid || 'guest').trim() || 'guest';
  return `${ACTIVE_EMERGENCY_PREFIX}${safeUid}`;
}

/**
 * Strips bulky base64 webcam snapshots before storing in localStorage so the
 * persisted active emergency snapshot stays compact (< 4 KB) and never hits quota.
 */
export function serializeActiveEmergencySnapshot(input: {
  emergency: EmergencyRecord;
  liveAmbulance: LiveAmbulanceData | null;
  patientProgress: PatientDispatchProgress | null;
  triageError: string | null;
  webhookDispatched: boolean;
  savedAtMs?: number;
}): PersistedActiveEmergencySnapshot {
  return {
    emergency: {
      ...input.emergency,
      snapshotBase64: '',
    },
    liveAmbulance: input.liveAmbulance,
    patientProgress: input.patientProgress,
    triageError: input.triageError,
    webhookDispatched: input.webhookDispatched,
    savedAtMs: input.savedAtMs ?? Date.now(),
  };
}

export function loadPersistedActiveEmergency(
  uid: string
): PersistedActiveEmergencySnapshot | null {
  if (typeof window === 'undefined' || !uid.trim()) return null;
  try {
    const raw = window.localStorage.getItem(storageKeyForUid(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedActiveEmergencySnapshot>;
    const em = parsed?.emergency;
    if (
      !em ||
      typeof em !== 'object' ||
      typeof em.id !== 'string' ||
      !em.id.trim() ||
      typeof em.status !== 'string' ||
      !em.gps ||
      typeof em.gps.lat !== 'number' ||
      typeof em.gps.lng !== 'number'
    ) {
      return null;
    }
    return {
      emergency: em,
      liveAmbulance: parsed.liveAmbulance ?? null,
      patientProgress: parsed.patientProgress ?? null,
      triageError: typeof parsed.triageError === 'string' ? parsed.triageError : null,
      webhookDispatched: Boolean(parsed.webhookDispatched),
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now(),
    };
  } catch {
    return null;
  }
}

export function savePersistedActiveEmergency(
  uid: string,
  snapshot: PersistedActiveEmergencySnapshot | null
): void {
  if (typeof window === 'undefined' || !uid.trim()) return;
  const key = storageKeyForUid(uid);
  try {
    if (!snapshot) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(
      key,
      JSON.stringify(serializeActiveEmergencySnapshot(snapshot))
    );
  } catch {
    // Ignore storage quota errors safely
  }
}

/**
 * Selects the newest non-resolved emergency (`CRITICAL` or `DISPATCHED`) from
 * a user's Firestore emergency records so a hard refresh or new browser tab
 * restores the live waiting/ambulance screen instead of Driver Monitoring.
 */
export function selectLatestActiveCloudEmergency(
  records: EmergencyRecord[]
): EmergencyRecord | null {
  const active = records.filter(
    (rec) => rec.status === 'CRITICAL' || rec.status === 'DISPATCHED'
  );
  if (active.length === 0) return null;
  return active.sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
  )[0];
}

/**
 * Locks Driver Monitoring while any emergency session is active — covering
 * Waiting for Ambulance, Ambulance Dispatched / En Route / Arrived, and
 * Trip Completed until the user explicitly cancels (when permitted) or resets.
 */
export function shouldLockDriverMonitoring(
  activeEmergency: EmergencyRecord | null | undefined
): boolean {
  return Boolean(activeEmergency && activeEmergency.id.trim().length > 0);
}

export interface ReturnToAmbulanceSummary {
  headline: string;
  detail: string;
  ctaLabel: string;
  tone: 'waiting' | 'dispatched' | 'completed';
}

export function buildReturnToAmbulanceSummary(params: {
  emergency: EmergencyRecord;
  liveAmbulance: LiveAmbulanceData | null;
  patientProgress: PatientDispatchProgress | null;
  ambulanceTelemetry: AmbulanceTelemetry | null;
  progressStatus: AmbulanceProgressStatus | null;
}): ReturnToAmbulanceSummary {
  const unit =
    params.liveAmbulance?.unitNumber ||
    params.patientProgress?.unitNumber ||
    params.emergency.assignedAmbulanceId ||
    null;

  if (
    params.progressStatus === 'COMPLETED' ||
    params.emergency.status === 'RESOLVED'
  ) {
    return {
      headline: unit ? `Trip Completed · ${unit}` : 'Ambulance Trip Completed',
      detail: 'Tap to review & reset PulseShield HUD',
      ctaLabel: 'Return to HUD',
      tone: 'completed',
    };
  }

  if (
    params.emergency.status === 'DISPATCHED' &&
    params.emergency.assignedAmbulanceId
  ) {
    const statusLabel = params.progressStatus
      ? formatProgressLabel(params.progressStatus)
      : 'Dispatched';
    const eta =
      params.ambulanceTelemetry?.etaLabel ||
      params.patientProgress?.hospitalEta ||
      params.emergency.hospitalEta ||
      null;
    const distance =
      typeof params.ambulanceTelemetry?.distanceKm === 'number' &&
      params.ambulanceTelemetry.distanceKm > 0
        ? `${params.ambulanceTelemetry.distanceKm} km`
        : null;
    const detailParts = [
      unit ? `Unit ${unit}` : null,
      distance,
      eta ? (eta === 'Arrived' ? 'On scene' : `ETA ${eta}`) : null,
    ].filter(Boolean);

    return {
      headline:
        params.progressStatus === 'ARRIVED'
          ? `Ambulance Arrived${unit ? ` · ${unit}` : ''}`
          : `Ambulance ${statusLabel}`,
      detail:
        detailParts.length > 0
          ? detailParts.join(' · ')
          : 'Live ambulance GPS tracking active',
      ctaLabel: 'Track Live',
      tone: 'dispatched',
    };
  }

  return {
    headline: 'Waiting for Ambulance',
    detail: 'SOS sent to ER Dispatch · Monitoring locked',
    ctaLabel: 'Open Alert',
    tone: 'waiting',
  };
}
