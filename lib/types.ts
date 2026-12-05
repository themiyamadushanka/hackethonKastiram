export type BloodType =
  | 'O+'
  | 'O-'
  | 'A+'
  | 'A-'
  | 'B+'
  | 'B-'
  | 'AB+'
  | 'AB-'
  | 'Unknown';

export const BLOOD_TYPES: readonly BloodType[] = [
  'O+',
  'O-',
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'Unknown',
] as const;

export interface MedicalProfile {
  name: string;
  bloodType: BloodType;
  allergies: string;
  conditions: string;
  emergencyContact: string;
  webhookUrl: string;
  updatedAt?: string;
}

export interface GpsCoordinates {
  lat: number;
  lng: number;
}

export type EmergencyStatus = 'CRITICAL' | 'DISPATCHED' | 'RESOLVED';

export type AmbulanceProgressStatus =
  | 'DISPATCHED'
  | 'EN_ROUTE'
  | 'ARRIVED'
  | 'COMPLETED';

export interface LiveAmbulanceData {
  id: string;
  lat: number | null;
  lng: number | null;
  unitNumber: string;
  driverName: string;
  status: string;
  lastUpdatedMs: number | null;
}

export interface PatientDispatchProgress {
  emergencyId: string;
  status: AmbulanceProgressStatus;
  unitNumber?: string | null;
  driverName?: string | null;
  hospitalEta?: string | null;
  updatedAtMs?: number | null;
}

export interface EmergencyRecord {
  id: string;
  driverId: string;
  driverName: string;
  snapshotBase64: string;
  gps: GpsCoordinates;
  medicalProfile: Omit<MedicalProfile, 'webhookUrl' | 'updatedAt'>;
  triageBrief: string;
  timestamp: string;
  status: EmergencyStatus;
  hospitalEta: string | null;
  assignedAmbulanceId?: string | null;
}

export type EscalationStage = 'MONITORING' | 'DROWSY_WARNING' | 'VERIFYING' | 'EMERGENCY';

export interface VisionMetrics {
  eyesClosed: boolean;
  headDropped: boolean;
  yawning: boolean;
  blinkScore: number;
  jawOpenScore: number;
  headPitchDeg: number;
  alertness: number;
  blinksPerMin: number;
  eyesClosedDurationMs: number;
  headDropDurationMs: number;
  recoveryDurationMs: number;
}

export interface NearestHospital {
  placeId: string;
  name: string;
  address: string;
  distanceKm: number;
  distanceMeters: number;
  etaMinutes: number;
  lat: number;
  lng: number;
  googleMapsUri?: string;
  isRoadDistance: boolean;
  businessStatus?: string;
}

export type AuthMode = 'firebase' | 'demo' | 'unauthenticated';

export interface DriverSession {
  uid: string;
  name: string;
  email: string | null;
  photoURL: string | null;
  mode: AuthMode;
  emailVerified: boolean;
}

export type ActivityEventType =
  | 'EMERGENCY_TRIGGERED'
  | 'AMBULANCE_ALLOCATED'
  | 'AMBULANCE_ARRIVED'
  | 'AMBULANCE_COMPLETED'
  | 'AMBULANCE_CANCELLED';

export type ActivityFilter = 'all' | 'ambulance' | 'cancelled' | 'alerts';

export interface ActivityLogEntry {
  id: string;
  emergencyId: string;
  type: ActivityEventType;
  title: string;
  description: string;
  timestamp: string;
  ambulanceId?: string | null;
  unitNumber?: string | null;
  driverName?: string | null;
  distanceKm?: number | null;
  etaLabel?: string | null;
  gps?: GpsCoordinates | null;
  source?: 'local' | 'cloud';
}

export const DEFAULT_MEDICAL_PROFILE: MedicalProfile = {
  name: 'Alex Mercer',
  bloodType: 'O+',
  allergies: 'Penicillin',
  conditions: 'None reported',
  emergencyContact: 'Sarah Mercer • +1 (415) 555-0194',
  webhookUrl: '',
};
