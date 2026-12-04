'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  Activity,
  AlertTriangle,
  Camera,
  CameraOff,
  Compass,
  Droplets,
  Eye,
  HeartPulse,
  Hospital,
  Loader2,
  Lock,
  Shield,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { AlertnessRing } from './AlertnessRing';
import { VerificationModal } from './VerificationModal';
import { BystanderMode } from './BystanderMode';
import {
  HospitalLookupController,
  NearestHospitalMapPanel,
} from './NearestHospitalMap';
import { AmbulanceTrackingMap } from './AmbulanceTrackingMap';
import {
  INITIAL_TRACKER_STATE,
  LEFT_EYE_INDICES,
  RIGHT_EYE_INDICES,
  VISION_THRESHOLDS,
  buildFirstAidSpeechScript,
  computeEyeAspectRatio,
  evaluateVisionFrame,
  extractHeadPitchDegrees,
  type EscalationTrackerState,
  type NormalizedLandmark,
} from '@/lib/escalation';
import {
  shouldTrackLiveAmbulance,
  type AmbulanceTelemetry,
} from '@/lib/ambulance';
import {
  playDrowsyTone,
  playVerificationChime,
  speakAlert,
  stopSpeech,
} from '@/lib/audio';
import {
  CrossDatabasePermissionError,
  createEmergencyRecord,
  isFirebaseConfigured,
  resolveEmergencyRecord,
  subscribeToAmbulanceLocation,
  subscribeToEmergency,
  subscribeToPatientProgress,
} from '@/lib/firebase';
import type {
  EmergencyRecord,
  EscalationStage,
  GpsCoordinates,
  LiveAmbulanceData,
  NearestHospital,
  PatientDispatchProgress,
} from '@/lib/types';

const COUNTDOWN_SECONDS = 10;
const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const FACE_LANDMARKER_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

interface MediaPipeFaceLandmarker {
  detectForVideo: (
    video: HTMLVideoElement,
    timestampMs: number
  ) => {
    faceLandmarks?: Array<NormalizedLandmark[]>;
    faceBlendshapes?: Array<{
      categories: Array<{ categoryName: string; score: number }>;
    }>;
    facialTransformationMatrixes?: Array<{ data: Float32Array | number[] }>;
  };
  close: () => void;
}

export function DriverHud({
  mapsApiKey,
  mapId = 'DEMO_MAP_ID',
}: {
  mapsApiKey: string;
  mapId?: string;
}) {
  const { session, authReady, profile, enterGuestMode } = useAuth();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<MediaPipeFaceLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const trackerRef = useRef<EscalationTrackerState>(INITIAL_TRACKER_STATE);
  const lastFrameTsRef = useRef<number>(0);
  const lastDetectTsRef = useRef<number>(0);
  const lastVideoTimeRef = useRef<number>(-1);
  const lastUiSyncRef = useRef<number>(0);
  const detectErrorCountRef = useRef<number>(0);
  const usingCpuFallbackRef = useRef<boolean>(false);
  const blinkTimestampsRef = useRef<number[]>([]);
  const wasEyesClosedRef = useRef<boolean>(false);
  const emergencyUnsubRef = useRef<(() => void) | null>(null);
  const demoAmbulanceTimerRef = useRef<number | null>(null);
  const module4LiveConnectedRef = useRef<boolean>(false);
  const module4AutoRetryCountRef = useRef<number>(0);
  const announcedDispatchRef = useRef<boolean>(false);
  const dispatchingRef = useRef<boolean>(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [visionReady, setVisionReady] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [eyesClosedSec, setEyesClosedSec] = useState(0);
  const [eyeOpennessPct, setEyeOpennessPct] = useState(96);

  const [stage, setStage] = useState<EscalationStage>('MONITORING');
  const [eyesClosed, setEyesClosed] = useState(false);
  const [headDropped, setHeadDropped] = useState(false);
  const [alertness, setAlertness] = useState(96);
  const [blinksPerMin, setBlinksPerMin] = useState(14);
  const [drowsyToastVisible, setDrowsyToastVisible] = useState(false);

  const [countdownSeconds, setCountdownSeconds] = useState(COUNTDOWN_SECONDS);
  const [recoveryProgress, setRecoveryProgress] = useState(0);
  const [triggerReason, setTriggerReason] = useState(
    'Prolonged unresponsiveness detected'
  );

  // Live Driver GPS & Real Google Maps Platform Hospital Routing State
  const [driverGps, setDriverGps] = useState<GpsCoordinates | null>(null);
  const [gpsSource, setGpsSource] = useState<
    'gps' | 'pinned' | 'pending' | 'denied'
  >('pending');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [nearbyHospitals, setNearbyHospitals] = useState<NearestHospital[]>([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState<string | null>(
    null
  );
  const [hospitalLoading, setHospitalLoading] = useState(false);
  const [hospitalLookupError, setHospitalLookupError] = useState<string | null>(
    null
  );
  const [hospitalRefreshNonce, setHospitalRefreshNonce] = useState(0);

  const nearestHospital: NearestHospital | null =
    nearbyHospitals.find((h) => h.placeId === selectedHospitalId) ??
    nearbyHospitals[0] ??
    null;

  const [activeEmergency, setActiveEmergency] =
    useState<EmergencyRecord | null>(null);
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
  const [emergencyMapView, setEmergencyMapView] = useState<
    'ambulance' | 'hospitals'
  >('ambulance');
  const [triageError, setTriageError] = useState<string | null>(null);
  const [webhookDispatched, setWebhookDispatched] = useState(false);

  const requestLiveGps = useCallback(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGpsSource('denied');
      setGpsError(
        'Geolocation unavailable. Tap anywhere on the map to set driver position.'
      );
      return;
    }
    setGpsSource('pending');
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setDriverGps({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        setGpsSource('gps');
        setGpsError(null);
        setHospitalRefreshNonce((n) => n + 1);
      },
      (err) => {
        setGpsSource('denied');
        setGpsError(
          err.code === 1
            ? 'GPS permission denied. Allow location or tap the map to pin your position.'
            : 'Unable to acquire GPS fix. Tap the map to pin your position.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }, []);

  // Acquire live GPS on mount
  useEffect(() => {
    queueMicrotask(() => {
      requestLiveGps();
    });
  }, [requestLiveGps]);

  const handlePinDriverLocation = useCallback((coords: GpsCoordinates) => {
    setDriverGps(coords);
    setGpsSource('pinned');
    setGpsError(null);
    setHospitalRefreshNonce((n) => n + 1);
  }, []);

  const handleHospitalResults = useCallback((hospitals: NearestHospital[]) => {
    setNearbyHospitals(hospitals);
    setSelectedHospitalId(hospitals[0]?.placeId ?? null);
  }, []);

  const handleHospitalStatus = useCallback(
    (status: { loading: boolean; error: string | null }) => {
      setHospitalLoading(status.loading);
      setHospitalLookupError(status.error);
    },
    []
  );

  const handleExactRouteMetrics = useCallback(
    (metrics: {
      placeId: string;
      distanceKm: number;
      distanceMeters: number;
      etaMinutes: number;
    }) => {
      setNearbyHospitals((prev) =>
        prev.map((h) =>
          h.placeId === metrics.placeId
            ? {
                ...h,
                distanceKm: metrics.distanceKm,
                distanceMeters: metrics.distanceMeters,
                etaMinutes: metrics.etaMinutes,
                isRoadDistance: true,
              }
            : h
        )
      );
    },
    []
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (landmarkerRef.current) {
      try {
        landmarkerRef.current.close();
      } catch {
        // ignore cleanup error
      }
      landmarkerRef.current = null;
    }
    setCameraActive(false);
    setVisionReady(false);
    setFaceDetected(false);
    setEyesClosedSec(0);
    lastVideoTimeRef.current = -1;
    lastDetectTsRef.current = 0;
    detectErrorCountRef.current = 0;
    usingCpuFallbackRef.current = false;
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      stopSpeech();
      if (emergencyUnsubRef.current) {
        emergencyUnsubRef.current();
        emergencyUnsubRef.current = null;
      }
      if (demoAmbulanceTimerRef.current !== null) {
        window.clearInterval(demoAmbulanceTimerRef.current);
        demoAmbulanceTimerRef.current = null;
      }
    };
  }, [stopCamera]);

  // Clean up emergency & demo timers immediately if the user signs out
  useEffect(() => {
    if (session) return;
    if (emergencyUnsubRef.current) {
      emergencyUnsubRef.current();
      emergencyUnsubRef.current = null;
    }
    if (demoAmbulanceTimerRef.current !== null) {
      window.clearInterval(demoAmbulanceTimerRef.current);
      demoAmbulanceTimerRef.current = null;
    }
    announcedDispatchRef.current = false;
    queueMicrotask(() => {
      setLiveAmbulance(null);
      setPatientProgress(null);
      setAmbulanceTrackingError(null);
      setAmbulanceTelemetry(null);
    });
  }, [session]);

  // Attach real-time listeners to Module 4's named Firestore database
  // (ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07) when emergency is DISPATCHED
  // with an assignedAmbulanceId. Automatically unsubscribes on RESOLVED, COMPLETED, or sign-out.
  const activeEmergencyId = activeEmergency?.id ?? null;
  const activeEmergencyStatus = activeEmergency?.status ?? null;
  const assignedAmbulanceId = activeEmergency?.assignedAmbulanceId ?? null;
  const patientProgressStatus = patientProgress?.status ?? null;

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
          // Handle brief race condition where Module 2 writes emergencies/{id} slightly before
          // linking driverId on patients/{id} & activePatientId on ambulances/{id} in Module 4.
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
        // Patient progress document may not exist or may await Module 2 linking driverId; fail gracefully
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

  const captureSnapshotBase64 = useCallback((): string => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !cameraActive || video.videoWidth === 0) {
      return '';
    }
    const targetWidth = 480;
    const aspect = video.videoHeight / video.videoWidth || 0.5625;
    canvas.width = targetWidth;
    canvas.height = Math.round(targetWidth * aspect);
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(video, -canvas.width, 0, canvas.width, canvas.height);
    ctx.restore();
    try {
      return canvas.toDataURL('image/jpeg', 0.65);
    } catch {
      return '';
    }
  }, [cameraActive]);

  const triggerDrowsyWarning = useCallback((reason?: string) => {
    setStage((current) =>
      current === 'VERIFYING' || current === 'EMERGENCY'
        ? current
        : 'DROWSY_WARNING'
    );
    setAlertness(62);
    setDrowsyToastVisible(true);
    playDrowsyTone();
    speakAlert(reason || 'Drowsiness detected. Stay alert.');
  }, []);

  // Auto-hide Stage 1 toast after 5 seconds when back to normal
  useEffect(() => {
    if (!drowsyToastVisible) return;
    const timer = window.setTimeout(() => {
      setDrowsyToastVisible(false);
      setStage((current) =>
        current === 'DROWSY_WARNING' ? 'MONITORING' : current
      );
      setAlertness((prev) => (prev < 80 ? 94 : prev));
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [drowsyToastVisible]);

  const startVerificationCountdown = useCallback((reason: string) => {
    if (trackerRef.current.stage === 'EMERGENCY') return;
    trackerRef.current = {
      ...trackerRef.current,
      stage: 'VERIFYING',
      recoveryMs: 0,
    };
    dispatchingRef.current = false;
    setTriggerReason(reason);
    setDrowsyToastVisible(false);
    setEyesClosed(true);
    setHeadDropped(true);
    setAlertness(22);
    setRecoveryProgress(0);
    setCountdownSeconds(COUNTDOWN_SECONDS);
    setStage('VERIFYING');
    playVerificationChime(true);
    speakAlert('Are you okay? Tap cancel or sit up.');
  }, []);

  const cancelVerification = useCallback(() => {
    trackerRef.current = { ...INITIAL_TRACKER_STATE };
    dispatchingRef.current = false;
    stopSpeech();
    setStage('MONITORING');
    setEyesClosed(false);
    setHeadDropped(false);
    setAlertness(96);
    setRecoveryProgress(0);
    setCountdownSeconds(COUNTDOWN_SECONDS);
  }, []);

  const executeEmergencyDispatch = useCallback(async () => {
    if (dispatchingRef.current || !session) return;
    dispatchingRef.current = true;
    trackerRef.current = {
      ...trackerRef.current,
      stage: 'EMERGENCY',
    };

    const snapshotBase64 = captureSnapshotBase64();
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
    };

    // Zero-second transition into Bystander First-Aid Mode
    setTriageError(null);
    setWebhookDispatched(false);
    setActiveEmergency(immediateRecord);
    setStage('EMERGENCY');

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

    // Call /api/triage powered by @google/genai (with 8s timeout; no Google Maps Place data sent to AI)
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
        setActiveEmergency(persistedRecord);

        if (emergencyUnsubRef.current) {
          emergencyUnsubRef.current();
        }
        announcedDispatchRef.current = false;
        emergencyUnsubRef.current = subscribeToEmergency(
          persistedRecord.id,
          (update) => {
            setActiveEmergency((prev) =>
              prev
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
            if (update.status === 'DISPATCHED' && update.assignedAmbulanceId) {
              setEmergencyMapView('ambulance');
            }
            if (update.status === 'DISPATCHED' && !announcedDispatchRef.current) {
              announcedDispatchRef.current = true;
              speakAlert(
                `Ambulance dispatched. Estimated arrival ${update.hospitalEta || (nearestHospital ? `${nearestHospital.etaMinutes} minutes` : 'soon')}.`
              );
            }
            if (update.status === 'RESOLVED') {
              if (emergencyUnsubRef.current) {
                emergencyUnsubRef.current();
                emergencyUnsubRef.current = null;
              }
              setLiveAmbulance(null);
              setPatientProgress(null);
              setAmbulanceTelemetry(null);
              setAmbulanceTrackingError(null);
            }
          }
        );
      } catch (err) {
        console.error('Firestore dispatch error, keeping local record:', err);
      }
    }

    // Optional user-configured Webhook URL POST (non-blocking)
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
  }, [
    blinksPerMin,
    captureSnapshotBase64,
    driverGps,
    nearestHospital,
    profile,
    session,
    triggerReason,
  ]);

  const executeDispatchRef = useRef(executeEmergencyDispatch);
  useEffect(() => {
    executeDispatchRef.current = executeEmergencyDispatch;
  }, [executeEmergencyDispatch]);

  // Stage 2: 10-second verification countdown interval (stable against callback changes)
  useEffect(() => {
    if (stage !== 'VERIFYING') return;

    if (countdownSeconds <= 0) {
      executeDispatchRef.current();
      return;
    }

    const timer = window.setTimeout(() => {
      const next = countdownSeconds - 1;
      setCountdownSeconds(next);
      if (next > 0) {
        playVerificationChime(next <= 3);
      }
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [stage, countdownSeconds]);

  // MediaPipe WASM prints benign TensorFlow Lite INFO lines to stderr (console.error).
  // Downgrade only those specific INFO messages to console.info so they do not surface as errors.
  useEffect(() => {
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      const first = typeof args[0] === 'string' ? args[0] : '';
      if (/^INFO:\s*Created TensorFlow Lite/i.test(first)) {
        console.info(...args);
        return;
      }
      origError.apply(console, args);
    };
    return () => {
      console.error = origError;
    };
  }, []);

  // MediaPipe FaceLandmarker camera startup & 30 FPS detection loop
  const startCamera = useCallback(async () => {
    if (cameraLoading || cameraActive) return;
    setCameraError(null);
    setCameraLoading(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      setCameraActive(true);

      // Wait a tick for <video> element to mount
      await new Promise((resolve) => window.setTimeout(resolve, 50));

      const video = videoRef.current;
      if (!video) {
        throw new Error('Video preview container unavailable.');
      }
      video.srcObject = stream;
      await video.play();

      // Load MediaPipe FaceLandmarker dynamically (prefer exact local WASM bundle with jsDelivr fallback)
      const { FilesetResolver, FaceLandmarker } = await import(
        '@mediapipe/tasks-vision'
      );
      let vision;
      try {
        vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      } catch {
        vision = await FilesetResolver.forVisionTasks(WASM_CDN);
      }

      const createDetector = async (delegate: 'GPU' | 'CPU') =>
        (await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: FACE_LANDMARKER_MODEL,
            delegate,
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          minFaceDetectionConfidence: 0.45,
          minFacePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
        })) as unknown as MediaPipeFaceLandmarker;

      let detector: MediaPipeFaceLandmarker;
      usingCpuFallbackRef.current = false;
      try {
        detector = await createDetector('GPU');
      } catch {
        usingCpuFallbackRef.current = true;
        detector = await createDetector('CPU');
      }

      landmarkerRef.current = detector;
      setVisionReady(true);
      lastFrameTsRef.current = performance.now();
      lastDetectTsRef.current = 0;
      lastVideoTimeRef.current = -1;
      detectErrorCountRef.current = 0;

      const drawEyeOverlay = (
        landmarks: NormalizedLandmark[] | undefined,
        isClosed: boolean,
        videoEl: HTMLVideoElement
      ) => {
        const overlay = overlayCanvasRef.current;
        if (!overlay) return;
        const rect = videoEl.getBoundingClientRect();
        const width = Math.round(rect.width);
        const height = Math.round(rect.height);
        if (width <= 0 || height <= 0) return;
        if (overlay.width !== width || overlay.height !== height) {
          overlay.width = width;
          overlay.height = height;
        }
        const ctx = overlay.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, width, height);
        if (!landmarks || landmarks.length < 390) return;

        // Account for object-cover video cropping so landmarks align accurately over the mirrored feed
        const videoRatio =
          videoEl.videoWidth > 0 && videoEl.videoHeight > 0
            ? videoEl.videoWidth / videoEl.videoHeight
            : 16 / 9;
        const boxRatio = width / height;
        let renderW = width;
        let renderH = height;
        let offsetX = 0;
        let offsetY = 0;
        if (videoRatio > boxRatio) {
          renderW = height * videoRatio;
          offsetX = (width - renderW) / 2;
        } else {
          renderH = width / videoRatio;
          offsetY = (height - renderH) / 2;
        }

        const drawContour = (indices: readonly number[]) => {
          ctx.beginPath();
          indices.forEach((idx, i) => {
            const pt = landmarks[idx];
            // Mirror X to match -scale-x-100 video
            const px = offsetX + (1 - pt.x) * renderW;
            const py = offsetY + pt.y * renderH;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.strokeStyle = isClosed
            ? 'rgba(239, 68, 68, 0.95)'
            : 'rgba(0, 113, 227, 0.85)';
          ctx.fillStyle = isClosed
            ? 'rgba(239, 68, 68, 0.25)'
            : 'rgba(0, 113, 227, 0.14)';
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();
        };

        drawContour(LEFT_EYE_INDICES.contour);
        drawContour(RIGHT_EYE_INDICES.contour);
      };

      const processFrame = (now: number) => {
        const activeVideo = videoRef.current;
        const activeDetector = landmarkerRef.current;
        if (
          !activeVideo ||
          !activeDetector ||
          activeVideo.readyState < 2 ||
          activeVideo.videoWidth === 0
        ) {
          rafRef.current = requestAnimationFrame(processFrame);
          return;
        }

        // Skip duplicate video frames so MediaPipe never stalls on identical frames
        if (activeVideo.currentTime === lastVideoTimeRef.current) {
          rafRef.current = requestAnimationFrame(processFrame);
          return;
        }
        lastVideoTimeRef.current = activeVideo.currentTime;

        const deltaMs = Math.min(250, Math.max(16, now - lastFrameTsRef.current));
        lastFrameTsRef.current = now;
        const detectTs = Math.max(lastDetectTsRef.current + 1, Math.round(now));
        lastDetectTsRef.current = detectTs;

        try {
          const result = activeDetector.detectForVideo(activeVideo, detectTs);
          detectErrorCountRef.current = 0;

          const landmarks = result.faceLandmarks?.[0];
          const hasFace = Boolean(landmarks && landmarks.length >= 390);

          if (!hasFace) {
            drawEyeOverlay(undefined, false, activeVideo);
            if (now - lastUiSyncRef.current >= 120) {
              lastUiSyncRef.current = now;
              setFaceDetected(false);
            }
            rafRef.current = requestAnimationFrame(processFrame);
            return;
          }

          const categories = result.faceBlendshapes?.[0]?.categories || [];
          const findScore = (name: string) =>
            categories.find((c) => c.categoryName === name)?.score ?? 0;

          const eyeBlinkLeft = findScore('eyeBlinkLeft');
          const eyeBlinkRight = findScore('eyeBlinkRight');
          const jawOpen = findScore('jawOpen');
          const aspectRatio = activeVideo.videoWidth / activeVideo.videoHeight;
          const earMetrics = computeEyeAspectRatio(landmarks, aspectRatio);
          const matrix = result.facialTransformationMatrixes?.[0]?.data;
          const headPitchDeg = matrix ? extractHeadPitchDegrees(matrix) : 0;

          const evaluation = evaluateVisionFrame(
            trackerRef.current,
            {
              eyeBlinkLeft,
              eyeBlinkRight,
              leftEar: earMetrics?.leftEar ?? null,
              rightEar: earMetrics?.rightEar ?? null,
              jawOpen,
              headPitchDeg,
              deltaMs,
            },
            Math.max(8, blinkTimestampsRef.current.length || 14)
          );
          trackerRef.current = evaluation.nextState;

          // Draw subtle mirrored eye-tracking rings over live feed
          drawEyeOverlay(landmarks, evaluation.eyesClosed, activeVideo);

          if (evaluation.eyesClosed && !wasEyesClosedRef.current) {
            blinkTimestampsRef.current.push(now);
            blinkTimestampsRef.current = blinkTimestampsRef.current.filter(
              (ts) => now - ts <= 60000
            );
          }
          wasEyesClosedRef.current = evaluation.eyesClosed;
          const liveBlinkRate = Math.max(
            8,
            blinkTimestampsRef.current.length || 14
          );

          if (evaluation.shouldTriggerDrowsyToast) {
            triggerDrowsyWarning('Drowsiness detected. Stay alert.');
          }
          if (evaluation.shouldStartCountdown) {
            startVerificationCountdown(
              evaluation.headDropped
                ? 'Head drop exceeding 3 seconds'
                : 'Eyes closed exceeding 3 seconds'
            );
          }
          if (evaluation.shouldAutoCancelCountdown) {
            cancelVerification();
          }

          // Throttle React UI metric updates to ~10Hz
          if (now - lastUiSyncRef.current >= 100) {
            lastUiSyncRef.current = now;
            setFaceDetected(true);
            setEyesClosed(evaluation.eyesClosed);
            setEyesClosedSec(
              Number((evaluation.nextState.eyesClosedMs / 1000).toFixed(1))
            );
            setEyeOpennessPct(evaluation.eyeOpennessPct);
            setHeadDropped(evaluation.headDropped);
            setAlertness(evaluation.alertnessScore);
            setBlinksPerMin(liveBlinkRate);
            if (evaluation.nextState.stage === 'VERIFYING') {
              setRecoveryProgress(
                evaluation.nextState.recoveryMs /
                  VISION_THRESHOLDS.AUTO_CANCEL_RECOVERY_MS
              );
            }
          }
        } catch (detectErr) {
          detectErrorCountRef.current += 1;
          // Auto-recover from GPU delegate runtime errors by switching to CPU delegate
          if (detectErrorCountRef.current === 3 && !usingCpuFallbackRef.current) {
            usingCpuFallbackRef.current = true;
            console.warn(
              'MediaPipe GPU frame detection failed; switching to CPU delegate.',
              detectErr
            );
            createDetector('CPU')
              .then((cpuDetector) => {
                try {
                  landmarkerRef.current?.close();
                } catch {
                  // ignore
                }
                landmarkerRef.current = cpuDetector;
                detectErrorCountRef.current = 0;
              })
              .catch(() => {});
          }
        }

        rafRef.current = requestAnimationFrame(processFrame);
      };

      rafRef.current = requestAnimationFrame(processFrame);
    } catch (err) {
      stopCamera();
      const message =
        err instanceof Error
          ? err.message
          : 'Camera permission denied or device unavailable.';
      setCameraError(message);
    } finally {
      setCameraLoading(false);
    }
  }, [
    cameraActive,
    cameraLoading,
    cancelVerification,
    startVerificationCountdown,
    stopCamera,
    triggerDrowsyWarning,
  ]);

  const handleResolveEmergency = useCallback(async () => {
    stopSpeech();
    if (emergencyUnsubRef.current) {
      emergencyUnsubRef.current();
      emergencyUnsubRef.current = null;
    }
    if (demoAmbulanceTimerRef.current !== null) {
      window.clearInterval(demoAmbulanceTimerRef.current);
      demoAmbulanceTimerRef.current = null;
    }
    if (
      activeEmergency &&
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
    trackerRef.current = { ...INITIAL_TRACKER_STATE };
    dispatchingRef.current = false;
    announcedDispatchRef.current = false;
    module4LiveConnectedRef.current = false;
    module4AutoRetryCountRef.current = 0;
    setActiveEmergency(null);
    setLiveAmbulance(null);
    setPatientProgress(null);
    setAmbulanceTrackingError(null);
    setAmbulanceTelemetry(null);
    setEmergencyMapView('ambulance');
    setTriageError(null);
    setWebhookDispatched(false);
    setStage('MONITORING');
    setEyesClosed(false);
    setHeadDropped(false);
    setAlertness(96);
    setCountdownSeconds(COUNTDOWN_SECONDS);
  }, [activeEmergency, session]);

  const handleSimulateErDispatch = useCallback(() => {
    if (!activeEmergency) return;
    if (demoAmbulanceTimerRef.current !== null) {
      window.clearInterval(demoAmbulanceTimerRef.current);
      demoAmbulanceTimerRef.current = null;
    }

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
    setEmergencyMapView('ambulance');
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

    // Simulate live ambulance GPS updates advancing toward the driver's SOS position
    let step = 0;
    const totalSteps = 12;
    demoAmbulanceTimerRef.current = window.setInterval(() => {
      step += 1;
      const t = Math.min(1, step / totalSteps);
      const nextLat = startCoords.lat + (patientCoords.lat - startCoords.lat) * t;
      const nextLng = startCoords.lng + (patientCoords.lng - startCoords.lng) * t;
      const nextStatus = t >= 1 ? 'ARRIVED' : 'EN_ROUTE';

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
        emergencyId: activeEmergency.id,
        status: nextStatus,
        unitNumber: 'AMB-104',
        driverName: 'Kamal Silva',
        hospitalEta: t >= 1 ? 'Arrived' : etaLabel,
        updatedAtMs: Date.now(),
      });

      if (t >= 1 && demoAmbulanceTimerRef.current !== null) {
        window.clearInterval(demoAmbulanceTimerRef.current);
        demoAmbulanceTimerRef.current = null;
      }
    }, 2000);

    speakAlert(
      nearestHospital
        ? `Ambulance AMB-104 dispatched from ${nearestHospital.name}. Estimated arrival ${nearestHospital.etaMinutes} minutes.`
        : 'Ambulance AMB-104 dispatched to your GPS location.'
    );
  }, [activeEmergency, nearestHospital]);

  const handlePlayVoiceFirstAid = useCallback(() => {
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

  if (!authReady) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="h-[460px] animate-pulse rounded-3xl border border-white/80 bg-white/60 backdrop-blur-2xl lg:col-span-2" />
          <div className="space-y-6">
            <div className="h-36 animate-pulse rounded-3xl border border-white/80 bg-white/60 backdrop-blur-2xl" />
            <div className="h-36 animate-pulse rounded-3xl border border-white/80 bg-white/60 backdrop-blur-2xl" />
            <div className="h-36 animate-pulse rounded-3xl border border-white/80 bg-white/60 backdrop-blur-2xl" />
          </div>
        </div>
      </div>
    );
  }

  // Protected Auth Gate with 1-click Guest Driver Mode
  if (!session) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="rounded-3xl border border-white/80 bg-white/75 p-8 text-center shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
            Driver Session Required
          </h1>
          <p className="mt-2 text-sm text-[#6E6E73]">
            Sign in for live Firebase ER sync or launch instantly in Guest Driver Mode.
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => enterGuestMode()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#0071E3] px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED]"
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              <span>Continue as Guest Driver</span>
            </button>
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center rounded-full border border-black/10 bg-white/70 px-6 py-3 text-sm font-medium text-[#1D1D1F] backdrop-blur-md transition-all hover:bg-white"
            >
              Sign In with Google or Email
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const hasAssignedAmbulance = Boolean(
    activeEmergency &&
      activeEmergency.status === 'DISPATCHED' &&
      activeEmergency.assignedAmbulanceId
  );

  const mapPanelNode = (
    <NearestHospitalMapPanel
      mapsApiKey={mapsApiKey}
      mapId={mapId}
      driverGps={driverGps}
      gpsSource={gpsSource}
      gpsError={gpsError}
      hospitals={nearbyHospitals}
      selectedHospital={nearestHospital}
      loading={hospitalLoading}
      lookupError={hospitalLookupError}
      emergencyMode={stage === 'EMERGENCY'}
      onSelectHospital={(hospital) => setSelectedHospitalId(hospital.placeId)}
      onLocateGps={requestLiveGps}
      onPinDriverLocation={handlePinDriverLocation}
      onShowLiveAmbulance={
        hasAssignedAmbulance ? () => setEmergencyMapView('ambulance') : undefined
      }
      onExactRouteMetrics={handleExactRouteMetrics}
    />
  );

  const emergencyMapNode =
    hasAssignedAmbulance &&
    activeEmergency &&
    activeEmergency.assignedAmbulanceId &&
    emergencyMapView === 'ambulance' ? (
      <AmbulanceTrackingMap
        mapsApiKey={mapsApiKey}
        mapId={mapId}
        patientGps={activeEmergency.gps}
        ambulance={liveAmbulance}
        patientProgress={patientProgress}
        assignedAmbulanceId={activeEmergency.assignedAmbulanceId}
        hospitalEta={activeEmergency.hospitalEta}
        trackingError={ambulanceTrackingError}
        onRetryTracking={() => {
          module4AutoRetryCountRef.current = 0;
          setAmbulanceTrackingError(null);
          setAmbulanceRetryNonce((n) => n + 1);
        }}
        onShowHospitals={() => setEmergencyMapView('hospitals')}
        onTelemetryChange={setAmbulanceTelemetry}
      />
    ) : (
      mapPanelNode
    );

  const hudBody =
    stage === 'EMERGENCY' && activeEmergency ? (
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-8">
        <BystanderMode
          emergency={activeEmergency}
          nearestHospital={nearestHospital}
          liveAmbulance={liveAmbulance}
          patientProgress={patientProgress}
          ambulanceTelemetry={ambulanceTelemetry}
          triageError={triageError}
          webhookDispatched={webhookDispatched}
          isDemoMode={
            session.mode === 'demo' || activeEmergency.id.startsWith('demo_')
          }
          routeMapSlot={emergencyMapNode}
          onPlayVoiceFirstAid={handlePlayVoiceFirstAid}
          onSimulateErDispatch={handleSimulateErDispatch}
          onResolve={handleResolveEmergency}
        />
      </div>
    ) : (
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-8">
      {/* Stage 1: Amber Glass Fatigue Toast */}
      {drowsyToastVisible && (
        <div
          role="alert"
          className="mb-5 flex items-center justify-between gap-4 rounded-2xl border border-amber-400/50 bg-amber-500/15 px-5 py-3.5 text-amber-950 shadow-[0_8px_28px_rgba(245,158,11,0.16)] backdrop-blur-2xl"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle
              className="h-5 w-5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <span className="text-sm font-semibold">
              Drowsiness detected. Stay alert.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDrowsyToastVisible(false)}
            className="rounded-full border border-amber-500/30 bg-white/70 px-3 py-1 text-xs font-medium text-amber-950 transition-colors hover:bg-white whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Compact Top Action Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/80 bg-white/70 px-5 py-3.5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
            <Activity className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-[#1D1D1F]">
              Driver Monitoring HUD
            </h1>
            <p className="text-xs text-[#6E6E73]">
              {cameraActive
                ? visionReady
                  ? 'MediaPipe 30 FPS active'
                  : 'Initializing vision model...'
                : 'Vision standby · Ready to monitor'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={cameraActive ? stopCamera : startCamera}
            disabled={cameraLoading}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all whitespace-nowrap sm:text-sm ${
              cameraActive
                ? 'border border-black/10 bg-white text-[#1D1D1F] hover:bg-black/5'
                : 'bg-[#0071E3] text-white shadow-lg shadow-blue-500/25 hover:bg-[#0077ED]'
            }`}
          >
            {cameraActive ? (
              <>
                <CameraOff className="h-4 w-4" aria-hidden="true" />
                <span>Stop Camera</span>
              </>
            ) : (
              <>
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>{cameraLoading ? 'Starting...' : 'Start Camera'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => triggerDrowsyWarning()}
            className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-900 backdrop-blur-md transition-all hover:bg-amber-500/20 whitespace-nowrap sm:text-sm"
          >
            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span>Simulate Drowsy</span>
          </button>

          <button
            type="button"
            onClick={() =>
              startVerificationCountdown('Simulated driver fainting episode')
            }
            className="inline-flex items-center gap-2 rounded-full border border-red-400/40 bg-red-500/12 px-4 py-2 text-xs font-semibold text-red-700 backdrop-blur-md transition-all hover:bg-red-500/20 whitespace-nowrap sm:text-sm"
          >
            <ShieldAlert className="h-4 w-4 text-red-600" aria-hidden="true" />
            <span>Simulate Faint</span>
          </button>
        </div>
      </div>

      {/* Core 3-Column Bento Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left (2 cols) — Live Cabin Vision Glass Card */}
        <div className="relative overflow-hidden rounded-3xl border border-white/80 bg-white/70 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl transition-all duration-300 ease-out hover:shadow-[0_12px_40px_rgba(0,113,227,0.08)] lg:col-span-2">
          <div className="relative min-h-[360px] w-full overflow-hidden rounded-3xl bg-gradient-to-br from-slate-100/90 via-white/60 to-blue-50/80 sm:min-h-[420px] lg:h-full lg:min-h-[480px]">
            {/* Hidden canvas for base64 emergency snapshot */}
            <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

            {/* Mirrored Live Webcam Video */}
            <video
              ref={videoRef}
              muted
              playsInline
              className={`h-full w-full -scale-x-100 object-cover transition-opacity duration-300 ${
                cameraActive ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            />

            {/* Live Eye-Tracking Landmark Overlay */}
            <canvas
              ref={overlayCanvasRef}
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 h-full w-full ${
                cameraActive ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* Floating Glass Telemetry Pills (Top-Left & Top-Right) */}
            <div className="pointer-events-none absolute inset-x-4 top-4 z-10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-md ${
                    cameraActive && !faceDetected
                      ? 'border-amber-400/50 bg-amber-500/20 text-amber-950'
                      : eyesClosed
                        ? 'border-red-400/50 bg-red-500/20 text-red-900'
                        : 'border-black/5 bg-white/75 text-[#1D1D1F]'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                  <span>
                    {cameraActive && !faceDetected
                      ? 'Face: Searching'
                      : eyesClosed
                        ? `Eyes: Closed${eyesClosedSec > 0 ? ` · ${eyesClosedSec.toFixed(1)}s` : ''}`
                        : 'Eyes: Open'}
                  </span>
                </span>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-md ${
                    headDropped
                      ? 'border-red-400/50 bg-red-500/20 text-red-900'
                      : 'border-black/5 bg-white/75 text-[#1D1D1F]'
                  }`}
                >
                  <span>Head: {headDropped ? 'Dropped' : 'Upright'}</span>
                </span>
              </div>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-black/5 bg-white/75 px-3 py-1.5 font-mono text-xs font-semibold text-[#1D1D1F] backdrop-blur-md tabular-nums">
                <HeartPulse
                  className="h-3.5 w-3.5 text-[#0071E3]"
                  aria-hidden="true"
                />
                <span>Vitals: {alertness}%</span>
              </span>
            </div>

            {/* Subtle Bottom-Left Live Eye Openness Readout When Tracking */}
            {cameraActive && visionReady && faceDetected && (
              <div className="pointer-events-none absolute bottom-4 left-4 z-10">
                <span className="inline-flex items-center gap-2 rounded-full border border-black/5 bg-white/75 px-3 py-1 font-mono text-xs font-medium text-[#1D1D1F] backdrop-blur-md tabular-nums">
                  <span>Eye Openness: {eyeOpennessPct}%</span>
                </span>
              </div>
            )}

            {/* Frosted-Glass Standby State when Camera is Off */}
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-6 pb-8 pt-24 text-center sm:p-8 sm:pt-16">
                <div className="flex h-16 w-16 items-center justify-center rounded-3xl border border-white/90 bg-white/80 text-[#0071E3] shadow-sm backdrop-blur-xl">
                  <Camera className="h-7 w-7" aria-hidden="true" />
                </div>
                <h2 className="mt-5 text-xl font-semibold tracking-tight text-[#1D1D1F]">
                  Cabin Vision Standby
                </h2>
                <p className="mt-1.5 max-w-xs text-sm text-[#6E6E73]">
                  Enable camera for live 30 FPS eye-closure and head-drop tracking.
                </p>

                {cameraError && (
                  <p className="mt-4 max-w-sm rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-2 text-xs font-medium text-red-700">
                    {cameraError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={startCamera}
                  disabled={cameraLoading}
                  className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#0071E3] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED]"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {cameraLoading ? 'Initializing Camera...' : 'Activate Vision Feed'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right (1 col) — Compact Metric Glass Cards */}
        <div className="flex flex-col gap-6">
          {/* 1. Alertness Ring */}
          <AlertnessRing
            score={alertness}
            blinksPerMin={blinksPerMin}
            statusLabel={
              stage === 'DROWSY_WARNING'
                ? 'Fatigue Alert'
                : cameraActive
                  ? 'Live Vision'
                  : 'Standby'
            }
          />

          {/* 2. Nearest ER Card (Real Google Maps Places + Routes API Road km) */}
          <div className="rounded-3xl border border-white/80 bg-white/70 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl transition-all duration-300 ease-out hover:bg-white/85 hover:shadow-[0_12px_40px_rgba(0,113,227,0.08)]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">Nearest ER</h2>
              <button
                type="button"
                onClick={requestLiveGps}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0071E3] hover:underline"
              >
                <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {hospitalLoading
                    ? 'Calculating...'
                    : gpsSource === 'gps'
                      ? 'Live GPS'
                      : gpsSource === 'pinned'
                        ? 'Pinned GPS'
                        : 'Locate GPS'}
                </span>
              </button>
            </div>

            <div className="mt-4 flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
                {hospitalLoading ? (
                  <Loader2
                    className="h-5 w-5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Hospital className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p
                  data-testid="nearest-hospital-name"
                  className="truncate text-base font-semibold text-[#1D1D1F]"
                >
                  {nearestHospital
                    ? nearestHospital.name
                    : hospitalLoading
                      ? 'Searching nearby hospitals...'
                      : gpsSource === 'denied'
                        ? 'GPS Permission Needed'
                        : 'Acquiring GPS Fix...'}
                </p>
                <p className="mt-0.5 truncate text-xs text-[#6E6E73]">
                  {nearestHospital
                    ? nearestHospital.address || 'Verified Google Maps Hospital'
                    : hospitalLookupError ||
                      gpsError ||
                      'Tap map below to choose location'}
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 border-t border-black/5 pt-4">
              <div>
                <p className="text-xs text-[#6E6E73]">
                  {nearestHospital?.isRoadDistance
                    ? 'Road Distance'
                    : 'Distance'}
                </p>
                <p
                  data-testid="nearest-hospital-km"
                  className="mt-0.5 font-mono text-xl font-bold text-[#1D1D1F] tabular-nums"
                >
                  {nearestHospital ? `${nearestHospital.distanceKm} km` : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#6E6E73]">Drive ETA</p>
                <p
                  data-testid="nearest-hospital-eta"
                  className="mt-0.5 font-mono text-xl font-bold text-[#0071E3] tabular-nums"
                >
                  {nearestHospital ? `${nearestHospital.etaMinutes} min` : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* 3. Active Shield Card */}
          <div className="rounded-3xl border border-white/80 bg-white/70 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl transition-all duration-300 ease-out hover:bg-white/85 hover:shadow-[0_12px_40px_rgba(0,113,227,0.08)]">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">
                Active Shield
              </h2>
              <Link
                href="/profile"
                className="text-xs font-medium text-[#0071E3] hover:underline"
              >
                Edit ID
              </Link>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-700">
                  <Shield className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#1D1D1F]">
                    10s Countdown: Armed
                  </p>
                  <p className="text-xs text-[#6E6E73]">{profile.name}</p>
                </div>
              </div>

              <span
                data-testid="hud-blood-type"
                className="inline-flex items-center gap-1 rounded-full border border-red-400/30 bg-red-500/10 px-3 py-1 font-mono text-sm font-bold text-red-700 tabular-nums"
              >
                <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                {profile.bloodType}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Live Interactive Google Map & Road-KM Nearest Hospitals Panel */}
      <div className="mt-6">{mapPanelNode}</div>

      {/* Stage 2: 10-Second Verification Countdown Modal */}
      {stage === 'VERIFYING' && (
        <VerificationModal
          secondsLeft={countdownSeconds}
          totalSeconds={COUNTDOWN_SECONDS}
          recoveryProgress={recoveryProgress}
          onCancel={cancelVerification}
        />
      )}
    </div>
    );

  if (!mapsApiKey) {
    return hudBody;
  }

  return (
    <APIProvider
      apiKey={mapsApiKey}
      libraries={['places', 'routes', 'marker', 'core', 'maps']}
    >
      <HospitalLookupController
        driverGps={driverGps}
        refreshNonce={hospitalRefreshNonce}
        onStatusChange={handleHospitalStatus}
        onResults={handleHospitalResults}
      />
      {hudBody}
    </APIProvider>
  );
}
