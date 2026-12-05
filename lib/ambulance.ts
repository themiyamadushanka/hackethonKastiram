import { formatDistanceKm, formatEtaMinutes, haversineDistanceKm } from './escalation';
import type {
  AmbulanceProgressStatus,
  EmergencyStatus,
  GpsCoordinates,
  LiveAmbulanceData,
  PatientDispatchProgress,
} from './types';

/**
 * Second named Firestore database in Firebase project gen-lang-client-0976556008
 * used by Module 4 (Ambulance Driver Android App) for live ambulance GPS & patient progress.
 */
export const AMBULANCE_FIRESTORE_DATABASE_ID =
  'ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07';

export const PROGRESS_STEPS: readonly AmbulanceProgressStatus[] = [
  'DISPATCHED',
  'EN_ROUTE',
  'ARRIVED',
  'COMPLETED',
] as const;

function toFiniteCoordinate(value: unknown, min: number, max: number): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      return parsed;
    }
  }
  return null;
}

function toTimestampMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    // Handle seconds vs milliseconds timestamps
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'object') {
    const obj = value as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.toDate === 'function') {
      const ms = obj.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return Math.round(obj.seconds * 1000);
    }
  }
  return null;
}

function readStringField(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

/**
 * Extracts valid lat/lng coordinates from an ambulance document.
 * Checks top-level `lat`/`lng` first, then falls back to nested `gps.lat`/`gps.lng`
 * or Firestore GeoPoint (`location.latitude`/`location.longitude`).
 */
export function extractAmbulanceCoordinates(
  raw: Record<string, unknown>
): GpsCoordinates | null {
  const topLat = toFiniteCoordinate(raw.lat, -90, 90);
  const topLng = toFiniteCoordinate(raw.lng, -180, 180);
  if (topLat !== null && topLng !== null && !(topLat === 0 && topLng === 0)) {
    return { lat: topLat, lng: topLng };
  }

  const gpsObj =
    raw.gps && typeof raw.gps === 'object'
      ? (raw.gps as Record<string, unknown>)
      : null;
  if (gpsObj) {
    const gpsLat = toFiniteCoordinate(gpsObj.lat ?? gpsObj.latitude, -90, 90);
    const gpsLng = toFiniteCoordinate(gpsObj.lng ?? gpsObj.longitude, -180, 180);
    if (gpsLat !== null && gpsLng !== null && !(gpsLat === 0 && gpsLng === 0)) {
      return { lat: gpsLat, lng: gpsLng };
    }
  }

  const locObj =
    raw.location && typeof raw.location === 'object'
      ? (raw.location as Record<string, unknown>)
      : null;
  if (locObj) {
    const locLat = toFiniteCoordinate(locObj.lat ?? locObj.latitude, -90, 90);
    const locLng = toFiniteCoordinate(locObj.lng ?? locObj.longitude, -180, 180);
    if (locLat !== null && locLng !== null && !(locLat === 0 && locLng === 0)) {
      return { lat: locLat, lng: locLng };
    }
  }

  return null;
}

/**
 * Parses a Firestore `ambulances/{assignedAmbulanceId}` snapshot payload from the Module 4 database.
 */
export function parseAmbulanceDocument(
  ambulanceId: string,
  raw: Record<string, unknown> | null | undefined
): LiveAmbulanceData | null {
  if (!raw || typeof raw !== 'object') return null;

  const coords = extractAmbulanceCoordinates(raw);
  const unitNumber =
    readStringField(raw.unitNumber) ||
    readStringField(raw.unitId) ||
    readStringField(raw.callSign) ||
    ambulanceId;
  const driverName =
    readStringField(raw.driverName) ||
    readStringField(raw.paramedicName) ||
    'Assigned Crew';
  const status = readStringField(raw.status) || 'DISPATCHED';
  const lastUpdatedMs = toTimestampMillis(
    raw.lastUpdated ?? raw.updatedAt ?? raw.timestamp
  );

  return {
    id: ambulanceId,
    lat: coords ? coords.lat : null,
    lng: coords ? coords.lng : null,
    unitNumber,
    driverName,
    status,
    lastUpdatedMs,
  };
}

/**
 * Normalizes progress status strings from `patients/{emergencyId}` or `ambulances/{id}`
 * into the 4 canonical progression states.
 */
export function normalizeProgressStatus(
  rawStatus: unknown
): AmbulanceProgressStatus | null {
  if (typeof rawStatus !== 'string') return null;
  const cleaned = rawStatus.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (cleaned === 'DISPATCHED' || cleaned === 'ASSIGNED') {
    return 'DISPATCHED';
  }
  if (
    cleaned === 'EN_ROUTE' ||
    cleaned === 'ENROUTE' ||
    cleaned === 'ON_THE_WAY' ||
    cleaned === 'IN_TRANSIT' ||
    cleaned === 'RESPONDING'
  ) {
    return 'EN_ROUTE';
  }
  if (cleaned === 'ARRIVED' || cleaned === 'ON_SCENE' || cleaned === 'AT_SCENE') {
    return 'ARRIVED';
  }
  if (
    cleaned === 'COMPLETED' ||
    cleaned === 'RESOLVED' ||
    cleaned === 'DONE' ||
    cleaned === 'HANDED_OVER'
  ) {
    return 'COMPLETED';
  }
  return null;
}

/**
 * Parses a Firestore `patients/{emergencyId}` snapshot payload from the Module 4 database.
 */
export function parsePatientProgressDocument(
  emergencyId: string,
  raw: Record<string, unknown> | null | undefined
): PatientDispatchProgress | null {
  if (!raw || typeof raw !== 'object') return null;

  const status =
    normalizeProgressStatus(
      raw.status ?? raw.dispatchStatus ?? raw.progressStatus ?? raw.stage
    ) ?? 'DISPATCHED';

  return {
    emergencyId,
    status,
    unitNumber:
      readStringField(raw.unitNumber) || readStringField(raw.unitId) || null,
    driverName: readStringField(raw.driverName) || null,
    hospitalEta:
      readStringField(raw.hospitalEta) || readStringField(raw.eta) || null,
    updatedAtMs: toTimestampMillis(
      raw.lastUpdated ?? raw.updatedAt ?? raw.timestamp
    ),
  };
}

/**
 * Pure lifecycle predicate deciding whether Module 1 should keep live listeners active
 * against the Module 4 ambulance database. Automatically evaluates to false when
 * the emergency is RESOLVED, patient progress is COMPLETED, or the user signs out.
 */
export function shouldTrackLiveAmbulance(params: {
  signedIn: boolean;
  emergencyStatus: EmergencyStatus | null | undefined;
  assignedAmbulanceId: string | null | undefined;
  patientStatus?: AmbulanceProgressStatus | null;
}): boolean {
  if (!params.signedIn) return false;
  if (params.emergencyStatus !== 'DISPATCHED') return false;
  if (!params.assignedAmbulanceId || !params.assignedAmbulanceId.trim()) {
    return false;
  }
  if (params.patientStatus === 'COMPLETED') return false;
  return true;
}

export interface AmbulanceTelemetry {
  distanceKm: number | null;
  etaMinutes: number | null;
  etaLabel: string;
  isRoadDistance: boolean;
}

/**
 * Computes live ambulance-to-patient distance & ETA.
 * Uses Routes API road distance/duration when available; otherwise calculates Haversine
 * distance and ETA (~40 km/h emergency response speed), preferring explicit `hospitalEta`
 * when ambulance coordinates are not yet available.
 */
export function computeAmbulanceTelemetry(params: {
  ambulanceCoords: GpsCoordinates | null;
  patientCoords: GpsCoordinates | null;
  roadDistanceMeters?: number | null;
  roadDurationMillis?: number | null;
  hospitalEta?: string | null;
  progressStatus?: AmbulanceProgressStatus | null;
}): AmbulanceTelemetry {
  if (params.progressStatus === 'ARRIVED') {
    return {
      distanceKm: 0,
      etaMinutes: 0,
      etaLabel: 'Arrived',
      isRoadDistance: Boolean(params.roadDistanceMeters),
    };
  }
  if (params.progressStatus === 'COMPLETED') {
    return {
      distanceKm: 0,
      etaMinutes: 0,
      etaLabel: 'Completed',
      isRoadDistance: Boolean(params.roadDistanceMeters),
    };
  }

  const hasRoadDistance =
    typeof params.roadDistanceMeters === 'number' &&
    Number.isFinite(params.roadDistanceMeters) &&
    params.roadDistanceMeters > 0;
  const hasRoadDuration =
    typeof params.roadDurationMillis === 'number' &&
    Number.isFinite(params.roadDurationMillis) &&
    params.roadDurationMillis > 0;

  if (hasRoadDistance) {
    const distanceKm = formatDistanceKm(params.roadDistanceMeters as number);
    const etaMinutes = hasRoadDuration
      ? formatEtaMinutes(params.roadDurationMillis as number)
      : Math.max(1, Math.round((distanceKm / 40) * 60));
    return {
      distanceKm,
      etaMinutes,
      etaLabel: `${etaMinutes} min`,
      isRoadDistance: true,
    };
  }

  if (params.ambulanceCoords && params.patientCoords) {
    const straightKm = haversineDistanceKm(
      params.ambulanceCoords,
      params.patientCoords
    );
    const distanceKm =
      straightKm < 0.05 ? 0.1 : Number(straightKm.toFixed(1));
    // Emergency vehicle urban average speed (~40 km/h) with 1.25 road winding factor
    const estimatedMinutes = Math.max(
      1,
      Math.round(((straightKm * 1.25) / 40) * 60)
    );
    const trimmedHospitalEta = params.hospitalEta?.trim();
    return {
      distanceKm,
      etaMinutes: estimatedMinutes,
      etaLabel: trimmedHospitalEta || `${estimatedMinutes} min`,
      isRoadDistance: false,
    };
  }

  const fallbackEta = params.hospitalEta?.trim() || 'En Route';
  return {
    distanceKm: null,
    etaMinutes: null,
    etaLabel: fallbackEta,
    isRoadDistance: false,
  };
}

/**
 * Determines whether the ambulance moved enough to justify re-querying Routes API
 * (prevents excessive quota usage on 1-second GPS ticks while marker moves continuously).
 */
export function hasMovedEnoughForReroute(
  previous: GpsCoordinates | null,
  current: GpsCoordinates | null,
  minMeters = 35
): boolean {
  if (!current) return false;
  if (!previous) return true;
  const movedMeters = haversineDistanceKm(previous, current) * 1000;
  return movedMeters >= minMeters;
}

export function formatRelativeLastUpdated(
  lastUpdatedMs: number | null,
  nowMs: number = Date.now()
): string {
  if (!lastUpdatedMs || !Number.isFinite(lastUpdatedMs)) return 'Live';
  const diffSec = Math.max(0, Math.floor((nowMs - lastUpdatedMs) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

export function formatProgressLabel(status: AmbulanceProgressStatus): string {
  switch (status) {
    case 'DISPATCHED':
      return 'Dispatched';
    case 'EN_ROUTE':
      return 'En Route';
    case 'ARRIVED':
      return 'Arrived';
    case 'COMPLETED':
      return 'Completed';
  }
}

/**
 * Detects Firebase Firestore permission-denied errors across SDK versions.
 */
export function isFirestorePermissionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    if (typeof error === 'string') {
      return /permission[-_\s]?denied|missing or insufficient permissions/i.test(
        error
      );
    }
    return false;
  }
  const errObj = error as { code?: unknown; message?: unknown };
  if (
    typeof errObj.code === 'string' &&
    /permission[-_\s]?denied/i.test(errObj.code)
  ) {
    return true;
  }
  if (
    typeof errObj.message === 'string' &&
    /permission[-_\s]?denied|missing or insufficient permissions/i.test(
      errObj.message
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Parses optional mirrored ambulance fields directly from Module 1's `emergencies/{docId}`
 * document in case Module 2 or Module 4 mirrors ambulance coordinates or crew info there.
 */
export function parseEmergencyFallbackAmbulance(
  assignedAmbulanceId: string | null,
  raw: Record<string, unknown> | null | undefined
): LiveAmbulanceData | null {
  if (!assignedAmbulanceId || !raw || typeof raw !== 'object') return null;

  const nestedObj =
    raw.ambulance && typeof raw.ambulance === 'object'
      ? (raw.ambulance as Record<string, unknown>)
      : raw.liveAmbulance && typeof raw.liveAmbulance === 'object'
        ? (raw.liveAmbulance as Record<string, unknown>)
        : null;

  const mirroredCoords =
    (nestedObj ? extractAmbulanceCoordinates(nestedObj) : null) ??
    extractAmbulanceCoordinates({
      lat: raw.ambulanceLat,
      lng: raw.ambulanceLng,
      gps: raw.ambulanceGps ?? raw.liveLocation,
      location: raw.ambulanceLocation,
    }) ??
    null;

  const unitNumber =
    (nestedObj
      ? readStringField(nestedObj.unitNumber) ||
        readStringField(nestedObj.unitId)
      : null) ||
    readStringField(raw.ambulanceUnitNumber) ||
    readStringField(raw.ambulanceUnitId) ||
    readStringField(raw.unitNumber);
  const driverName =
    (nestedObj ? readStringField(nestedObj.driverName) : null) ||
    readStringField(raw.ambulanceDriverName) ||
    readStringField(raw.assignedDriverName);
  const status =
    (nestedObj ? readStringField(nestedObj.status) : null) ||
    readStringField(raw.ambulanceStatus) ||
    readStringField(raw.dispatchStatus);
  const lastUpdatedMs = toTimestampMillis(
    (nestedObj ? nestedObj.lastUpdated ?? nestedObj.updatedAt : null) ??
      raw.ambulanceLastUpdated ??
      raw.dispatchedAt ??
      raw.updatedAt
  );

  if (!mirroredCoords && !unitNumber && !driverName && !status) {
    return null;
  }

  return {
    id: assignedAmbulanceId,
    lat: mirroredCoords ? mirroredCoords.lat : null,
    lng: mirroredCoords ? mirroredCoords.lng : null,
    unitNumber: unitNumber || assignedAmbulanceId,
    driverName: driverName || 'Assigned Crew',
    status: status || 'DISPATCHED',
    lastUpdatedMs,
  };
}

/**
 * Distance threshold (in km) within which an allocated ambulance is considered
 * "very near" and cancellation/reset becomes locked until the trip ends.
 */
export const AMBULANCE_CANCEL_LOCK_KM = 0.5;

export type EmergencyMapVisibility = 'waiting' | 'live_map' | 'completed';

export interface CancellationLockState {
  locked: boolean;
  isTripCompleted: boolean;
  actionLabel: string;
  lockReason: string | null;
}

/**
 * Controls whether the emergency screen should show:
 * - 'waiting': No map — waiting for ER to allocate an ambulance driver
 * - 'live_map': Active allocated ambulance — show live moving ambulance tracking map
 * - 'completed': Trip finished / resolved — hide map and show Trip Completed card
 */
export function getEmergencyMapVisibility(params: {
  emergencyStatus: EmergencyStatus | null | undefined;
  assignedAmbulanceId: string | null | undefined;
  progressStatus?: AmbulanceProgressStatus | null;
}): EmergencyMapVisibility {
  if (
    params.progressStatus === 'COMPLETED' ||
    params.emergencyStatus === 'RESOLVED'
  ) {
    return 'completed';
  }
  if (
    params.emergencyStatus === 'DISPATCHED' &&
    Boolean(params.assignedAmbulanceId && params.assignedAmbulanceId.trim())
  ) {
    return 'live_map';
  }
  return 'waiting';
}

/**
 * Determines whether the user is allowed to cancel or reset the active emergency.
 * Once an allocated ambulance is very near (<= 0.5 km) or ARRIVED, cancellation
 * and reset are locked until the driver finishes the trip (COMPLETED / RESOLVED).
 */
export function getCancellationLockState(params: {
  emergencyStatus: EmergencyStatus | null | undefined;
  assignedAmbulanceId: string | null | undefined;
  distanceKm: number | null | undefined;
  progressStatus?: AmbulanceProgressStatus | null;
}): CancellationLockState {
  const isTripCompleted =
    params.progressStatus === 'COMPLETED' ||
    params.emergencyStatus === 'RESOLVED';

  if (isTripCompleted) {
    return {
      locked: false,
      isTripCompleted: true,
      actionLabel: 'Reset to HUD',
      lockReason: null,
    };
  }

  const hasAssignedAmbulance =
    params.emergencyStatus === 'DISPATCHED' &&
    Boolean(params.assignedAmbulanceId && params.assignedAmbulanceId.trim());

  if (!hasAssignedAmbulance) {
    return {
      locked: false,
      isTripCompleted: false,
      actionLabel: 'Cancel Emergency',
      lockReason: null,
    };
  }

  const isArrived = params.progressStatus === 'ARRIVED';
  const isVeryNear =
    typeof params.distanceKm === 'number' &&
    Number.isFinite(params.distanceKm) &&
    params.distanceKm <= AMBULANCE_CANCEL_LOCK_KM;

  if (isArrived || isVeryNear) {
    const distanceNote = isArrived
      ? 'The allocated ambulance has arrived at your location.'
      : `The allocated ambulance is very near (${Math.max(0.05, Number((params.distanceKm as number).toFixed(2)))} km away).`;
    return {
      locked: true,
      isTripCompleted: false,
      actionLabel: 'Cancel Locked',
      lockReason: `${distanceNote} Cancellation and reset are locked until the driver clicks End Trip.`,
    };
  }

  return {
    locked: false,
    isTripCompleted: false,
    actionLabel: 'Cancel Ambulance',
    lockReason: null,
  };
}


