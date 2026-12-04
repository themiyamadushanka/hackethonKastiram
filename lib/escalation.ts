import {
  BLOOD_TYPES,
  type BloodType,
  type GpsCoordinates,
  type MedicalProfile,
  type NearestHospital,
} from './types';

export interface NormalizedLandmark {
  x: number;
  y: number;
  z?: number;
}

export interface EyeAspectRatioMetrics {
  leftEar: number;
  rightEar: number;
  avgEar: number;
}

export interface VisionSignalInput {
  eyeBlinkLeft: number;
  eyeBlinkRight: number;
  jawOpen: number;
  headPitchDeg: number;
  deltaMs: number;
  leftEar?: number | null;
  rightEar?: number | null;
}

export interface EscalationTrackerState {
  eyesClosedMs: number;
  openGraceMs: number;
  headDroppedMs: number;
  headUprightGraceMs: number;
  recoveryMs: number;
  smoothedBlink: number;
  smoothedEar: number | null;
  isCurrentlyClosed: boolean;
  stage: 'MONITORING' | 'DROWSY_WARNING' | 'VERIFYING' | 'EMERGENCY';
  drowsyAlertActive: boolean;
}

export interface VisionFrameEvaluation {
  nextState: EscalationTrackerState;
  eyesClosed: boolean;
  headDropped: boolean;
  yawning: boolean;
  eyeOpennessPct: number;
  shouldTriggerDrowsyToast: boolean;
  shouldStartCountdown: boolean;
  shouldAutoCancelCountdown: boolean;
  alertnessScore: number;
}

export const VISION_THRESHOLDS = {
  // Blendshape close/open thresholds with hysteresis (handles glasses & uneven lighting)
  EYE_BLINK_CLOSED: 0.42,
  EYE_BLINK_MIN_EACH: 0.28,
  EYE_BLINK_STRONG_SINGLE: 0.55,
  EYE_BLINK_OPEN_RELEASE: 0.28,
  // Geometric pixel-corrected Eye Aspect Ratio (EAR) thresholds
  EAR_CLOSED: 0.185,
  EAR_SOFT_CLOSED: 0.215,
  EAR_OPEN_RELEASE: 0.21,
  // EMA smoothing & anti-jitter grace windows
  EMA_ALPHA: 0.5,
  OPEN_GRACE_RESET_MS: 260,
  // Yawn, head drop, and escalation timings
  JAW_OPEN_YAWN: 0.5,
  HEAD_DROP_PITCH_DEG: 22,
  DROWSY_EYES_MIN_MS: 1500,
  EMERGENCY_TRIGGER_MS: 3000,
  AUTO_CANCEL_RECOVERY_MS: 1500,
} as const;

export const INITIAL_TRACKER_STATE: EscalationTrackerState = {
  eyesClosedMs: 0,
  openGraceMs: 0,
  headDroppedMs: 0,
  headUprightGraceMs: 0,
  recoveryMs: 0,
  smoothedBlink: 0,
  smoothedEar: null,
  isCurrentlyClosed: false,
  stage: 'MONITORING',
  drowsyAlertActive: false,
};

// MediaPipe FaceLandmarker 478-point eye contour indices
export const LEFT_EYE_INDICES = {
  outer: 33,
  inner: 133,
  upper: [160, 159, 158] as const,
  lower: [144, 145, 153] as const,
  contour: [33, 160, 159, 158, 133, 153, 145, 144] as const,
};

export const RIGHT_EYE_INDICES = {
  inner: 362,
  outer: 263,
  upper: [385, 386, 387] as const,
  lower: [380, 374, 373] as const,
  contour: [362, 385, 386, 387, 263, 373, 374, 380] as const,
};

function landmarkDist(
  a: NormalizedLandmark,
  b: NormalizedLandmark,
  aspectRatio: number
): number {
  const dx = (a.x - b.x) * aspectRatio;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Computes pixel-aspect-corrected Eye Aspect Ratio (EAR) from MediaPipe's 478 face landmarks.
 * Typical open eyes: 0.25–0.35; closed eyes: < 0.185.
 */
export function computeEyeAspectRatio(
  landmarks: NormalizedLandmark[] | undefined,
  aspectRatio = 16 / 9
): EyeAspectRatioMetrics | null {
  if (!landmarks || landmarks.length < 390) return null;
  const safeAspect = aspectRatio > 0.2 && aspectRatio < 5 ? aspectRatio : 16 / 9;

  const computeSingle = (
    outerIdx: number,
    innerIdx: number,
    upper: readonly [number, number, number],
    lower: readonly [number, number, number]
  ): number => {
    const outer = landmarks[outerIdx];
    const inner = landmarks[innerIdx];
    if (!outer || !inner) return 0.3;
    const horiz = landmarkDist(outer, inner, safeAspect);
    if (horiz < 1e-5) return 0.3;

    const v1 = landmarkDist(landmarks[upper[0]], landmarks[lower[0]], safeAspect);
    const v2 = landmarkDist(landmarks[upper[1]], landmarks[lower[1]], safeAspect);
    const v3 = landmarkDist(landmarks[upper[2]], landmarks[lower[2]], safeAspect);
    return (v1 + v2 + v3) / (3 * horiz);
  };

  const leftEar = computeSingle(
    LEFT_EYE_INDICES.outer,
    LEFT_EYE_INDICES.inner,
    LEFT_EYE_INDICES.upper,
    LEFT_EYE_INDICES.lower
  );
  const rightEar = computeSingle(
    RIGHT_EYE_INDICES.outer,
    RIGHT_EYE_INDICES.inner,
    RIGHT_EYE_INDICES.upper,
    RIGHT_EYE_INDICES.lower
  );

  return {
    leftEar: Number(leftEar.toFixed(4)),
    rightEar: Number(rightEar.toFixed(4)),
    avgEar: Number(((leftEar + rightEar) / 2).toFixed(4)),
  };
}

export function calculateAlertnessScore(params: {
  eyesClosedMs: number;
  headDroppedMs: number;
  yawning: boolean;
  blinkRate: number;
}): number {
  let score = 98;
  if (params.eyesClosedMs > 0) {
    score -= Math.min(58, Math.round((params.eyesClosedMs / 3000) * 58));
  }
  if (params.headDroppedMs > 0) {
    score -= Math.min(45, Math.round((params.headDroppedMs / 3000) * 45));
  }
  if (params.yawning) {
    score -= 18;
  }
  if (params.blinkRate > 24 || params.blinkRate < 6) {
    score -= 6;
  }
  return Math.max(12, Math.min(100, score));
}

export function evaluateVisionFrame(
  prev: EscalationTrackerState,
  input: VisionSignalInput,
  blinkRate = 14
): VisionFrameEvaluation {
  const dt = Math.max(0, Math.min(1000, input.deltaMs));

  const rawAvgBlink = (input.eyeBlinkLeft + input.eyeBlinkRight) / 2;
  const rawMinBlink = Math.min(input.eyeBlinkLeft, input.eyeBlinkRight);
  const rawAvgEar =
    typeof input.leftEar === 'number' && typeof input.rightEar === 'number'
      ? (input.leftEar + input.rightEar) / 2
      : null;

  // Exponential moving average smoothing to suppress single-frame camera noise
  const alpha = VISION_THRESHOLDS.EMA_ALPHA;
  const smoothedBlink =
    prev.smoothedBlink === 0 && prev.eyesClosedMs === 0
      ? rawAvgBlink
      : prev.smoothedBlink * (1 - alpha) + rawAvgBlink * alpha;
  const smoothedEar =
    rawAvgEar === null
      ? null
      : prev.smoothedEar === null
        ? rawAvgEar
        : prev.smoothedEar * (1 - alpha) + rawAvgEar * alpha;

  // Dual-signal fusion (Blendshapes + Geometric EAR) with Schmitt-trigger hysteresis
  const blendshapeClosed =
    (smoothedBlink >= VISION_THRESHOLDS.EYE_BLINK_CLOSED &&
      rawMinBlink >= VISION_THRESHOLDS.EYE_BLINK_MIN_EACH) ||
    (input.eyeBlinkLeft >= VISION_THRESHOLDS.EYE_BLINK_STRONG_SINGLE &&
      input.eyeBlinkRight >= VISION_THRESHOLDS.EYE_BLINK_STRONG_SINGLE);

  const earClosed =
    smoothedEar !== null && smoothedEar <= VISION_THRESHOLDS.EAR_CLOSED;

  const combinedSoftClosed =
    smoothedEar !== null &&
    smoothedEar <= VISION_THRESHOLDS.EAR_SOFT_CLOSED &&
    smoothedBlink >= 0.32;

  let eyesClosed: boolean;
  if (prev.isCurrentlyClosed) {
    // Stay closed until clearly open (hysteresis prevents flicker near boundary)
    const clearlyOpenByBlend =
      smoothedBlink < VISION_THRESHOLDS.EYE_BLINK_OPEN_RELEASE;
    const clearlyOpenByEar =
      smoothedEar === null || smoothedEar > VISION_THRESHOLDS.EAR_OPEN_RELEASE;
    eyesClosed = !(clearlyOpenByBlend && clearlyOpenByEar);
  } else {
    eyesClosed = blendshapeClosed || earClosed || combinedSoftClosed;
  }

  const yawning = input.jawOpen > VISION_THRESHOLDS.JAW_OPEN_YAWN;
  const headDropped = input.headPitchDeg > VISION_THRESHOLDS.HEAD_DROP_PITCH_DEG;

  // Grace window prevents a single noisy frame from wiping a multi-second closure timer
  let eyesClosedMs = prev.eyesClosedMs;
  let openGraceMs = prev.openGraceMs;
  if (eyesClosed) {
    eyesClosedMs = prev.eyesClosedMs + dt;
    openGraceMs = 0;
  } else {
    openGraceMs = prev.openGraceMs + dt;
    if (openGraceMs >= VISION_THRESHOLDS.OPEN_GRACE_RESET_MS) {
      eyesClosedMs = 0;
    }
  }

  let headDroppedMs = prev.headDroppedMs;
  let headUprightGraceMs = prev.headUprightGraceMs;
  if (headDropped) {
    headDroppedMs = prev.headDroppedMs + dt;
    headUprightGraceMs = 0;
  } else {
    headUprightGraceMs = prev.headUprightGraceMs + dt;
    if (headUprightGraceMs >= VISION_THRESHOLDS.OPEN_GRACE_RESET_MS) {
      headDroppedMs = 0;
    }
  }

  // Normalized 0-100% eye openness meter for clear HUD feedback
  const blinkOpenPct = Math.max(0, Math.min(100, Math.round((1 - smoothedBlink) * 100)));
  const earOpenPct =
    smoothedEar !== null
      ? Math.max(
          0,
          Math.min(100, Math.round(((smoothedEar - 0.12) / 0.18) * 100))
        )
      : blinkOpenPct;
  const eyeOpennessPct =
    smoothedEar !== null ? Math.round((blinkOpenPct + earOpenPct) / 2) : blinkOpenPct;

  let recoveryMs = prev.recoveryMs;
  let stage = prev.stage;
  let drowsyAlertActive = prev.drowsyAlertActive;
  let shouldTriggerDrowsyToast = false;
  let shouldStartCountdown = false;
  let shouldAutoCancelCountdown = false;

  if (prev.stage === 'EMERGENCY') {
    return {
      nextState: {
        eyesClosedMs,
        openGraceMs,
        headDroppedMs,
        headUprightGraceMs,
        recoveryMs: 0,
        smoothedBlink,
        smoothedEar,
        isCurrentlyClosed: eyesClosed,
        stage: 'EMERGENCY',
        drowsyAlertActive: false,
      },
      eyesClosed,
      headDropped,
      yawning,
      eyeOpennessPct,
      shouldTriggerDrowsyToast: false,
      shouldStartCountdown: false,
      shouldAutoCancelCountdown: false,
      alertnessScore: 15,
    };
  }

  if (prev.stage === 'VERIFYING') {
    if (!eyesClosed && !headDropped) {
      recoveryMs = prev.recoveryMs + dt;
      if (recoveryMs >= VISION_THRESHOLDS.AUTO_CANCEL_RECOVERY_MS) {
        stage = 'MONITORING';
        recoveryMs = 0;
        eyesClosedMs = 0;
        headDroppedMs = 0;
        drowsyAlertActive = false;
        shouldAutoCancelCountdown = true;
      }
    } else {
      recoveryMs = 0;
    }
  } else {
    recoveryMs = 0;
    const criticalIncapacity =
      eyesClosedMs >= VISION_THRESHOLDS.EMERGENCY_TRIGGER_MS ||
      headDroppedMs >= VISION_THRESHOLDS.EMERGENCY_TRIGGER_MS;

    if (criticalIncapacity) {
      stage = 'VERIFYING';
      drowsyAlertActive = false;
      shouldStartCountdown = true;
    } else {
      const briefClosure =
        eyesClosedMs >= VISION_THRESHOLDS.DROWSY_EYES_MIN_MS &&
        eyesClosedMs < VISION_THRESHOLDS.EMERGENCY_TRIGGER_MS;

      if (yawning || briefClosure) {
        stage = 'DROWSY_WARNING';
        if (!prev.drowsyAlertActive) {
          shouldTriggerDrowsyToast = true;
          drowsyAlertActive = true;
        }
      } else if (!eyesClosed && !yawning && !headDropped && eyesClosedMs === 0) {
        stage = 'MONITORING';
        drowsyAlertActive = false;
      }
    }
  }

  const alertnessScore = calculateAlertnessScore({
    eyesClosedMs,
    headDroppedMs,
    yawning,
    blinkRate,
  });

  return {
    nextState: {
      eyesClosedMs,
      openGraceMs,
      headDroppedMs,
      headUprightGraceMs,
      recoveryMs,
      smoothedBlink,
      smoothedEar,
      isCurrentlyClosed: eyesClosed,
      stage,
      drowsyAlertActive,
    },
    eyesClosed,
    headDropped,
    yawning,
    eyeOpennessPct,
    shouldTriggerDrowsyToast,
    shouldStartCountdown,
    shouldAutoCancelCountdown,
    alertnessScore,
  };
}

export function extractHeadPitchDegrees(matrixData: Float32Array | number[]): number {
  if (!matrixData || matrixData.length < 16) return 0;
  // MediaPipe facialTransformationMatrixes returns a 4x4 row-major matrix:
  // row 2 elements [r20, r21, r22] sit at indices [8, 9, 10]
  const r21 = matrixData[9];
  const r22 = matrixData[10];
  const pitchRad = Math.atan2(r21, r22);
  const pitchDeg = (pitchRad * 180) / Math.PI;
  return Number(Math.abs(pitchDeg).toFixed(1));
}

export function haversineDistanceKm(a: GpsCoordinates, b: GpsCoordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface HospitalRouteCandidate {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  googleMapsUri?: string;
  businessStatus?: string;
  primaryType?: string;
  types?: string[];
  roadDistanceMeters?: number | null;
  roadDurationMillis?: number | null;
  straightLineMeters?: number | null;
}

const MEDICAL_NAME_PATTERN =
  /\b(hospital|hospitals|medical|clinic|emergency|er|trauma|infirmary|health|healthcare|nursing|sanatorium|dispensary|polyclinic|surgery|surgical|maternity|cardiac|medicare|medcenter|med\s*center|asiri|nawaloka|durdans|apollo|fortis|kaiser|mayo|cedars|langone|ucsf|stanford|mercy|saint|st\.?\s+[a-z]+|general\s+hosp|teaching\s+hosp|base\s+hosp|district\s+hosp|national\s+hosp|rohal|rohal[a-z]*|krankenhaus|hopital|hôpital|clinica|ospedale)\b/i;

const NON_EMERGENCY_CLINIC_PATTERN =
  /\b(dental|dentist|orthodont\w*|optician|optical|veterin\w*|vet\b|pet\s*clinic|animal\s*(hospital|clinic|medical|care))\b/i;

const NON_MEDICAL_NAME_PATTERN =
  /\b(hotel|motel|resort|hostel|inn|guesthouse|restaurant|cafe|bakery|bar|pub|dockyard|supermarket|mart|grocery|hardware|salon|spa|temple|church|mosque|school|college|bookshop|cinema|theater|garage|tyre|tire|motors|showroom|apartments|villa)\b/i;

const NON_MEDICAL_PLACE_TYPES = new Set([
  'lodging',
  'hotel',
  'motel',
  'resort_hotel',
  'bed_and_breakfast',
  'guest_house',
  'restaurant',
  'cafe',
  'bar',
  'store',
  'shopping_mall',
  'supermarket',
  'night_club',
  'movie_theater',
  'car_repair',
  'dentist',
  'dental_clinic',
  'veterinary_care',
]);

/**
 * Filters out user-submitted non-medical POIs (e.g. hotels or shops mistakenly tagged as "hospital" on maps)
 * and non-emergency specialty shops (dental/veterinary) while keeping real hospitals, emergency rooms, and medical centers.
 */
export function isLikelyGenuineHospital(
  candidate: Pick<HospitalRouteCandidate, 'name' | 'types' | 'primaryType'>
): boolean {
  const name = candidate.name.trim();
  if (!name) return false;
  const types = candidate.types ?? [];
  if (
    NON_EMERGENCY_CLINIC_PATTERN.test(name) ||
    types.includes('dentist') ||
    types.includes('dental_clinic') ||
    types.includes('veterinary_care')
  ) {
    return false;
  }
  const hasMedicalName = MEDICAL_NAME_PATTERN.test(name);
  const hasNonMedicalName = NON_MEDICAL_NAME_PATTERN.test(name);
  const hasNonMedicalType = types.some((t) => NON_MEDICAL_PLACE_TYPES.has(t));

  if (hasMedicalName) return true;
  if (hasNonMedicalName || hasNonMedicalType) return false;
  return candidate.primaryType === 'hospital' && types.includes('hospital');
}

export function formatDistanceKm(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 0.1;
  return Math.max(0.1, Number((distanceMeters / 1000).toFixed(1)));
}

export function formatEtaMinutes(durationMillis: number): number {
  if (!Number.isFinite(durationMillis) || durationMillis <= 0) return 1;
  return Math.max(1, Math.round(durationMillis / 60000));
}

/**
 * Ranks live Google Places hospital candidates by actual road driving distance (meters)
 * computed via Google Maps Platform Routes API, breaking ties by driving duration.
 * Excludes permanently closed hospitals and mis-tagged non-medical POIs.
 */
export function rankHospitalsByRoadDistance(
  origin: GpsCoordinates,
  candidates: HospitalRouteCandidate[]
): NearestHospital[] {
  const operational = candidates.filter(
    (c) =>
      c.businessStatus !== 'CLOSED_PERMANENTLY' &&
      Number.isFinite(c.lat) &&
      Number.isFinite(c.lng) &&
      c.name.trim().length > 0
  );

  // Prefer verified genuine hospitals; fall back to operational list only if none match name heuristics
  const genuineOnly = operational.filter((c) => isLikelyGenuineHospital(c));
  const pool = genuineOnly.length > 0 ? genuineOnly : operational;

  const enriched: Array<{
    hospital: NearestHospital;
    sortDistanceMeters: number;
    sortDurationMillis: number;
  }> = pool.map((c) => {
    const hasRoadMetrics =
      typeof c.roadDistanceMeters === 'number' &&
      Number.isFinite(c.roadDistanceMeters) &&
      c.roadDistanceMeters > 0;

    const fallbackMeters =
      typeof c.straightLineMeters === 'number' &&
      Number.isFinite(c.straightLineMeters) &&
      c.straightLineMeters > 0
        ? c.straightLineMeters
        : Math.round(
            haversineDistanceKm(origin, { lat: c.lat, lng: c.lng }) * 1000
          );

    const distanceMeters = hasRoadMetrics
      ? Math.round(c.roadDistanceMeters as number)
      : Math.max(100, Math.round(fallbackMeters));

    const hasRoadDuration =
      typeof c.roadDurationMillis === 'number' &&
      Number.isFinite(c.roadDurationMillis) &&
      c.roadDurationMillis > 0;

    const durationMillis = hasRoadDuration
      ? (c.roadDurationMillis as number)
      : Math.max(60000, Math.round((distanceMeters / 1000 / 35) * 3600000));

    return {
      hospital: {
        placeId: c.placeId,
        name: c.name.trim(),
        address: c.address.trim(),
        distanceKm: formatDistanceKm(distanceMeters),
        distanceMeters,
        etaMinutes: formatEtaMinutes(durationMillis),
        lat: c.lat,
        lng: c.lng,
        googleMapsUri: c.googleMapsUri,
        isRoadDistance: hasRoadMetrics,
        businessStatus: c.businessStatus,
      },
      sortDistanceMeters: distanceMeters,
      sortDurationMillis: durationMillis,
    };
  });

  enriched.sort((a, b) => {
    // Prefer candidates with verified road route data over unroutable ones
    if (a.hospital.isRoadDistance !== b.hospital.isRoadDistance) {
      return a.hospital.isRoadDistance ? -1 : 1;
    }
    if (a.sortDistanceMeters !== b.sortDistanceMeters) {
      return a.sortDistanceMeters - b.sortDistanceMeters;
    }
    return a.sortDurationMillis - b.sortDurationMillis;
  });

  return enriched.map((entry) => entry.hospital);
}

export interface ProfileValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof MedicalProfile, string>>;
  sanitized: MedicalProfile;
}

export function validateMedicalProfile(input: MedicalProfile): ProfileValidationResult {
  const errors: Partial<Record<keyof MedicalProfile, string>> = {};

  const name = (input.name ?? '').trim();
  const bloodType = (input.bloodType ?? 'Unknown') as BloodType;
  const allergies = (input.allergies ?? '').trim();
  const conditions = (input.conditions ?? '').trim();
  const emergencyContact = (input.emergencyContact ?? '').trim();
  const webhookUrl = (input.webhookUrl ?? '').trim();

  if (name.length < 1) {
    errors.name = 'Driver name is required.';
  } else if (name.length > 100) {
    errors.name = 'Driver name must be 100 characters or fewer.';
  }

  if (!BLOOD_TYPES.includes(bloodType)) {
    errors.bloodType = 'Select a valid blood type.';
  }

  if (allergies.length > 300) {
    errors.allergies = 'Allergies must be 300 characters or fewer.';
  }

  if (conditions.length > 300) {
    errors.conditions = 'Conditions must be 300 characters or fewer.';
  }

  if (emergencyContact.length > 120) {
    errors.emergencyContact = 'Emergency contact must be 120 characters or fewer.';
  }

  if (webhookUrl.length > 500) {
    errors.webhookUrl = 'Webhook URL must be 500 characters or fewer.';
  } else if (webhookUrl.length > 0 && !/^https:\/\/.+/.test(webhookUrl)) {
    errors.webhookUrl = 'Webhook URL must begin with https://';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      name: name.slice(0, 100),
      bloodType: BLOOD_TYPES.includes(bloodType) ? bloodType : 'Unknown',
      allergies: allergies.slice(0, 300),
      conditions: conditions.slice(0, 300),
      emergencyContact: emergencyContact.slice(0, 120),
      webhookUrl: webhookUrl.slice(0, 500),
    },
  };
}

export function buildFirstAidSpeechScript(params: {
  driverName: string;
  bloodType: BloodType;
  allergies: string;
  conditions: string;
  emergencyContact: string;
  hospitalEta: string | null;
}): string {
  const allergyNote =
    params.allergies && params.allergies.toLowerCase() !== 'none'
      ? `Critical allergies: ${params.allergies}.`
      : 'No known drug allergies reported.';
  const conditionNote =
    params.conditions && params.conditions.toLowerCase() !== 'none reported'
      ? `Medical conditions: ${params.conditions}.`
      : '';
  const etaNote = params.hospitalEta
    ? `Emergency services have been dispatched with an estimated arrival of ${params.hospitalEta}.`
    : 'Emergency alert has been transmitted to the nearest emergency room.';

  return [
    `Medical emergency alert for ${params.driverName}.`,
    `Check airway and breathing immediately. Do not move the driver unless the vehicle is unsafe.`,
    `Blood type is ${params.bloodType}.`,
    allergyNote,
    conditionNote,
    etaNote,
  ]
    .filter(Boolean)
    .join(' ');
}
