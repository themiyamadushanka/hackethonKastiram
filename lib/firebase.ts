import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import appletConfig from '@/firebase-applet-config.json';
import {
  DEFAULT_MEDICAL_PROFILE,
  type EmergencyRecord,
  type EmergencyStatus,
  type MedicalProfile,
} from './types';
import { validateMedicalProfile } from './escalation';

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

if (resolvedConfig) {
  try {
    app = getApps().length > 0 ? getApps()[0] : initializeApp(resolvedConfig);
    auth = getAuth(app);
    db = resolvedConfig.firestoreDatabaseId
      ? getFirestore(app, resolvedConfig.firestoreDatabaseId)
      : getFirestore(app);
  } catch (err) {
    console.error('Firebase initialization failed; falling back to Demo Mode.', err);
    app = null;
    auth = null;
    db = null;
  }
}

export const isFirebaseConfigured = Boolean(app && auth && db);
export const googleProvider = new GoogleAuthProvider();
export { app, auth, db };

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
  onChange: (update: { status: EmergencyStatus; hospitalEta: string | null }) => void,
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
      const data = snapshot.data();
      const status = (data.status as EmergencyStatus) || 'CRITICAL';
      const hospitalEta =
        typeof data.hospitalEta === 'string' ? data.hospitalEta : null;
      onChange({ status, hospitalEta });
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
