'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  auth,
  googleProvider,
  isFirebaseConfigured,
  testFirestoreConnection,
  fetchUserMedicalProfile,
  saveUserMedicalProfile,
} from '@/lib/firebase';
import {
  DEFAULT_MEDICAL_PROFILE,
  type AuthMode,
  type DriverSession,
  type MedicalProfile,
} from '@/lib/types';
import { validateMedicalProfile } from '@/lib/escalation';

const DEMO_SESSION_KEY = 'pulseshield_demo_session_v1';
const DEMO_PROFILE_KEY = 'pulseshield_demo_profile_v1';

interface AuthContextValue {
  session: DriverSession | null;
  authReady: boolean;
  syncStatus: 'Synced' | 'Demo';
  profile: MedicalProfile;
  profileSynced: boolean;
  isFirebaseAvailable: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    name: string,
    email: string,
    password: string
  ) => Promise<void>;
  enterGuestMode: (driverName?: string) => void;
  signOut: () => Promise<void>;
  updateMedicalProfile: (next: MedicalProfile) => Promise<MedicalProfile>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadStoredDemoProfile(): MedicalProfile {
  if (typeof window === 'undefined') return DEFAULT_MEDICAL_PROFILE;
  try {
    const raw = window.localStorage.getItem(DEMO_PROFILE_KEY);
    if (!raw) return DEFAULT_MEDICAL_PROFILE;
    const parsed = JSON.parse(raw) as Partial<MedicalProfile>;
    return {
      ...DEFAULT_MEDICAL_PROFILE,
      ...parsed,
    };
  } catch {
    return DEFAULT_MEDICAL_PROFILE;
  }
}

function loadStoredDemoSession(): DriverSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEMO_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as DriverSession;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<DriverSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<MedicalProfile>(DEFAULT_MEDICAL_PROFILE);
  const [profileSynced, setProfileSynced] = useState(false);

  const hydrateFirebaseProfile = useCallback(async (user: User) => {
    const fallbackName = user.displayName || user.email?.split('@')[0] || 'Driver';
    try {
      const remote = await fetchUserMedicalProfile(user.uid);
      if (remote) {
        setProfile(remote);
        setProfileSynced(true);
        return;
      }
    } catch {
      // Unverified email or first-time profile read; fall back to local defaults
    }
    setProfile({
      ...DEFAULT_MEDICAL_PROFILE,
      name: fallbackName,
    });
    setProfileSynced(false);
  }, []);

  useEffect(() => {
    if (isFirebaseConfigured) {
      testFirestoreConnection();
    }

    if (!isFirebaseConfigured || !auth) {
      let active = true;
      queueMicrotask(() => {
        if (!active) return;
        const storedDemo = loadStoredDemoSession();
        if (storedDemo) {
          setSession(storedDemo);
          setProfile(loadStoredDemoProfile());
        }
        setAuthReady(true);
      });
      return () => {
        active = false;
      };
    }

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(DEMO_SESSION_KEY);
        }
        const driverSession: DriverSession = {
          uid: firebaseUser.uid,
          name:
            firebaseUser.displayName ||
            firebaseUser.email?.split('@')[0] ||
            'Driver',
          email: firebaseUser.email,
          photoURL: firebaseUser.photoURL,
          mode: 'firebase',
          emailVerified: firebaseUser.emailVerified,
        };
        setSession(driverSession);
        await hydrateFirebaseProfile(firebaseUser);
      } else {
        const storedDemo = loadStoredDemoSession();
        if (storedDemo) {
          setSession(storedDemo);
          setProfile(loadStoredDemoProfile());
        } else {
          setSession(null);
          setProfile(DEFAULT_MEDICAL_PROFILE);
        }
        setProfileSynced(false);
      }
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, [hydrateFirebaseProfile]);

  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error(
        'Firebase is running in Demo Mode. Use Guest Driver Mode for immediate access.'
      );
    }
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!isFirebaseConfigured || !auth) {
        throw new Error(
          'Firebase is not configured. Use Guest Driver Mode to test immediately.'
        );
      }
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },
    []
  );

  const signUpWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      if (!isFirebaseConfigured || !auth) {
        throw new Error(
          'Firebase is not configured. Use Guest Driver Mode to test immediately.'
        );
      }
      const cred = await createUserWithEmailAndPassword(
        auth,
        email.trim(),
        password
      );
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim() });
      }
    },
    []
  );

  const enterGuestMode = useCallback((driverName?: string) => {
    const storedProfile = loadStoredDemoProfile();
    const resolvedName = (driverName || storedProfile.name || 'Alex Mercer').trim();
    const guestSession: DriverSession = {
      uid: 'guest_driver_demo',
      name: resolvedName,
      email: null,
      photoURL: null,
      mode: 'demo' as AuthMode,
      emailVerified: false,
    };
    const nextProfile: MedicalProfile = {
      ...storedProfile,
      name: resolvedName,
    };
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(guestSession));
      window.localStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(nextProfile));
    }
    setSession(guestSession);
    setProfile(nextProfile);
    setProfileSynced(false);
  }, []);

  const signOut = useCallback(async () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(DEMO_SESSION_KEY);
    }
    if (isFirebaseConfigured && auth && auth.currentUser) {
      await firebaseSignOut(auth);
    }
    setSession(null);
    setProfileSynced(false);
  }, []);

  const updateMedicalProfile = useCallback(
    async (next: MedicalProfile): Promise<MedicalProfile> => {
      const validation = validateMedicalProfile(next);
      if (!validation.valid) {
        throw new Error(
          Object.values(validation.errors)[0] || 'Check form fields.'
        );
      }

      if (
        session &&
        session.mode === 'firebase' &&
        session.emailVerified &&
        isFirebaseConfigured
      ) {
        const saved = await saveUserMedicalProfile(
          session.uid,
          validation.sanitized
        );
        setProfile(saved);
        setProfileSynced(true);
        return saved;
      }

      const localSaved: MedicalProfile = {
        ...validation.sanitized,
        updatedAt: new Date().toISOString(),
      };
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(localSaved));
        if (session?.mode === 'demo') {
          const updatedSession: DriverSession = {
            ...session,
            name: localSaved.name,
          };
          window.localStorage.setItem(
            DEMO_SESSION_KEY,
            JSON.stringify(updatedSession)
          );
          setSession(updatedSession);
        }
      }
      setProfile(localSaved);
      setProfileSynced(false);
      return localSaved;
    },
    [session]
  );

  const syncStatus: 'Synced' | 'Demo' =
    session?.mode === 'firebase' && isFirebaseConfigured ? 'Synced' : 'Demo';

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      authReady,
      syncStatus,
      profile,
      profileSynced,
      isFirebaseAvailable: isFirebaseConfigured,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      enterGuestMode,
      signOut,
      updateMedicalProfile,
    }),
    [
      session,
      authReady,
      syncStatus,
      profile,
      profileSynced,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      enterGuestMode,
      signOut,
      updateMedicalProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
