import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  limit,
  query,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import appletConfig from '@/firebase-applet-config.json';
import {
  DEFAULT_MEDICAL_PROFILE,
  type ActivityEventType,
  type ActivityLogEntry,
  type EmergencyRecord,
  type EmergencyStatus,
  type LiveAmbulanceData,
  type MedicalProfile,
  type PatientDispatchProgress,
} from './types';
import { sanitizeActivityPayload } from './activities';
import { validateMedicalProfile } from './escalation';
import {
  AMBULANCE_FIRESTORE_DATABASE_ID,
  isFirestorePermissionError,
  parseAmbulanceDocument,
  parseEmergencyFallbackAmbulance,
  parsePatientProgressDocument,
} from './ambulance';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

interface PulseShieldFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function resolveFirebaseConfig(): PulseShieldFirebaseConfig | null {
  const envApiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const envProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  if (envApiKey && envProjectId) {
    return {
      apiKey: envApiKey,
      authDomain:
        process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
        `${envProjectId}.firebaseapp.com`,
      projectId: envProjectId,
      storageBucket:
        process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
        `${envProjectId}.firebasestorage.app`,
      messagingSenderId:
        process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '',
      firestoreDatabaseId:
        process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID ||
        appletConfig.firestoreDatabaseId,
    };
  }

  if (
    appletConfig &&
    appletConfig.apiKey &&
    appletConfig.projectId &&
    appletConfig.projectId !== 'remixed-project-id'
  ) {
    return {
      apiKey: appletConfig.apiKey,
      authDomain: appletConfig.authDomain,
      projectId: appletConfig.projectId,
      storageBucket: appletConfig.storageBucket,
      messagingSenderId: appletConfig.messagingSenderId,
      appId: appletConfig.appId,
      firestoreDatabaseId: appletConfig.firestoreDatabaseId,
    };
  }

  return null;
}

const resolvedConfig = resolveFirebaseConfig();

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let ambulanceDb: Firestore | null = null;

if (typeof window !== 'undefined' && resolvedConfig) {
  try {
    app = getApps().length > 0 ? getApps()[0] : initializeApp(resolvedConfig);
    try {
      auth = initializeAuth(app, {
        persistence: [
          indexedDBLocalPersistence,
          browserLocalPersistence,
          inMemoryPersistence,
        ],
        popupRedirectResolver: browserPopupRedirectResolver,
      });
    } catch {
      // Auth was already initialized on this FirebaseApp instance (e.g., Fast Refresh)
      auth = getAuth(app);
    }
    db = resolvedConfig.firestoreDatabaseId
      ? getFirestore(app, resolvedConfig.firestoreDatabaseId)
      : getFirestore(app);
    ambulanceDb = getFirestore(app, AMBULANCE_FIRESTORE_DATABASE_ID);
  } catch (err) {
    console.error('Firebase initialization failed; falling back to Demo Mode.', err);
    app = null;
    auth = null;
    db = null;
    ambulanceDb = null;
  }
}

export const isFirebaseConfigured = Boolean(resolvedConfig);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export { app, auth, db, ambulanceDb, browserPopupRedirectResolver };

export function isFirebasePopupAssertionError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : typeof error === 'object' && error !== null && 'message' in error
          ? String((error as { message?: unknown }).message ?? '')
          : '';
  return /Pending promise was never set/i.test(msg);
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<boolean> {
  if (!db || connectionTested) return Boolean(db);
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // A permission-denied response confirms Firestore is reachable and rules are active
    return true;
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function fetchUserMedicalProfile(
  uid: string
): Promise<MedicalProfile | null> {
  if (!db) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      name: typeof data.name === 'string' ? data.name : DEFAULT_MEDICAL_PROFILE.name,
      bloodType: data.bloodType || DEFAULT_MEDICAL_PROFILE.bloodType,
      allergies: typeof data.allergies === 'string' ? data.allergies : '',
      conditions: typeof data.conditions === 'string' ? data.conditions : '',
      emergencyContact:
        typeof data.emergencyContact === 'string' ? data.emergencyContact : '',
      webhookUrl: typeof data.webhookUrl === 'string' ? data.webhookUrl : '',
      updatedAt:
        data.updatedAt && typeof data.updatedAt.toDate === 'function'
          ? data.updatedAt.toDate().toISOString()
          : new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserMedicalProfile(
  uid: string,
  profile: MedicalProfile
): Promise<MedicalProfile> {
  if (!db) {
    throw new Error('Firestore is not initialized.');
  }
  const validation = validateMedicalProfile(profile);
  if (!validation.valid) {
    throw new Error(Object.values(validation.errors)[0] || 'Invalid medical profile.');
  }

  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), {
      name: validation.sanitized.name,
      bloodType: validation.sanitized.bloodType,
      allergies: validation.sanitized.allergies,
      conditions: validation.sanitized.conditions,
      emergencyContact: validation.sanitized.emergencyContact,
      webhookUrl: validation.sanitized.webhookUrl,
      updatedAt: serverTimestamp(),
    });
    return {
      ...validation.sanitized,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createEmergencyRecord(
  record: Omit<EmergencyRecord, 'id' | 'timestamp' | 'status' | 'hospitalEta'>
): Promise<EmergencyRecord> {
  if (!db) {
    throw new Error('Firestore is not initialized.');
  }
  const docId = `em_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `emergencies/${docId}`;

  const safeDriverName =
    (record.driverName || '').trim().slice(0, 100) || 'Driver';
  const safeSnapshot = (record.snapshotBase64 || '').slice(0, 195000);
  const safeBrief =
    (record.triageBrief || '').trim().slice(0, 4000) ||
    'Emergency medical dispatch initiated.';
  const rawLat = Number(record.gps?.lat);
  const rawLng = Number(record.gps?.lng);
  const safeLat =
    Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat : 0;
  const safeLng =
    Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng : 0;
  const validBloodTypes = new Set([
    'O+',
    'O-',
    'A+',
    'A-',
    'B+',
    'B-',
    'AB+',
    'AB-',
    'Unknown',
  ]);
  const safeBloodType = validBloodTypes.has(record.medicalProfile?.bloodType)
    ? record.medicalProfile.bloodType
    : 'Unknown';

  const payload = {
    driverId: record.driverId,
    driverName: safeDriverName,
    snapshotBase64: safeSnapshot,
    gps: {
      lat: safeLat,
      lng: safeLng,
    },
    medicalProfile: {
      name:
        (record.medicalProfile?.name || '').trim().slice(0, 100) ||
        safeDriverName,
      bloodType: safeBloodType,
      allergies: (record.medicalProfile?.allergies || '').trim().slice(0, 300),
      conditions: (record.medicalProfile?.conditions || '').trim().slice(0, 300),
      emergencyContact: (record.medicalProfile?.emergencyContact || '')
        .trim()
        .slice(0, 120),
    },
    triageBrief: safeBrief,
    timestamp: serverTimestamp(),
    status: 'CRITICAL' as EmergencyStatus,
    hospitalEta: null,
  };

  try {
    await setDoc(doc(db, 'emergencies', docId), payload);
    return {
      id: docId,
      driverId: payload.driverId,
      driverName: payload.driverName,
      snapshotBase64: payload.snapshotBase64,
      gps: payload.gps,
      medicalProfile: payload.medicalProfile,
      triageBrief: payload.triageBrief,
      timestamp: new Date().toISOString(),
      status: 'CRITICAL',
      hospitalEta: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToEmergency(
  docId: string,
  onChange: (update: {
    status: EmergencyStatus;
    hospitalEta: string | null;
    assignedAmbulanceId: string | null;
    fallbackAmbulance: LiveAmbulanceData | null;
  }) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!db) {
    return () => {};
  }
  const path = `emergencies/${docId}`;
  return onSnapshot(
    doc(db, 'emergencies', docId),
    (snapshot) => {
      if (!snapshot.exists()) return;
      const data = snapshot.data() as Record<string, unknown>;
      const status = (data.status as EmergencyStatus) || 'CRITICAL';
      const hospitalEta =
        typeof data.hospitalEta === 'string' && data.hospitalEta.trim()
          ? data.hospitalEta.trim()
          : null;
      const rawAssignedId =
        typeof data.assignedAmbulanceId === 'string' &&
        data.assignedAmbulanceId.trim()
          ? data.assignedAmbulanceId.trim()
          : typeof data.ambulanceId === 'string' && data.ambulanceId.trim()
            ? data.ambulanceId.trim()
            : null;
      const fallbackAmbulance = parseEmergencyFallbackAmbulance(
        rawAssignedId,
        data
      );
      onChange({
        status,
        hospitalEta,
        assignedAmbulanceId: rawAssignedId,
        fallbackAmbulance,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export class CrossDatabasePermissionError extends Error {
  readonly code = 'permission-denied';
  readonly path: string;

  constructor(path: string) {
    super(
      `Read permission required on Module 4 Firestore database (${AMBULANCE_FIRESTORE_DATABASE_ID}) for ${path}.`
    );
    this.name = 'CrossDatabasePermissionError';
    this.path = path;
  }
}

/**
 * Real-time listener on Module 4's named Firestore database
 * (`ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07`) for live ambulance GPS,
 * unit number, driver name, status, and lastUpdated.
 */
export function subscribeToAmbulanceLocation(
  ambulanceId: string,
  onChange: (ambulance: LiveAmbulanceData | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!ambulanceDb || !ambulanceId.trim()) {
    return () => {};
  }
  const cleanId = ambulanceId.trim();
  const path = `${AMBULANCE_FIRESTORE_DATABASE_ID}/ambulances/${cleanId}`;
  return onSnapshot(
    doc(ambulanceDb, 'ambulances', cleanId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onChange(null);
        return;
      }
      onChange(
        parseAmbulanceDocument(
          cleanId,
          snapshot.data() as Record<string, unknown>
        )
      );
    },
    (error) => {
      if (isFirestorePermissionError(error)) {
        const permErr = new CrossDatabasePermissionError(path);
        console.warn(
          `[PulseShield] Module 4 Firestore rules denied read on ${path}. Update rules on database ${AMBULANCE_FIRESTORE_DATABASE_ID} to allow verified signed-in drivers to read ambulances/{ambulanceId}.`
        );
        onError?.(permErr);
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

/**
 * Real-time listener on Module 4's named Firestore database
 * (`ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07`) for live patient dispatch
 * progression (`DISPATCHED`, `EN_ROUTE`, `ARRIVED`, `COMPLETED`).
 */
export function subscribeToPatientProgress(
  emergencyId: string,
  onChange: (progress: PatientDispatchProgress | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!ambulanceDb || !emergencyId.trim()) {
    return () => {};
  }
  const cleanId = emergencyId.trim();
  const path = `${AMBULANCE_FIRESTORE_DATABASE_ID}/patients/${cleanId}`;
  return onSnapshot(
    doc(ambulanceDb, 'patients', cleanId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onChange(null);
        return;
      }
      onChange(
        parsePatientProgressDocument(
          cleanId,
          snapshot.data() as Record<string, unknown>
        )
      );
    },
    (error) => {
      if (isFirestorePermissionError(error)) {
        const permErr = new CrossDatabasePermissionError(path);
        console.warn(
          `[PulseShield] Module 4 Firestore rules denied read on ${path}. Update rules on database ${AMBULANCE_FIRESTORE_DATABASE_ID} to allow verified signed-in drivers to read patients/{emergencyId}.`
        );
        onError?.(permErr);
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function resolveEmergencyRecord(docId: string): Promise<void> {
  if (!db) return;
  const path = `emergencies/${docId}`;
  try {
    await updateDoc(doc(db, 'emergencies', docId), {
      status: 'RESOLVED',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchUserEmergencies(
  uid: string
): Promise<EmergencyRecord[]> {
  if (!db || !uid.trim()) return [];
  const path = 'emergencies';
  try {
    const q = query(
      collection(db, 'emergencies'),
      where('driverId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const rawTimestamp = data.timestamp as
        | { toDate?: () => Date }
        | string
        | undefined;
      const isoTimestamp =
        rawTimestamp && typeof rawTimestamp === 'object' && typeof rawTimestamp.toDate === 'function'
          ? rawTimestamp.toDate().toISOString()
          : typeof rawTimestamp === 'string'
            ? rawTimestamp
            : new Date().toISOString();
      const gpsObj =
        data.gps && typeof data.gps === 'object'
          ? (data.gps as { lat?: number; lng?: number })
          : { lat: 0, lng: 0 };
      const medObj =
        data.medicalProfile && typeof data.medicalProfile === 'object'
          ? (data.medicalProfile as Record<string, unknown>)
          : {};
      const assignedId =
        typeof data.assignedAmbulanceId === 'string' &&
        data.assignedAmbulanceId.trim()
          ? data.assignedAmbulanceId.trim()
          : typeof data.ambulanceId === 'string' && data.ambulanceId.trim()
            ? data.ambulanceId.trim()
            : null;

      return {
        id: docSnap.id,
        driverId: typeof data.driverId === 'string' ? data.driverId : uid,
        driverName:
          typeof data.driverName === 'string'
            ? data.driverName
            : DEFAULT_MEDICAL_PROFILE.name,
        snapshotBase64: '',
        gps: {
          lat: typeof gpsObj.lat === 'number' ? gpsObj.lat : 0,
          lng: typeof gpsObj.lng === 'number' ? gpsObj.lng : 0,
        },
        medicalProfile: {
          name:
            typeof medObj.name === 'string'
              ? medObj.name
              : DEFAULT_MEDICAL_PROFILE.name,
          bloodType:
            (medObj.bloodType as EmergencyRecord['medicalProfile']['bloodType']) ||
            DEFAULT_MEDICAL_PROFILE.bloodType,
          allergies: typeof medObj.allergies === 'string' ? medObj.allergies : '',
          conditions:
            typeof medObj.conditions === 'string' ? medObj.conditions : '',
          emergencyContact:
            typeof medObj.emergencyContact === 'string'
              ? medObj.emergencyContact
              : '',
        },
        triageBrief:
          typeof data.triageBrief === 'string' ? data.triageBrief : '',
        timestamp: isoTimestamp,
        status: (data.status as EmergencyStatus) || 'CRITICAL',
        hospitalEta:
          typeof data.hospitalEta === 'string' ? data.hospitalEta : null,
        assignedAmbulanceId: assignedId,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchActiveUserEmergency(
  uid: string
): Promise<EmergencyRecord | null> {
  const records = await fetchUserEmergencies(uid);
  const active = records.filter(
    (rec) => rec.status === 'CRITICAL' || rec.status === 'DISPATCHED'
  );
  if (active.length === 0) return null;
  return active.sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
  )[0];
}

const persistedCloudActivityKeys = new Set<string>();

function parseCloudActivityDoc(
  docId: string,
  data: Record<string, unknown>
): ActivityLogEntry {
  const rawCreatedAt = data.createdAt as
    | { toDate?: () => Date }
    | string
    | undefined;
  const isoTimestamp =
    rawCreatedAt &&
    typeof rawCreatedAt === 'object' &&
    typeof rawCreatedAt.toDate === 'function'
      ? rawCreatedAt.toDate().toISOString()
      : typeof rawCreatedAt === 'string'
        ? rawCreatedAt
        : new Date().toISOString();

  const rawGps =
    data.gps && typeof data.gps === 'object'
      ? (data.gps as { lat?: unknown; lng?: unknown })
      : null;
  const gps =
    rawGps && typeof rawGps.lat === 'number' && typeof rawGps.lng === 'number'
      ? { lat: rawGps.lat, lng: rawGps.lng }
      : null;

  return {
    id: docId,
    emergencyId: typeof data.emergencyId === 'string' ? data.emergencyId : docId,
    type: (data.type as ActivityEventType) || 'EMERGENCY_TRIGGERED',
    title: typeof data.title === 'string' ? data.title : 'Emergency Activity',
    description: typeof data.description === 'string' ? data.description : '',
    timestamp: isoTimestamp,
    ambulanceId:
      typeof data.ambulanceId === 'string' ? data.ambulanceId : null,
    unitNumber: typeof data.unitNumber === 'string' ? data.unitNumber : null,
    driverName: typeof data.driverName === 'string' ? data.driverName : null,
    distanceKm: typeof data.distanceKm === 'number' ? data.distanceKm : null,
    etaLabel: typeof data.etaLabel === 'string' ? data.etaLabel : null,
    gps,
    source: 'cloud',
  };
}

/**
 * Permanently saves an immutable driver activity milestone to
 * `users/{uid}/activities/{activityId}`.
 * Deduplicates in-memory and checks for an existing immutable document before
 * writing so page refreshes never waste writes or trigger update-denied errors.
 */
export async function saveUserActivity(
  uid: string,
  incoming: Omit<ActivityLogEntry, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
  }
): Promise<ActivityLogEntry | null> {
  if (!db || !uid.trim()) return null;
  const sanitized = sanitizeActivityPayload(uid, incoming);
  if (!sanitized) return null;

  const { activityId, payload } = sanitized;
  const dedupeKey = `${payload.driverId}::${activityId}`;
  if (persistedCloudActivityKeys.has(dedupeKey)) {
    return null;
  }

  const path = `users/${payload.driverId}/activities/${activityId}`;
  const activityRef = doc(db, 'users', payload.driverId, 'activities', activityId);

  try {
    const existingSnap = await getDoc(activityRef);
    if (existingSnap.exists()) {
      persistedCloudActivityKeys.add(dedupeKey);
      return parseCloudActivityDoc(
        existingSnap.id,
        existingSnap.data() as Record<string, unknown>
      );
    }

    await setDoc(activityRef, {
      ...payload,
      createdAt: serverTimestamp(),
    });
    persistedCloudActivityKeys.add(dedupeKey);

    return {
      id: activityId,
      emergencyId: payload.emergencyId,
      type: payload.type,
      title: payload.title,
      description: payload.description,
      timestamp: incoming.timestamp || new Date().toISOString(),
      ambulanceId: payload.ambulanceId,
      unitNumber: payload.unitNumber,
      driverName: payload.driverName,
      distanceKm: payload.distanceKm,
      etaLabel: payload.etaLabel,
      gps: payload.gps,
      source: 'cloud',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Fetches up to 100 permanent activity records from `users/{uid}/activities`,
 * scoped strictly with `where('driverId', '==', uid)` to satisfy Firestore
 * Query Enforcer rules without requiring a composite index.
 */
export async function fetchUserActivities(
  uid: string
): Promise<ActivityLogEntry[]> {
  if (!db || !uid.trim()) return [];
  const safeUid = uid.trim();
  const path = `users/${safeUid}/activities`;

  try {
    const q = query(
      collection(db, 'users', safeUid, 'activities'),
      where('driverId', '==', safeUid),
      limit(100)
    );
    const snap = await getDocs(q);
    const entries = snap.docs.map((docSnap) => {
      const parsed = parseCloudActivityDoc(
        docSnap.id,
        docSnap.data() as Record<string, unknown>
      );
      persistedCloudActivityKeys.add(`${safeUid}::${docSnap.id}`);
      return parsed;
    });
    return entries.sort(
      (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}


