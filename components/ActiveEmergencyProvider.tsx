'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthProvider';
import {
  CrossDatabasePermissionError,
  createEmergencyRecord,
  fetchActiveUserEmergency,
  isFirebaseConfigured,
  resolveEmergencyRecord,
  saveUserActivity,
  subscribeToAmbulanceLocation,
  subscribeToEmergency,
  subscribeToPatientProgress,
} from '@/lib/firebase';
import {
  getCancellationLockState,
  getEmergencyMapVisibility,
  normalizeProgressStatus,
  shouldTrackLiveAmbulance,
  type AmbulanceTelemetry,
  type CancellationLockState,
  type EmergencyMapVisibility,
} from '@/lib/ambulance';
import {
  loadPersistedActiveEmergency,
  savePersistedActiveEmergency,
  shouldLockDriverMonitoring,
} from '@/lib/activeEmergency';
import { appendActivityLog, markLocalActivitySynced } from '@/lib/activities';
import { buildFirstAidSpeechScript, haversineDistanceKm } from '@/lib/escalation';
import { speakAlert, stopSpeech } from '@/lib/audio';
import type {
  ActivityLogEntry,
  AmbulanceProgressStatus,
  EmergencyRecord,
  GpsCoordinates,
  LiveAmbulanceData,
  NearestHospital,
  PatientDispatchProgress,
} from '@/lib/types';

export interface DispatchEmergencyInput {
  triggerReason: string;
  snapshotBase64: string;
  driverGps: GpsCoordinates | null;
  nearestHospital: NearestHospital | null;
  blinksPerMin: number;
}

interface ActiveEmergencyContextValue {
  activeEmergency: EmergencyRecord | null;
  emergencyHydrated: boolean;
  isMonitoringLocked: boolean;
  liveAmbulance: LiveAmbulanceData | null;
  patientProgress: PatientDispatchProgress | null;
  ambulanceTrackingError: string | null;
  ambulanceTelemetry: AmbulanceTelemetry | null;
  triageError: string | null;
  webhookDispatched: boolean;
  effectiveProgressStatus: AmbulanceProgressStatus | null;
  liveAmbulanceDistanceKm: number | null;
  emergencyMapVisibility: EmergencyMapVisibility;
  cancelLock: CancellationLockState;
  setAmbulanceTelemetry: (telemetry: AmbulanceTelemetry | null) => void;
  retryAmbulanceTracking: () => void;
  dispatchEmergency: (input: DispatchEmergencyInput) => Promise<void>;
  simulateErDispatch: (nearestHospital: NearestHospital | null) => void;
  simulateEndTrip: () => void;
  resolveOrCancelEmergency: () => Promise<boolean>;
  playVoiceFirstAid: () => void;
}

const ActiveEmergencyContext =
  createContext<ActiveEmergencyContextValue | null>(null);

export function ActiveEmergencyProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { session, authReady, profile } = useAuth();

  const [activeEmergency, setActiveEmergency] =
    useState<EmergencyRecord | null>(null);
  const [emergencyHydrated, setEmergencyHydrated] = useState(false);
  const [liveAmbulance, setLiveAmbulance] = useState<LiveAmbulanceData | null>(
    null
  );
  const [patientProgress, setPatientProgress] =
    useState<PatientDispatchProgress | null>(null);
  const [ambulanceTrackingError, setAmbulanceTrackingError] = useState<
    string | null
  >(null);
  const [ambulanceRetryNonce, setAmbulanceRetryNonce] = useState(0);
  const [ambulanceTelemetry, setAmbulanceTelemetry] =
    useState<AmbulanceTelemetry | null>(null);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [webhookDispatched, setWebhookDispatched] = useState(false);

  const hydratedUidRef = useRef<string | null>(null);
  const demoAmbulanceTimerRef = useRef<number | null>(null);
  const module4LiveConnectedRef = useRef<boolean>(false);
  const module4AutoRetryCountRef = useRef<number>(0);
  const announcedDispatchRef = useRef<boolean>(false);
  const dispatchingRef = useRef<boolean>(false);

  const clearDemoTimer = useCallback(() => {
    if (demoAmbulanceTimerRef.current !== null) {
      window.clearInterval(demoAmbulanceTimerRef.current);
      demoAmbulanceTimerRef.current = null;
    }
  }, []);

  // Cleanup intervals on provider unmount
  useEffect(() => {
    return () => {
      clearDemoTimer();
    };
  }, [clearDemoTimer]);

  // 1. Hydrate active emergency on session ready (localStorage first for zero-flash, then Firestore recovery)
  useEffect(() => {
    if (!authReady) return;

    if (!session) {
      hydratedUidRef.current = null;
      clearDemoTimer();
      announcedDispatchRef.current = false;
      dispatchingRef.current = false;
      module4LiveConnectedRef.current = false;
      module4AutoRetryCountRef.current = 0;
      let active = true;
      queueMicrotask(() => {
        if (!active) return;
        setActiveEmergency(null);
        setLiveAmbulance(null);
        setPatientProgress(null);
        setAmbulanceTrackingError(null);
        setAmbulanceTelemetry(null);
        setTriageError(null);
        setWebhookDispatched(false);
        setEmergencyHydrated(true);
      });
      return () => {
        active = false;
      };
    }

    const uid = session.uid;
    let active = true;

    const localSnapshot = loadPersistedActiveEmergency(uid);

    queueMicrotask(() => {
      if (!active) return;
      hydratedUidRef.current = uid;
      if (localSnapshot) {
        setActiveEmergency(localSnapshot.emergency);
        setLiveAmbulance(localSnapshot.liveAmbulance);
        setPatientProgress(localSnapshot.patientProgress);
        setTriageError(localSnapshot.triageError);
        setWebhookDispatched(localSnapshot.webhookDispatched);
        if (localSnapshot.emergency.status === 'DISPATCHED') {
          announcedDispatchRef.current = true;
        }
      } else {
        setActiveEmergency(null);
        setLiveAmbulance(null);
        setPatientProgress(null);
        setAmbulanceTrackingError(null);
        setAmbulanceTelemetry(null);
        setTriageError(null);
        setWebhookDispatched(false);
      }

      const canQueryCloud =
        session.mode === 'firebase' &&
        session.emailVerified &&
        isFirebaseConfigured;

      if (!canQueryCloud) {
        setEmergencyHydrated(true);
        return;
      }

      // If local snapshot already exists, mark hydrated immediately (zero wait) and
      // reconcile cloud state in the background; otherwise wait briefly for cloud lookup
      // so Driver Monitoring never flashes before restoring an active cloud emergency.
      if (localSnapshot) {
        setEmergencyHydrated(true);
      }

      fetchActiveUserEmergency(uid)
        .then((cloudActive) => {
          if (!active) return;
          if (cloudActive) {
            setActiveEmergency((prev) => {
              // Prefer cloud record when nothing local exists or when cloud is newer/matching
              if (!prev) return cloudActive;
              if (prev.id === cloudActive.id) {
                return {
                  ...prev,
                  status: cloudActive.status,
                  hospitalEta: cloudActive.hospitalEta ?? prev.hospitalEta,
                  assignedAmbulanceId:
                    cloudActive.assignedAmbulanceId ??
                    prev.assignedAmbulanceId ??
                    null,
                };
              }
              if (
                Date.parse(cloudActive.timestamp) > Date.parse(prev.timestamp)
              ) {
                return cloudActive;
              }
              return prev;
            });
            if (cloudActive.status === 'DISPATCHED') {
              announcedDispatchRef.current = true;
            }
          }
        })
        .catch(() => {
          // Graceful degradation: rely on local snapshot if offline
        })
        .finally(() => {
          if (active) {
            setEmergencyHydrated(true);
          }
        });
    });

    return () => {
      active = false;
    };
  }, [authReady, session, clearDemoTimer]);

  // 2. Persist active emergency state to per-UID localStorage whenever it changes (after hydration)
  useEffect(() => {
    if (!emergencyHydrated || !session) return;
    if (hydratedUidRef.current !== session.uid) return;

    if (!activeEmergency) {
      savePersistedActiveEmergency(session.uid, null);
      return;
    }

    savePersistedActiveEmergency(session.uid, {
      emergency: activeEmergency,
      liveAmbulance,
      patientProgress,
      triageError,
      webhookDispatched,
      savedAtMs: Date.now(),
    });
  }, [
    emergencyHydrated,
    session,
    activeEmergency,
    liveAmbulance,
    patientProgress,
    triageError,
    webhookDispatched,
  ]);

  // 3. Subscribe to Module 1 Firestore emergencies/{id} across route changes & refreshes
  const activeEmergencyId = activeEmergency?.id ?? null;
  const activeEmergencyStatus = activeEmergency?.status ?? null;
  const assignedAmbulanceId = activeEmergency?.assignedAmbulanceId ?? null;
  const patientProgressStatus = patientProgress?.status ?? null;

  useEffect(() => {
    if (
      !session ||
      session.mode !== 'firebase' ||
      !session.emailVerified ||
      !isFirebaseConfigured ||
      !activeEmergencyId ||
      activeEmergencyId.startsWith('demo_') ||
      activeEmergencyStatus === 'RESOLVED'
    ) {
      return;
    }

    let active = true;
    const unsubscribe = subscribeToEmergency(activeEmergencyId, (update) => {
      if (!active) return;
      setActiveEmergency((prev) =>
        prev && prev.id === activeEmergencyId
          ? {
              ...prev,
              status: update.status,
              hospitalEta: update.hospitalEta,
              assignedAmbulanceId:
                update.assignedAmbulanceId ?? prev.assignedAmbulanceId ?? null,
            }
          : prev
      );

      if (update.fallbackAmbulance && !module4LiveConnectedRef.current) {
        setLiveAmbulance(update.fallbackAmbulance);
        if (
          update.fallbackAmbulance.lat !== null &&
          update.fallbackAmbulance.lng !== null
        ) {
          setAmbulanceTrackingError(null);
        }
      }

      if (update.status === 'DISPATCHED' && !announcedDispatchRef.current) {
        announcedDispatchRef.current = true;
        speakAlert(
          `Ambulance dispatched. Estimated arrival ${update.hospitalEta || 'soon'}.`
        );
      }

      if (update.status === 'RESOLVED') {
        setAmbulanceTrackingError(null);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [session, activeEmergencyId, activeEmergencyStatus]);

  // 4. Subscribe to Module 4 Firestore (ambulances/{id} & patients/{emergencyId}) when DISPATCHED
  useEffect(() => {
    const canTrack = shouldTrackLiveAmbulance({
      signedIn: Boolean(session),
      emergencyStatus: activeEmergencyStatus,
      assignedAmbulanceId,
      patientStatus: patientProgressStatus,
    });

    const isSimulatedAmbulance = Boolean(
      assignedAmbulanceId && assignedAmbulanceId.startsWith('sim_')
    );

    if (
      !canTrack ||
      !activeEmergencyId ||
      !assignedAmbulanceId ||
      isSimulatedAmbulance ||
      session?.mode !== 'firebase' ||
      !isFirebaseConfigured
    ) {
      return;
    }

    let active = true;
    let retryTimer: number | null = null;
    queueMicrotask(() => {
      if (active) {
        setAmbulanceTrackingError(null);
      }
    });

    const unsubAmbulance = subscribeToAmbulanceLocation(
      assignedAmbulanceId,
      (ambulanceData) => {
        if (!active) return;
        module4LiveConnectedRef.current = Boolean(ambulanceData);
        module4AutoRetryCountRef.current = 0;
        setLiveAmbulance(ambulanceData);
        setAmbulanceTrackingError(null);
      },
      (err) => {
        if (!active) return;
        module4LiveConnectedRef.current = false;
        if (err instanceof CrossDatabasePermissionError) {
          if (module4AutoRetryCountRef.current < 3) {
            module4AutoRetryCountRef.current += 1;
            retryTimer = window.setTimeout(() => {
              if (active) {
                setAmbulanceRetryNonce((n) => n + 1);
              }
            }, 2500);
            return;
          }
          setAmbulanceTrackingError(
            `Unit ${assignedAmbulanceId} is dispatched, but live GPS sharing is waiting for dispatch ownership linking.`
          );
          return;
        }
        setAmbulanceTrackingError(
          'Live ambulance GPS feed temporarily unavailable; showing dispatch details.'
        );
      }
    );

    const unsubPatient = subscribeToPatientProgress(
      activeEmergencyId,
      (progressData) => {
        if (!active) return;
        setPatientProgress(progressData);
      },
      () => {
        // Patient progress doc may not exist or await ownership link; fail gracefully
      }
    );

    return () => {
      active = false;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      unsubAmbulance();
      unsubPatient();
    };
  }, [
    session,
    activeEmergencyId,
    activeEmergencyStatus,
    assignedAmbulanceId,
    patientProgressStatus,
    ambulanceRetryNonce,
  ]);

  // 5. Resume simulated demo ambulance movement cleanly if page refreshed mid-route
  const startDemoApproachLoop = useCallback(
    (
      emergencyId: string,
      simAmbulanceId: string,
      startCoords: GpsCoordinates,
      patientCoords: GpsCoordinates,
      etaLabel: string
    ) => {
      clearDemoTimer();
      let step = 0;
      const totalSteps = 5;
      demoAmbulanceTimerRef.current = window.setInterval(() => {
        step += 1;
        const t = Math.min(1, step / totalSteps);
        const nextLat =
          startCoords.lat + (patientCoords.lat - startCoords.lat) * t;
        const nextLng =
          startCoords.lng + (patientCoords.lng - startCoords.lng) * t;
        const nextStatus: AmbulanceProgressStatus =
          t >= 1 ? 'ARRIVED' : 'EN_ROUTE';

        setLiveAmbulance({
          id: simAmbulanceId,
          lat: nextLat,
          lng: nextLng,
          unitNumber: 'AMB-104',
          driverName: 'Kamal Silva',
          status: nextStatus,
          lastUpdatedMs: Date.now(),
        });
        setPatientProgress({
          emergencyId,
          status: nextStatus,
          unitNumber: 'AMB-104',
          driverName: 'Kamal Silva',
          hospitalEta: t >= 1 ? 'Arrived' : etaLabel,
          updatedAtMs: Date.now(),
        });

        if (t >= 1) {
          clearDemoTimer();
        }
      }, 1500);
    },
    [clearDemoTimer]
  );

  useEffect(() => {
    if (
      !emergencyHydrated ||
      !activeEmergency ||
      activeEmergency.status !== 'DISPATCHED' ||
      !activeEmergency.assignedAmbulanceId?.startsWith('sim_') ||
      demoAmbulanceTimerRef.current !== null
    ) {
      return;
    }
    const status =
      patientProgress?.status ??
      normalizeProgressStatus(liveAmbulance?.status) ??
      'DISPATCHED';
    if (status === 'ARRIVED' || status === 'COMPLETED') return;
    if (
      !liveAmbulance ||
      liveAmbulance.lat === null ||
      liveAmbulance.lng === null
    ) {
      return;
    }
    startDemoApproachLoop(
      activeEmergency.id,
      activeEmergency.assignedAmbulanceId,
      { lat: liveAmbulance.lat, lng: liveAmbulance.lng },
      activeEmergency.gps,
      activeEmergency.hospitalEta || '4 min'
    );
  }, [
    emergencyHydrated,
    activeEmergency,
    liveAmbulance,
    patientProgress?.status,
    startDemoApproachLoop,
  ]);

  // Derived telemetry, progress, visibility & cancel lock
  const effectiveProgressStatus: AmbulanceProgressStatus | null =
    activeEmergency?.status === 'RESOLVED'
      ? 'COMPLETED'
      : activeEmergency?.status === 'DISPATCHED'
        ? patientProgress?.status ??
          normalizeProgressStatus(liveAmbulance?.status) ??
          'DISPATCHED'
        : null;

  const liveAmbulanceDistanceKm: number | null =
    ambulanceTelemetry?.distanceKm !== null &&
    ambulanceTelemetry?.distanceKm !== undefined
      ? ambulanceTelemetry.distanceKm
      : liveAmbulance &&
          liveAmbulance.lat !== null &&
          liveAmbulance.lng !== null &&
          activeEmergency
        ? Number(
            haversineDistanceKm(
              { lat: liveAmbulance.lat, lng: liveAmbulance.lng },
              activeEmergency.gps
            ).toFixed(2)
          )
        : null;

  const emergencyMapVisibility = getEmergencyMapVisibility({
    emergencyStatus: activeEmergency?.status,
    assignedAmbulanceId: activeEmergency?.assignedAmbulanceId,
    progressStatus: effectiveProgressStatus,
  });

  const cancelLock = getCancellationLockState({
    emergencyStatus: activeEmergency?.status,
    assignedAmbulanceId: activeEmergency?.assignedAmbulanceId,
    distanceKm: liveAmbulanceDistanceKm,
    progressStatus: effectiveProgressStatus,
  });

  const isMonitoringLocked = shouldLockDriverMonitoring(activeEmergency);

  const recordActivityMilestone = useCallback(
    (
      uid: string,
      incoming: Omit<ActivityLogEntry, 'id' | 'timestamp'> & {
        id?: string;
        timestamp?: string;
      }
    ) => {
      appendActivityLog(uid, incoming);

      const canSyncCloud =
        session &&
        session.uid === uid &&
        session.mode === 'firebase' &&
        session.emailVerified &&
        isFirebaseConfigured;

      if (!canSyncCloud) return;

      saveUserActivity(uid, incoming)
        .then(() => {
          markLocalActivitySynced(uid, incoming.emergencyId, incoming.type);
        })
        .catch(() => {
          // Structured Firestore error already logged by handleFirestoreError; local cache stays intact
        });
    },
    [session]
  );

  // 6. Automatically record key emergency & ambulance milestones to local cache & Firestore
  useEffect(() => {
    if (!session || !activeEmergency) return;
    const uid = session.uid;
    const unitNumber =
      liveAmbulance?.unitNumber ||
      patientProgress?.unitNumber ||
      activeEmergency.assignedAmbulanceId ||
      null;
    const driverName =
      liveAmbulance?.driverName || patientProgress?.driverName || null;

    if (
      activeEmergency.status === 'DISPATCHED' &&
      activeEmergency.assignedAmbulanceId
    ) {
      recordActivityMilestone(uid, {
        emergencyId: activeEmergency.id,
        type: 'AMBULANCE_ALLOCATED',
        title: `Ambulance Allocated · ${unitNumber ?? activeEmergency.assignedAmbulanceId}`,
        description: driverName
          ? `Driver ${driverName} dispatched toward your SOS location.`
          : 'ER Dispatch allocated an ambulance to your SOS location.',
        ambulanceId: activeEmergency.assignedAmbulanceId,
        unitNumber,
        driverName,
        distanceKm: liveAmbulanceDistanceKm,
        etaLabel: ambulanceTelemetry?.etaLabel ?? activeEmergency.hospitalEta,
        gps: activeEmergency.gps,
      });
    }

    if (cancelLock.locked && activeEmergency.assignedAmbulanceId) {
      recordActivityMilestone(uid, {
        emergencyId: activeEmergency.id,
        type: 'AMBULANCE_ARRIVED',
        title:
          effectiveProgressStatus === 'ARRIVED'
            ? `Ambulance Arrived · ${unitNumber ?? activeEmergency.assignedAmbulanceId}`
            : `Ambulance Very Near · ${unitNumber ?? activeEmergency.assignedAmbulanceId}`,
        description:
          'Ambulance reached within 500 m of SOS location; cancellation locked until End Trip.',
        ambulanceId: activeEmergency.assignedAmbulanceId,
        unitNumber,
        driverName,
        distanceKm: liveAmbulanceDistanceKm,
        etaLabel: ambulanceTelemetry?.etaLabel ?? 'Arrived',
        gps: activeEmergency.gps,
      });
    }

    if (
      effectiveProgressStatus === 'COMPLETED' ||
      activeEmergency.status === 'RESOLVED'
    ) {
      recordActivityMilestone(uid, {
        emergencyId: activeEmergency.id,
        type: 'AMBULANCE_COMPLETED',
        title: unitNumber
          ? `Trip Completed · ${unitNumber}`
          : 'Emergency Trip Completed',
        description: driverName
          ? `Ambulance driver ${driverName} ended the trip.`
          : 'The emergency dispatch trip has been completed.',
        ambulanceId: activeEmergency.assignedAmbulanceId ?? null,
        unitNumber,
        driverName,
        distanceKm: 0,
        etaLabel: 'Completed',
        gps: activeEmergency.gps,
      });
    }
  }, [
    session,
    activeEmergency,
    liveAmbulance?.unitNumber,
    liveAmbulance?.driverName,
    patientProgress?.unitNumber,
    patientProgress?.driverName,
    effectiveProgressStatus,
    cancelLock.locked,
    liveAmbulanceDistanceKm,
    ambulanceTelemetry?.etaLabel,
    recordActivityMilestone,
  ]);

  const dispatchEmergency = useCallback(
    async ({
      triggerReason,
      snapshotBase64,
      driverGps,
      nearestHospital,
      blinksPerMin,
    }: DispatchEmergencyInput) => {
      if (dispatchingRef.current || !session) return;
      dispatchingRef.current = true;

      const medicalSnapshot = {
        name: profile.name || session.name,
        bloodType: profile.bloodType,
        allergies: profile.allergies || 'None reported',
        conditions: profile.conditions || 'None reported',
        emergencyContact: profile.emergencyContact || 'Not configured',
      };

      const activeCoords: GpsCoordinates = driverGps ?? { lat: 0, lng: 0 };
      const initialBrief = [
        'Driver Medical Incapacity Alert',
        `• Trigger: ${triggerReason}`,
        `• Blood Type: ${medicalSnapshot.bloodType} | Allergies: ${medicalSnapshot.allergies}`,
        `• Conditions: ${medicalSnapshot.conditions}`,
        nearestHospital
          ? `• Road Distance: ${nearestHospital.distanceKm} km (~${nearestHospital.etaMinutes} min drive)`
          : `• GPS Coordinates: ${activeCoords.lat.toFixed(4)}, ${activeCoords.lng.toFixed(4)}`,
      ].join('\n');

      const immediateId = `demo_${Date.now()}`;
      const immediateRecord: EmergencyRecord = {
        id: immediateId,
        driverId: session.uid,
        driverName: medicalSnapshot.name,
        snapshotBase64,
        gps: activeCoords,
        medicalProfile: medicalSnapshot,
        triageBrief: initialBrief,
        timestamp: new Date().toISOString(),
        status: 'CRITICAL',
        hospitalEta: null,
        assignedAmbulanceId: null,
      };

      // Zero-second transition into persistent Emergency state
      announcedDispatchRef.current = false;
      setTriageError(null);
      setWebhookDispatched(false);
      setLiveAmbulance(null);
      setPatientProgress(null);
      setAmbulanceTrackingError(null);
      setAmbulanceTelemetry(null);
      setActiveEmergency(immediateRecord);

      speakAlert(
        buildFirstAidSpeechScript({
          driverName: immediateRecord.driverName,
          bloodType: immediateRecord.medicalProfile.bloodType,
          allergies: immediateRecord.medicalProfile.allergies,
          conditions: immediateRecord.medicalProfile.conditions,
          emergencyContact: immediateRecord.medicalProfile.emergencyContact,
          hospitalEta: null,
        })
      );

      // Call /api/triage powered by @google/genai (8s timeout)
      let finalBrief = initialBrief;
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch('/api/triage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            driverName: medicalSnapshot.name,
            triggerReason,
            gps: activeCoords,
            medicalProfile: medicalSnapshot,
            metrics: {
              alertness: 15,
              eyesClosed: true,
              headDropped: true,
              blinksPerMin,
            },
            snapshotBase64,
          }),
        });
        const data = (await response.json()) as {
          triageBrief?: string;
          error?: string;
        };
        if (response.ok && data.triageBrief) {
          finalBrief = data.triageBrief;
          setActiveEmergency((prev) =>
            prev ? { ...prev, triageBrief: finalBrief } : prev
          );
        } else if (data.error) {
          setTriageError(data.error);
        }
      } catch {
        setTriageError(
          'AI triage timed out; verified Medical ID dispatched directly.'
        );
      } finally {
        window.clearTimeout(timeoutId);
      }

      // Write emergency record to Firestore when signed in with verified Firebase auth
      let persistedRecord: EmergencyRecord = {
        ...immediateRecord,
        triageBrief: finalBrief,
      };
      const canWriteFirestore =
        session.mode === 'firebase' &&
        session.emailVerified &&
        isFirebaseConfigured;

      if (canWriteFirestore) {
        try {
          persistedRecord = await createEmergencyRecord({
            driverId: session.uid,
            driverName: medicalSnapshot.name,
            snapshotBase64,
            gps: activeCoords,
            medicalProfile: medicalSnapshot,
            triageBrief: finalBrief,
          });
          setActiveEmergency((prev) =>
            prev ? persistedRecord : null
          );
        } catch (err) {
          console.error('Firestore dispatch error, keeping local record:', err);
        }
      }

      recordActivityMilestone(session.uid, {
        emergencyId: persistedRecord.id,
        type: 'EMERGENCY_TRIGGERED',
        title: 'Emergency SOS Sent',
        description: `${triggerReason}. Waiting for ER ambulance allocation.`,
        timestamp: persistedRecord.timestamp,
        gps: persistedRecord.gps,
      });

      if (profile.webhookUrl && /^https:\/\/.+/.test(profile.webhookUrl)) {
        fetch(profile.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          mode: 'no-cors',
          body: JSON.stringify({
            event: 'PULSESHIELD_EMERGENCY',
            emergencyId: persistedRecord.id,
            driverName: persistedRecord.driverName,
            gps: persistedRecord.gps,
            medicalProfile: persistedRecord.medicalProfile,
            triageBrief: persistedRecord.triageBrief,
            timestamp: persistedRecord.timestamp,
          }),
        })
          .then(() => setWebhookDispatched(true))
          .catch(() => {});
      }
    },
    [profile, recordActivityMilestone, session]
  );

  const simulateErDispatch = useCallback(
    (nearestHospital: NearestHospital | null) => {
      if (!activeEmergency) return;
      clearDemoTimer();

      const simAmbulanceId = 'sim_amb_104';
      const etaLabel = nearestHospital
        ? `${nearestHospital.etaMinutes} min`
        : '4 min';
      const patientCoords = activeEmergency.gps;
      const startCoords: GpsCoordinates = nearestHospital
        ? { lat: nearestHospital.lat, lng: nearestHospital.lng }
        : {
            lat: patientCoords.lat + 0.012,
            lng: patientCoords.lng - 0.011,
          };

      setActiveEmergency((prev) =>
        prev
          ? {
              ...prev,
              status: 'DISPATCHED',
              hospitalEta: etaLabel,
              assignedAmbulanceId: simAmbulanceId,
            }
          : prev
      );
      setLiveAmbulance({
        id: simAmbulanceId,
        lat: startCoords.lat,
        lng: startCoords.lng,
        unitNumber: 'AMB-104',
        driverName: 'Kamal Silva',
        status: 'DISPATCHED',
        lastUpdatedMs: Date.now(),
      });
      setPatientProgress({
        emergencyId: activeEmergency.id,
        status: 'DISPATCHED',
        unitNumber: 'AMB-104',
        driverName: 'Kamal Silva',
        hospitalEta: etaLabel,
        updatedAtMs: Date.now(),
      });

      startDemoApproachLoop(
        activeEmergency.id,
        simAmbulanceId,
        startCoords,
        patientCoords,
        etaLabel
      );

      speakAlert(
        nearestHospital
          ? `Ambulance AMB-104 dispatched from ${nearestHospital.name}. Estimated arrival ${nearestHospital.etaMinutes} minutes.`
          : 'Ambulance AMB-104 dispatched to your GPS location.'
      );
    },
    [activeEmergency, clearDemoTimer, startDemoApproachLoop]
  );

  const simulateEndTrip = useCallback(() => {
    if (!activeEmergency) return;
    clearDemoTimer();
    setLiveAmbulance((prev) =>
      prev ? { ...prev, status: 'COMPLETED', lastUpdatedMs: Date.now() } : prev
    );
    setPatientProgress((prev) =>
      prev
        ? {
            ...prev,
            status: 'COMPLETED',
            hospitalEta: 'Completed',
            updatedAtMs: Date.now(),
          }
        : {
            emergencyId: activeEmergency.id,
            status: 'COMPLETED',
            unitNumber: activeEmergency.assignedAmbulanceId ?? 'AMB-104',
            driverName: 'Kamal Silva',
            hospitalEta: 'Completed',
            updatedAtMs: Date.now(),
          }
    );
    setActiveEmergency((prev) =>
      prev ? { ...prev, status: 'RESOLVED' } : prev
    );
    speakAlert('Ambulance trip completed. You can now reset PulseShield.');
  }, [activeEmergency, clearDemoTimer]);

  const resolveOrCancelEmergency = useCallback(async (): Promise<boolean> => {
    if (cancelLock.locked) {
      return false;
    }

    stopSpeech();
    clearDemoTimer();

    if (session && activeEmergency && !cancelLock.isTripCompleted) {
      const unitNumber =
        liveAmbulance?.unitNumber ||
        patientProgress?.unitNumber ||
        activeEmergency.assignedAmbulanceId ||
        null;
      const driverName =
        liveAmbulance?.driverName || patientProgress?.driverName || null;

      recordActivityMilestone(session.uid, {
        emergencyId: activeEmergency.id,
        type: 'AMBULANCE_CANCELLED',
        title: unitNumber
          ? `Ambulance Cancelled · ${unitNumber}`
          : 'Emergency Cancelled',
        description: unitNumber
          ? `Driver cancelled dispatched unit ${unitNumber}${driverName ? ` (${driverName})` : ''} before arrival.`
          : 'Driver cancelled the SOS alert before ambulance allocation.',
        ambulanceId: activeEmergency.assignedAmbulanceId ?? null,
        unitNumber,
        driverName,
        distanceKm: liveAmbulanceDistanceKm,
        gps: activeEmergency.gps,
      });
    }

    if (
      activeEmergency &&
      activeEmergency.status !== 'RESOLVED' &&
      session?.mode === 'firebase' &&
      session.emailVerified &&
      isFirebaseConfigured &&
      !activeEmergency.id.startsWith('demo_')
    ) {
      try {
        await resolveEmergencyRecord(activeEmergency.id);
      } catch (err) {
        console.error('Failed to resolve Firestore emergency:', err);
      }
    }

    if (session) {
      savePersistedActiveEmergency(session.uid, null);
    }

    dispatchingRef.current = false;
    announcedDispatchRef.current = false;
    module4LiveConnectedRef.current = false;
    module4AutoRetryCountRef.current = 0;
    setActiveEmergency(null);
    setLiveAmbulance(null);
    setPatientProgress(null);
    setAmbulanceTrackingError(null);
    setAmbulanceTelemetry(null);
    setTriageError(null);
    setWebhookDispatched(false);
    return true;
  }, [
    activeEmergency,
    cancelLock.isTripCompleted,
    cancelLock.locked,
    clearDemoTimer,
    liveAmbulance?.driverName,
    liveAmbulance?.unitNumber,
    liveAmbulanceDistanceKm,
    patientProgress?.driverName,
    patientProgress?.unitNumber,
    recordActivityMilestone,
    session,
  ]);

  const retryAmbulanceTracking = useCallback(() => {
    module4AutoRetryCountRef.current = 0;
    setAmbulanceTrackingError(null);
    setAmbulanceRetryNonce((n) => n + 1);
  }, []);

  const playVoiceFirstAid = useCallback(() => {
    if (!activeEmergency) return;
    speakAlert(
      buildFirstAidSpeechScript({
        driverName: activeEmergency.driverName,
        bloodType: activeEmergency.medicalProfile.bloodType,
        allergies: activeEmergency.medicalProfile.allergies,
        conditions: activeEmergency.medicalProfile.conditions,
        emergencyContact: activeEmergency.medicalProfile.emergencyContact,
        hospitalEta: activeEmergency.hospitalEta,
      })
    );
  }, [activeEmergency]);

  const value = useMemo<ActiveEmergencyContextValue>(
    () => ({
      activeEmergency,
      emergencyHydrated,
      isMonitoringLocked,
      liveAmbulance,
      patientProgress,
      ambulanceTrackingError,
      ambulanceTelemetry,
      triageError,
      webhookDispatched,
      effectiveProgressStatus,
      liveAmbulanceDistanceKm,
      emergencyMapVisibility,
      cancelLock,
      setAmbulanceTelemetry,
      retryAmbulanceTracking,
      dispatchEmergency,
      simulateErDispatch,
      simulateEndTrip,
      resolveOrCancelEmergency,
      playVoiceFirstAid,
    }),
    [
      activeEmergency,
      emergencyHydrated,
      isMonitoringLocked,
      liveAmbulance,
      patientProgress,
      ambulanceTrackingError,
      ambulanceTelemetry,
      triageError,
      webhookDispatched,
      effectiveProgressStatus,
      liveAmbulanceDistanceKm,
      emergencyMapVisibility,
      cancelLock,
      retryAmbulanceTracking,
      dispatchEmergency,
      simulateErDispatch,
      simulateEndTrip,
      resolveOrCancelEmergency,
      playVoiceFirstAid,
    ]
  );

  return (
    <ActiveEmergencyContext.Provider value={value}>
      {children}
    </ActiveEmergencyContext.Provider>
  );
}

export function useActiveEmergency(): ActiveEmergencyContextValue {
  const ctx = useContext(ActiveEmergencyContext);
  if (!ctx) {
    throw new Error(
      'useActiveEmergency must be used inside ActiveEmergencyProvider'
    );
  }
  return ctx;
}
