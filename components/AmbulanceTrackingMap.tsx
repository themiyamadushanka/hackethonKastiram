'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { SafeMapMarker, useAdvancedMarkerCapability } from './SafeMapMarker';
import {
  Ambulance,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  Hospital,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  User,
} from 'lucide-react';
import {
  PROGRESS_STEPS,
  computeAmbulanceTelemetry,
  formatProgressLabel,
  formatRelativeLastUpdated,
  hasMovedEnoughForReroute,
  normalizeProgressStatus,
  type AmbulanceTelemetry,
} from '@/lib/ambulance';
import { reportMapsQuotaError } from './MapsQuotaBanner';
import type {
  AmbulanceProgressStatus,
  GpsCoordinates,
  LiveAmbulanceData,
  PatientDispatchProgress,
} from '@/lib/types';

const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

interface RouteLike {
  distanceMeters?: number;
  durationMillis?: number;
  viewport?: google.maps.LatLngBounds | google.maps.LatLngBoundsLiteral;
  createPolylines?: () => google.maps.Polyline[];
}

function AmbulanceRouteOverlay({
  ambulanceCoords,
  patientCoords,
  recenterNonce,
  onRoadMetrics,
}: {
  ambulanceCoords: GpsCoordinates | null;
  patientCoords: GpsCoordinates;
  recenterNonce: number;
  onRoadMetrics: (metrics: {
    distanceMeters: number | null;
    durationMillis: number | null;
  }) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');

  const roadPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const fallbackPolylineRef = useRef<google.maps.Polyline | null>(null);
  const lastRoutedOriginRef = useRef<GpsCoordinates | null>(null);
  const hasFittedBoundsRef = useRef<boolean>(false);
  const onRoadMetricsRef = useRef(onRoadMetrics);

  useEffect(() => {
    onRoadMetricsRef.current = onRoadMetrics;
  }, [onRoadMetrics]);

  const ambLat = ambulanceCoords?.lat ?? null;
  const ambLng = ambulanceCoords?.lng ?? null;
  const patLat = patientCoords.lat;
  const patLng = patientCoords.lng;

  const fitBothMarkers = useCallback(() => {
    if (!map || !coreLib) return;
    if (ambLat === null || ambLng === null) {
      map.panTo({ lat: patLat, lng: patLng });
      map.setZoom(14);
      return;
    }
    const BoundsCtor = (
      coreLib as unknown as { LatLngBounds?: typeof google.maps.LatLngBounds }
    ).LatLngBounds;
    if (BoundsCtor) {
      const bounds = new BoundsCtor();
      bounds.extend({ lat: ambLat, lng: ambLng });
      bounds.extend({ lat: patLat, lng: patLng });
      map.fitBounds(bounds, { top: 68, right: 56, bottom: 56, left: 56 });
    } else {
      map.panTo({ lat: (ambLat + patLat) / 2, lng: (ambLng + patLng) / 2 });
    }
  }, [map, coreLib, ambLat, ambLng, patLat, patLng]);

  // Fit bounds once on first ambulance fix and whenever Recenter is pressed
  useEffect(() => {
    if (!map || !coreLib) return;
    if (ambLat !== null && ambLng !== null && !hasFittedBoundsRef.current) {
      hasFittedBoundsRef.current = true;
      fitBothMarkers();
    } else if (ambLat === null || ambLng === null) {
      map.panTo({ lat: patLat, lng: patLng });
      map.setZoom(14);
    }
  }, [map, coreLib, ambLat, ambLng, patLat, patLng, fitBothMarkers]);

  useEffect(() => {
    if (recenterNonce > 0) {
      fitBothMarkers();
    }
  }, [recenterNonce, fitBothMarkers]);

  // Keep a direct connecting line updated immediately whenever ambulance moves,
  // and upgrade it to a Routes API road driving polyline whenever the ambulance moves >= 35m.
  useEffect(() => {
    if (!map || !mapsLib || ambLat === null || ambLng === null) {
      fallbackPolylineRef.current?.setMap(null);
      fallbackPolylineRef.current = null;
      roadPolylinesRef.current.forEach((p) => p.setMap(null));
      roadPolylinesRef.current = [];
      lastRoutedOriginRef.current = null;
      onRoadMetricsRef.current({ distanceMeters: null, durationMillis: null });
      return;
    }

    const origin: GpsCoordinates = { lat: ambLat, lng: ambLng };
    const destination: GpsCoordinates = { lat: patLat, lng: patLng };

    // Always maintain a visible fallback line if no road polyline is drawn yet
    const PolylineCtor = (
      mapsLib as unknown as { Polyline?: typeof google.maps.Polyline }
    ).Polyline;
    if (PolylineCtor && roadPolylinesRef.current.length === 0) {
      if (!fallbackPolylineRef.current) {
        fallbackPolylineRef.current = new PolylineCtor({
          path: [origin, destination],
          geodesic: true,
          strokeColor: '#059669',
          strokeOpacity: 0.78,
          strokeWeight: 4,
          map,
        });
      } else {
        fallbackPolylineRef.current.setPath([origin, destination]);
        fallbackPolylineRef.current.setMap(map);
      }
    }

    // Skip Routes API calls if either coordinate is unset (0, 0 / Null Island)
    const isNullIsland = (coord: GpsCoordinates) =>
      Math.abs(coord.lat) < 0.0001 && Math.abs(coord.lng) < 0.0001;
    if (isNullIsland(origin) || isNullIsland(destination)) {
      return;
    }

    // Throttle Routes API calls to meaningful ambulance movement (>= 35m)
    if (!routesLib || !hasMovedEnoughForReroute(lastRoutedOriginRef.current, origin, 35)) {
      return;
    }

    const routesModule = routesLib as unknown as {
      Route?: {
        computeRoutes: (
          req: Record<string, unknown>
        ) => Promise<{ routes?: RouteLike[] }>;
      };
    };
    if (!routesModule.Route?.computeRoutes) return;

    lastRoutedOriginRef.current = origin;
    let cancelled = false;

    routesModule.Route.computeRoutes({
      origin,
      destination,
      travelMode: 'DRIVING',
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      internalUsageAttributionIds: ATTRIBUTION_IDS,
    })
      .then((res) => {
        if (cancelled) return;
        const primaryRoute = res?.routes?.[0];
        if (!primaryRoute) return;

        if (typeof primaryRoute.createPolylines === 'function') {
          roadPolylinesRef.current.forEach((p) => p.setMap(null));
          const lines = primaryRoute.createPolylines();
          lines.forEach((polyline) => {
            polyline.setOptions({
              strokeColor: '#059669',
              strokeOpacity: 0.94,
              strokeWeight: 5,
            });
            polyline.setMap(map);
          });
          roadPolylinesRef.current = lines;
          // Hide straight fallback line once real road polyline is active
          fallbackPolylineRef.current?.setMap(null);
        }

        if (
          typeof primaryRoute.distanceMeters === 'number' &&
          primaryRoute.distanceMeters > 0
        ) {
          onRoadMetricsRef.current({
            distanceMeters: Math.round(primaryRoute.distanceMeters),
            durationMillis:
              typeof primaryRoute.durationMillis === 'number' &&
              primaryRoute.durationMillis > 0
                ? primaryRoute.durationMillis
                : null,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          reportMapsQuotaError(err);
          // Ensure direct connecting line remains visible on route error
          if (fallbackPolylineRef.current) {
            fallbackPolylineRef.current.setPath([origin, destination]);
            fallbackPolylineRef.current.setMap(map);
          }
        }
      });

    return () => {
      cancelled = true;
    };
  }, [map, mapsLib, routesLib, ambLat, ambLng, patLat, patLng]);

  // Clean up all polylines on unmount
  useEffect(() => {
    return () => {
      fallbackPolylineRef.current?.setMap(null);
      fallbackPolylineRef.current = null;
      roadPolylinesRef.current.forEach((p) => p.setMap(null));
      roadPolylinesRef.current = [];
    };
  }, []);

  return null;
}

function AmbulanceMapMarkers({
  patientGps,
  ambulanceCoords,
  unitNumber,
  driverName,
}: {
  patientGps: GpsCoordinates;
  ambulanceCoords: GpsCoordinates | null;
  unitNumber: string;
  driverName: string;
}) {
  const capabilityMode = useAdvancedMarkerCapability();

  return (
    <>
      {/* Driver SOS Location Marker */}
      <SafeMapMarker
        position={patientGps}
        title="Driver SOS Location"
        zIndex={35}
        capabilityMode={capabilityMode}
      >
        <div className="flex flex-col items-center">
          <span className="mb-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white shadow-md">
            SOS
          </span>
          <div className="relative flex h-7 w-7 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500/50" />
            <span className="relative inline-flex h-4 w-4 rounded-full border-2 border-white bg-red-600 shadow-md" />
          </div>
        </div>
      </SafeMapMarker>

      {/* Live Moving Ambulance Marker */}
      {ambulanceCoords && (
        <SafeMapMarker
          position={ambulanceCoords}
          title={`Ambulance ${unitNumber} · ${driverName}`}
          zIndex={45}
          capabilityMode={capabilityMode}
        >
          <div className="flex flex-col items-center">
            <span className="mb-1 whitespace-nowrap rounded-full border border-emerald-700/20 bg-white/95 px-2.5 py-0.5 text-[10px] font-bold text-emerald-900 shadow-md">
              {unitNumber}
            </span>
            <div className="relative flex h-10 w-10 items-center justify-center">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500/35" />
              <span className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-white shadow-lg">
                <Ambulance className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
          </div>
        </SafeMapMarker>
      )}
    </>
  );
}

export interface AmbulanceTrackingMapProps {
  mapsApiKey: string;
  mapId?: string;
  patientGps: GpsCoordinates;
  ambulance: LiveAmbulanceData | null;
  patientProgress: PatientDispatchProgress | null;
  assignedAmbulanceId: string;
  hospitalEta: string | null;
  trackingError?: string | null;
  onRetryTracking?: () => void;
  onShowHospitals?: () => void;
  onTelemetryChange?: (telemetry: AmbulanceTelemetry) => void;
}

export function AmbulanceTrackingMap({
  mapsApiKey,
  mapId = 'DEMO_MAP_ID',
  patientGps,
  ambulance,
  patientProgress,
  assignedAmbulanceId,
  hospitalEta,
  trackingError,
  onRetryTracking,
  onShowHospitals,
  onTelemetryChange,
}: AmbulanceTrackingMapProps) {
  const [roadMetrics, setRoadMetrics] = useState<{
    distanceMeters: number | null;
    durationMillis: number | null;
  }>({ distanceMeters: null, durationMillis: null });
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Tick relative timestamp every 5 seconds
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const ambulanceCoords: GpsCoordinates | null = useMemo(() => {
    if (
      ambulance &&
      typeof ambulance.lat === 'number' &&
      typeof ambulance.lng === 'number'
    ) {
      return { lat: ambulance.lat, lng: ambulance.lng };
    }
    return null;
  }, [ambulance]);

  const effectiveProgress: AmbulanceProgressStatus =
    patientProgress?.status ??
    normalizeProgressStatus(ambulance?.status) ??
    'DISPATCHED';

  const activeStepIndex = PROGRESS_STEPS.indexOf(effectiveProgress);

  const unitNumber =
    ambulance?.unitNumber ||
    patientProgress?.unitNumber ||
    assignedAmbulanceId;
  const driverName =
    ambulance?.driverName ||
    patientProgress?.driverName ||
    'Assigned Crew';
  const effectiveHospitalEta = patientProgress?.hospitalEta || hospitalEta;

  const telemetry = useMemo(
    () =>
      computeAmbulanceTelemetry({
        ambulanceCoords,
        patientCoords: patientGps,
        roadDistanceMeters: roadMetrics.distanceMeters,
        roadDurationMillis: roadMetrics.durationMillis,
        hospitalEta: effectiveHospitalEta,
        progressStatus: effectiveProgress,
      }),
    [
      ambulanceCoords,
      patientGps,
      roadMetrics.distanceMeters,
      roadMetrics.durationMillis,
      effectiveHospitalEta,
      effectiveProgress,
    ]
  );

  useEffect(() => {
    onTelemetryChange?.(telemetry);
  }, [telemetry, onTelemetryChange]);

  const directionsUrl = ambulanceCoords
    ? `https://www.google.com/maps/dir/?api=1&origin=${ambulanceCoords.lat},${ambulanceCoords.lng}&destination=${patientGps.lat},${patientGps.lng}&travelmode=driving`
    : `https://www.google.com/maps/search/?api=1&query=${patientGps.lat},${patientGps.lng}`;

  const lastUpdatedLabel = formatRelativeLastUpdated(
    ambulance?.lastUpdatedMs ?? patientProgress?.updatedAtMs ?? null,
    nowMs
  );

  return (
    <section
      aria-label="Live Ambulance Tracking Map"
      data-testid="ambulance-tracking-map"
      className="overflow-hidden rounded-3xl border border-emerald-400/40 bg-white/75 p-5 shadow-[0_8px_32px_rgba(16,185,129,0.08)] backdrop-blur-2xl sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-700">
            <Ambulance className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-[#1D1D1F]">
                Live Ambulance Tracker
              </h2>
              <span
                data-testid="ambulance-progress-pill"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                <span>{formatProgressLabel(effectiveProgress)}</span>
              </span>
            </div>
            <p className="text-xs text-[#6E6E73]">
              <span className="font-mono tabular-nums">
                SOS: {patientGps.lat.toFixed(4)}, {patientGps.lng.toFixed(4)}
              </span>
              {ambulanceCoords ? (
                <span className="ml-2 font-mono tabular-nums text-emerald-800">
                  · Unit: {ambulanceCoords.lat.toFixed(4)},{' '}
                  {ambulanceCoords.lng.toFixed(4)}
                </span>
              ) : (
                <span className="ml-2 text-amber-700">
                  · Awaiting ambulance GPS
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRecenterNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white/85 px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] backdrop-blur-md transition-all hover:bg-white"
          >
            <Crosshair className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>Recenter</span>
          </button>

          {onShowHospitals && (
            <button
              type="button"
              onClick={onShowHospitals}
              className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white/85 px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] backdrop-blur-md transition-all hover:bg-white"
            >
              <Hospital className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
              <span>Hospitals</span>
            </button>
          )}

          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-500/20 transition-all hover:bg-[#0077ED]"
          >
            <span>Open Maps</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* 4-Stage Live Dispatch Progress Bar */}
      <div
        aria-label="Ambulance Dispatch Progress"
        className="mt-4 grid grid-cols-4 gap-2"
      >
        {PROGRESS_STEPS.map((step, index) => {
          const isReached = index <= activeStepIndex;
          const isCurrent = index === activeStepIndex;
          return (
            <div
              key={step}
              className={`flex items-center justify-center gap-1.5 rounded-2xl border px-2.5 py-2 text-center text-[11px] font-semibold transition-all ${
                isCurrent
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-900 shadow-sm'
                  : isReached
                    ? 'border-emerald-400/25 bg-emerald-500/8 text-emerald-800'
                    : 'border-black/6 bg-white/60 text-[#6E6E73]'
              }`}
            >
              {isReached ? (
                <CheckCircle2
                  className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
              ) : (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-black/15"
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{formatProgressLabel(step)}</span>
            </div>
          );
        })}
      </div>

      {/* Optional Tracking Warning */}
      {trackingError && (
        <div
          role="status"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-950"
        >
          <span>{trackingError}</span>
          {onRetryTracking && (
            <button
              type="button"
              onClick={onRetryTracking}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/35 bg-white/85 px-3 py-1 text-[11px] font-semibold text-amber-950 transition-colors hover:bg-white"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry Live GPS</span>
            </button>
          )}
        </div>
      )}

      {/* Interactive Live Google Map (explicit height per CF2, mapId per CF9) */}
      <div className="relative mt-4 h-[340px] w-full overflow-hidden rounded-2xl border border-black/8 bg-slate-100 sm:h-[380px]">
        {!mapsApiKey ? (
          <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
            <MapPin className="h-8 w-8 text-[#6E6E73]" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-[#1D1D1F]">
              Google Maps API Key Required
            </p>
            <p className="mt-1 text-xs text-[#6E6E73]">
              Live coordinates are active, but map rendering requires a Google Maps API key.
            </p>
          </div>
        ) : (
          <GoogleMap
            mapId={mapId}
            reuseMaps={true}
            defaultCenter={ambulanceCoords ?? patientGps}
            defaultZoom={14}
            gestureHandling="greedy"
            disableDefaultUI={true}
            zoomControl={true}
            internalUsageAttributionIds={ATTRIBUTION_IDS}
            className="h-full w-full"
          >
            <AmbulanceMapMarkers
              patientGps={patientGps}
              ambulanceCoords={ambulanceCoords}
              unitNumber={unitNumber}
              driverName={driverName}
            />

            <AmbulanceRouteOverlay
              ambulanceCoords={ambulanceCoords}
              patientCoords={patientGps}
              recenterNonce={recenterNonce}
              onRoadMetrics={setRoadMetrics}
            />
          </GoogleMap>
        )}

        {/* Top-Left Live Signal Pill (leaves Google bottom-left logo & bottom-right attribution unobstructed) */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/90 px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] shadow-sm backdrop-blur-md">
          <Radio
            className={`h-3.5 w-3.5 ${
              ambulanceCoords
                ? 'animate-pulse text-emerald-600'
                : 'text-amber-600'
            }`}
            aria-hidden="true"
          />
          <span>
            {ambulanceCoords
              ? `Live GPS · ${lastUpdatedLabel}`
              : trackingError
                ? `Unit ${unitNumber} dispatched · GPS awaiting access`
                : 'Connecting to ambulance GPS...'}
          </span>
        </div>
      </div>

      {/* Live Ambulance Telemetry Strip */}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-black/6 bg-white/75 p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6E73]">
            <Ambulance className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>Unit</span>
          </div>
          <p
            data-testid="ambulance-unit-value"
            className="mt-1.5 truncate font-mono text-sm font-bold text-[#1D1D1F]"
          >
            {unitNumber}
          </p>
        </div>

        <div className="rounded-2xl border border-black/6 bg-white/75 p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6E73]">
            <User className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
            <span>Driver</span>
          </div>
          <p
            data-testid="ambulance-driver-value"
            className="mt-1.5 truncate text-sm font-semibold text-[#1D1D1F]"
          >
            {driverName}
          </p>
        </div>

        <div className="rounded-2xl border border-black/6 bg-white/75 p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6E73]">
            <Navigation className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>Distance</span>
          </div>
          <p
            data-testid="ambulance-distance-value"
            className="mt-1.5 font-mono text-sm font-bold text-[#1D1D1F] tabular-nums"
          >
            {telemetry.distanceKm !== null ? (
              <>
                {telemetry.distanceKm} km
                <span className="ml-1 font-sans text-[10px] font-medium text-[#6E6E73]">
                  {telemetry.isRoadDistance ? 'road' : 'est.'}
                </span>
              </>
            ) : (
              'Locating...'
            )}
          </p>
        </div>

        <div className="rounded-2xl border border-black/6 bg-white/75 p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6E73]">
            <Clock className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
            <span>Live ETA</span>
          </div>
          <p
            data-testid="ambulance-eta-value"
            className="mt-1.5 font-mono text-sm font-bold text-emerald-700 tabular-nums"
          >
            {telemetry.etaLabel}
          </p>
        </div>
      </div>
    </section>
  );
}
