'use client';

import { useEffect, useRef } from 'react';
import {
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { SafeMapMarker, useAdvancedMarkerCapability } from './SafeMapMarker';
import {
  Ambulance,
  Compass,
  ExternalLink,
  Hospital,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
} from 'lucide-react';
import {
  formatDistanceKm,
  formatEtaMinutes,
  isLikelyGenuineHospital,
  rankHospitalsByRoadDistance,
  type HospitalRouteCandidate,
} from '@/lib/escalation';
import { reportMapsQuotaError } from './MapsQuotaBanner';
import type { GpsCoordinates, NearestHospital } from '@/lib/types';

const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
const DEFAULT_MAP_CENTER: GpsCoordinates = { lat: 20, lng: 0 };

interface PlacesSearchResult {
  id?: string;
  displayName?: string | { text?: string } | null;
  formattedAddress?: string | null;
  location?: google.maps.LatLng | google.maps.LatLngLiteral | null;
  businessStatus?: string | null;
  googleMapsURI?: string | null;
  primaryType?: string | null;
  types?: string[] | null;
}

interface RouteLike {
  distanceMeters?: number;
  durationMillis?: number;
  viewport?: google.maps.LatLngBounds | google.maps.LatLngBoundsLiteral;
  createPolylines?: () => google.maps.Polyline[];
}

function extractLatLng(
  loc: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): GpsCoordinates | null {
  if (!loc) return null;
  if (typeof (loc as google.maps.LatLng).lat === 'function') {
    const ll = loc as google.maps.LatLng;
    return { lat: ll.lat(), lng: ll.lng() };
  }
  const literal = loc as google.maps.LatLngLiteral;
  if (typeof literal.lat === 'number' && typeof literal.lng === 'number') {
    return { lat: literal.lat, lng: literal.lng };
  }
  return null;
}

function extractDisplayName(
  displayName: string | { text?: string } | null | undefined
): string {
  if (!displayName) return '';
  if (typeof displayName === 'string') return displayName;
  return displayName.text ?? '';
}

/**
 * Headless controller mounted inside <APIProvider> that runs Places API (New)
 * Place.searchNearby + Routes API RouteMatrix.computeRouteMatrix (with Route.computeRoutes fallback)
 * whenever the driver's live GPS coordinate changes.
 */
export function HospitalLookupController({
  driverGps,
  refreshNonce,
  onStatusChange,
  onResults,
}: {
  driverGps: GpsCoordinates | null;
  refreshNonce: number;
  onStatusChange: (status: {
    loading: boolean;
    error: string | null;
    searchRadiusKm: number;
  }) => void;
  onResults: (hospitals: NearestHospital[]) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');

  const onStatusRef = useRef(onStatusChange);
  const onResultsRef = useRef(onResults);
  useEffect(() => {
    onStatusRef.current = onStatusChange;
    onResultsRef.current = onResults;
  }, [onStatusChange, onResults]);

  const driverLat = driverGps?.lat ?? null;
  const driverLng = driverGps?.lng ?? null;

  useEffect(() => {
    if (driverLat === null || driverLng === null || !placesLib || !routesLib) {
      return;
    }

    const origin: GpsCoordinates = { lat: driverLat, lng: driverLng };
    let cancelled = false;

    async function runSearchAndRoute() {
      onStatusRef.current({ loading: true, error: null, searchRadiusKm: 15 });

      try {
        const PlaceClass = (
          placesLib as unknown as {
            Place: {
              searchNearby: (
                req: Record<string, unknown>
              ) => Promise<{ places?: PlacesSearchResult[] }>;
            };
            SearchNearbyRankPreference?: { DISTANCE?: string };
          }
        ).Place;

        const rankByDistance =
          (
            placesLib as unknown as {
              SearchNearbyRankPreference?: { DISTANCE?: string };
            }
          ).SearchNearbyRankPreference?.DISTANCE ?? 'DISTANCE';

        const queryNearby = async (radiusMeters: number) => {
          const response = await PlaceClass.searchNearby({
            fields: [
              'id',
              'displayName',
              'location',
              'formattedAddress',
              'businessStatus',
              'googleMapsURI',
              'primaryType',
              'types',
            ],
            locationRestriction: {
              center: origin,
              radius: radiusMeters,
            },
            includedPrimaryTypes: ['hospital'],
            maxResultCount: 15,
            rankPreference: rankByDistance,
            internalUsageAttributionIds: ATTRIBUTION_IDS,
          });
          return (response?.places ?? []).filter(
            (place) => place.businessStatus !== 'CLOSED_PERMANENTLY'
          );
        };

        // 1. Search real hospitals within 15 km first; expand to 50 km max for rural areas
        let activeRadiusKm = 15;
        let places = await queryNearby(15000);
        if (places.length === 0) {
          activeRadiusKm = 50;
          places = await queryNearby(50000);
        }

        if (cancelled) return;

        const parsedAll = places
          .map((place, index) => {
            const coords = extractLatLng(place.location);
            const name = extractDisplayName(place.displayName);
            if (!coords || !name) return null;
            return {
              placeId: place.id || `hospital_${index}`,
              name,
              address: place.formattedAddress || '',
              lat: coords.lat,
              lng: coords.lng,
              googleMapsUri: place.googleMapsURI || undefined,
              businessStatus: place.businessStatus || undefined,
              primaryType: place.primaryType || undefined,
              types: Array.isArray(place.types) ? place.types : undefined,
            };
          })
          .filter(
            (item): item is NonNullable<typeof item> => item !== null
          );

        if (parsedAll.length === 0) {
          onResultsRef.current([]);
          onStatusRef.current({
            loading: false,
            error: 'No hospitals found within 50 km of this GPS position.',
            searchRadiusKm: activeRadiusKm,
          });
          return;
        }

        // Pre-filter genuine medical facilities before calling Routes API so we only route to real hospitals
        const genuineMatches = parsedAll.filter((place) =>
          isLikelyGenuineHospital(place)
        );
        const topCandidates = (
          genuineMatches.length > 0 ? genuineMatches : parsedAll
        ).slice(0, 5);

        // 2. Compute true road driving distance (meters -> km) & duration via Routes API Route.computeRoutes()
        const routesModule = routesLib as unknown as {
          Route?: {
            computeRoutes: (
              req: Record<string, unknown>
            ) => Promise<{ routes?: RouteLike[] }>;
          };
        };

        const roadMetrics: Array<{
          distanceMeters: number | null;
          durationMillis: number | null;
        }> = topCandidates.map(() => ({
          distanceMeters: null,
          durationMillis: null,
        }));

        if (routesModule.Route?.computeRoutes) {
          await Promise.all(
            topCandidates.map(async (p, idx) => {
              try {
                const routeRes = await routesModule.Route!.computeRoutes({
                  origin,
                  destination: { lat: p.lat, lng: p.lng },
                  travelMode: 'DRIVING',
                  fields: ['distanceMeters', 'durationMillis'],
                  internalUsageAttributionIds: ATTRIBUTION_IDS,
                });
                const first = routeRes?.routes?.[0];
                if (first && typeof first.distanceMeters === 'number') {
                  roadMetrics[idx] = {
                    distanceMeters: first.distanceMeters,
                    durationMillis:
                      typeof first.durationMillis === 'number'
                        ? first.durationMillis
                        : null,
                  };
                }
              } catch (routeErr) {
                reportMapsQuotaError(routeErr);
              }
            })
          );
        }

        if (cancelled) return;

        const candidates: HospitalRouteCandidate[] = topCandidates.map(
          (place, idx) => ({
            ...place,
            roadDistanceMeters: roadMetrics[idx]?.distanceMeters ?? null,
            roadDurationMillis: roadMetrics[idx]?.durationMillis ?? null,
          })
        );

        const ranked = rankHospitalsByRoadDistance(origin, candidates);
        onResultsRef.current(ranked);
        onStatusRef.current({
          loading: false,
          error: null,
          searchRadiusKm: activeRadiusKm,
        });
      } catch (err) {
        if (cancelled) return;
        const isQuota = reportMapsQuotaError(err);
        onStatusRef.current({
          loading: false,
          error: isQuota
            ? 'Google Maps quota reached while searching nearby hospitals.'
            : 'Unable to load nearby hospitals. Verify GPS & network connection.',
          searchRadiusKm: 15,
        });
      }
    }

    runSearchAndRoute();

    return () => {
      cancelled = true;
    };
  }, [driverLat, driverLng, placesLib, routesLib, refreshNonce]);

  return null;
}

/**
 * Renders the live driving route polyline via Routes API Route.computeRoutes()
 * and keeps the map viewport framed around the driver and target hospital.
 */
function DrivingRoutePolyline({
  origin,
  destination,
  strokeColor,
  onExactRouteMetrics,
}: {
  origin: GpsCoordinates | null;
  destination: NearestHospital | null;
  strokeColor: string;
  onExactRouteMetrics?: (metrics: {
    placeId: string;
    distanceKm: number;
    distanceMeters: number;
    etaMinutes: number;
  }) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const metricsCallbackRef = useRef(onExactRouteMetrics);

  useEffect(() => {
    metricsCallbackRef.current = onExactRouteMetrics;
  }, [onExactRouteMetrics]);

  const originLat = origin?.lat ?? null;
  const originLng = origin?.lng ?? null;
  const destPlaceId = destination?.placeId ?? null;
  const destLat = destination?.lat ?? null;
  const destLng = destination?.lng ?? null;

  useEffect(() => {
    if (
      !map ||
      !routesLib ||
      originLat === null ||
      originLng === null ||
      destLat === null ||
      destLng === null ||
      !destPlaceId
    ) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      return;
    }

    let cancelled = false;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const routesModule = routesLib as unknown as {
      Route?: {
        computeRoutes: (
          req: Record<string, unknown>
        ) => Promise<{ routes?: RouteLike[] }>;
      };
    };

    if (!routesModule.Route?.computeRoutes) return;

    routesModule.Route.computeRoutes({
      origin: { lat: originLat, lng: originLng },
      destination: { lat: destLat, lng: destLng },
      travelMode: 'DRIVING',
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      internalUsageAttributionIds: ATTRIBUTION_IDS,
    })
      .then((res) => {
        if (cancelled) return;
        const primaryRoute = res?.routes?.[0];
        if (!primaryRoute) return;

        if (typeof primaryRoute.createPolylines === 'function') {
          const lines = primaryRoute.createPolylines();
          lines.forEach((polyline) => {
            polyline.setOptions({
              strokeColor,
              strokeOpacity: 0.92,
              strokeWeight: 5,
            });
            polyline.setMap(map);
          });
          polylinesRef.current = lines;
        }

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, 48);
        }

        if (
          typeof primaryRoute.distanceMeters === 'number' &&
          primaryRoute.distanceMeters > 0
        ) {
          metricsCallbackRef.current?.({
            placeId: destPlaceId,
            distanceMeters: Math.round(primaryRoute.distanceMeters),
            distanceKm: formatDistanceKm(primaryRoute.distanceMeters),
            etaMinutes:
              typeof primaryRoute.durationMillis === 'number' &&
              primaryRoute.durationMillis > 0
                ? formatEtaMinutes(primaryRoute.durationMillis)
                : formatEtaMinutes(
                    (primaryRoute.distanceMeters / 1000 / 35) * 3600000
                  ),
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          reportMapsQuotaError(err);
        }
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, routesLib, originLat, originLng, destPlaceId, destLat, destLng, strokeColor]);

  return null;
}

/**
 * Keeps camera centered on driver position when no route viewport has been fit yet.
 */
function CameraFollowController({
  driverGps,
  hasHospital,
}: {
  driverGps: GpsCoordinates | null;
  hasHospital: boolean;
}) {
  const map = useMap();
  const driverLat = driverGps?.lat ?? null;
  const driverLng = driverGps?.lng ?? null;

  useEffect(() => {
    if (!map || driverLat === null || driverLng === null || hasHospital) return;
    map.panTo({ lat: driverLat, lng: driverLng });
    map.setZoom(13);
  }, [map, driverLat, driverLng, hasHospital]);

  return null;
}

function HospitalMapMarkers({
  driverGps,
  hospitals,
  selectedHospital,
  onSelectHospital,
}: {
  driverGps: GpsCoordinates | null;
  hospitals: NearestHospital[];
  selectedHospital: NearestHospital | null;
  onSelectHospital: (hospital: NearestHospital) => void;
}) {
  const capabilityMode = useAdvancedMarkerCapability();

  return (
    <>
      {driverGps && (
        <SafeMapMarker
          position={driverGps}
          title="Driver Location"
          zIndex={30}
          capabilityMode={capabilityMode}
        >
          <div className="relative flex h-6 w-6 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0071E3]/40" />
            <span className="relative inline-flex h-4 w-4 rounded-full border-2 border-white bg-[#0071E3] shadow-md" />
          </div>
        </SafeMapMarker>
      )}

      {hospitals.map((hospital, idx) => {
        const isSelected = selectedHospital?.placeId === hospital.placeId;
        return (
          <SafeMapMarker
            key={hospital.placeId}
            position={{ lat: hospital.lat, lng: hospital.lng }}
            title={`${hospital.name} · ${hospital.distanceKm} km`}
            zIndex={isSelected ? 25 : 15 - idx}
            onClick={() => onSelectHospital(hospital)}
            capabilityMode={capabilityMode}
            fallbackContent={
              <div
                className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white shadow-md ${
                  isSelected ? 'scale-110 bg-red-600' : 'bg-[#0071E3]'
                }`}
              >
                H
              </div>
            }
          >
            <Pin
              background={isSelected ? '#DC2626' : '#0071E3'}
              borderColor="#FFFFFF"
              glyphColor="#FFFFFF"
              glyphText="H"
              scale={isSelected ? 1.15 : 0.92}
            />
          </SafeMapMarker>
        );
      })}
    </>
  );
}

export interface NearestHospitalMapPanelProps {
  mapsApiKey: string;
  mapId?: string;
  driverGps: GpsCoordinates | null;
  gpsSource: 'gps' | 'pinned' | 'pending' | 'denied';
  gpsError: string | null;
  hospitals: NearestHospital[];
  selectedHospital: NearestHospital | null;
  loading: boolean;
  lookupError: string | null;
  emergencyMode?: boolean;
  onSelectHospital: (hospital: NearestHospital) => void;
  onLocateGps: () => void;
  onPinDriverLocation?: (coords: GpsCoordinates) => void;
  onShowLiveAmbulance?: () => void;
  onExactRouteMetrics?: (metrics: {
    placeId: string;
    distanceKm: number;
    distanceMeters: number;
    etaMinutes: number;
  }) => void;
}

export function NearestHospitalMapPanel({
  mapsApiKey,
  mapId = 'DEMO_MAP_ID',
  driverGps,
  gpsSource,
  gpsError,
  hospitals,
  selectedHospital,
  loading,
  lookupError,
  emergencyMode = false,
  onSelectHospital,
  onLocateGps,
  onPinDriverLocation,
  onShowLiveAmbulance,
  onExactRouteMetrics,
}: NearestHospitalMapPanelProps) {
  const mapCenter = driverGps ?? DEFAULT_MAP_CENTER;
  const mapZoom = driverGps ? 13 : 2;
  const strokeColor = emergencyMode ? '#DC2626' : '#0071E3';

  return (
    <section
      aria-label="Live Nearest Hospital Route Map"
      className="overflow-hidden rounded-3xl border border-white/80 bg-white/70 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:p-6"
    >
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
              emergencyMode
                ? 'bg-red-500/12 text-red-600'
                : 'bg-[#0071E3]/10 text-[#0071E3]'
            }`}
          >
            <Navigation className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-[#1D1D1F]">
              {emergencyMode
                ? 'Emergency Hospital Road Route'
                : 'Live Hospital Route Map'}
            </h2>
            <p className="text-xs text-[#6E6E73]">
              {driverGps ? (
                <span className="font-mono tabular-nums">
                  {gpsSource === 'pinned' ? 'Pinned' : 'Driver GPS'}:{' '}
                  {driverGps.lat.toFixed(4)}, {driverGps.lng.toFixed(4)}
                </span>
              ) : (
                'Enable GPS or tap map to set driver position'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onShowLiveAmbulance && (
            <button
              type="button"
              onClick={onShowLiveAmbulance}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/25 transition-all hover:bg-emerald-700"
            >
              <Ambulance className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Live Ambulance</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLocateGps}
            className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white/80 px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] backdrop-blur-md transition-all hover:bg-white"
          >
            <Compass className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
            <span>Use My GPS</span>
          </button>

          {selectedHospital?.googleMapsUri && (
            <a
              href={selectedHospital.googleMapsUri}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-500/20 transition-all hover:bg-[#0077ED]"
            >
              <span>Open Maps</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      {/* Inline Status / Error Notice */}
      {(gpsError || lookupError) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-950">
          <span>{lookupError || gpsError}</span>
          <button
            type="button"
            onClick={onLocateGps}
            className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-white"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Interactive Google Map Container with explicit height (CF2) */}
      <div className="relative mt-4 h-[320px] w-full overflow-hidden rounded-2xl border border-black/8 bg-slate-100 sm:h-[360px]">
        {!mapsApiKey ? (
          <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
            <MapPin
              className="h-8 w-8 text-[#6E6E73]"
              aria-hidden="true"
            />
            <p className="mt-2 text-sm font-semibold text-[#1D1D1F]">
              Google Maps API Key Required
            </p>
            <p className="mt-1 text-xs text-[#6E6E73]">
              Enable Google Maps Platform to calculate real nearby hospitals and driving distance.
            </p>
          </div>
        ) : (
          <GoogleMap
            mapId={mapId}
            reuseMaps={true}
            defaultCenter={mapCenter}
            defaultZoom={mapZoom}
            gestureHandling="greedy"
            disableDefaultUI={true}
            zoomControl={true}
            internalUsageAttributionIds={ATTRIBUTION_IDS}
            onClick={(event) => {
              const latLng = event.detail?.latLng;
              if (latLng && onPinDriverLocation) {
                onPinDriverLocation({ lat: latLng.lat, lng: latLng.lng });
              }
            }}
            className="h-full w-full"
          >
            <CameraFollowController
              driverGps={driverGps}
              hasHospital={Boolean(selectedHospital)}
            />

            <HospitalMapMarkers
              driverGps={driverGps}
              hospitals={hospitals}
              selectedHospital={selectedHospital}
              onSelectHospital={onSelectHospital}
            />

            <DrivingRoutePolyline
              origin={driverGps}
              destination={selectedHospital}
              strokeColor={strokeColor}
              onExactRouteMetrics={onExactRouteMetrics}
            />
          </GoogleMap>
        )}

        {/* Top-Left Floating Status Pill (never obscures Google bottom-left logo or attribution) */}
        {loading ? (
          <div className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/90 px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] shadow-sm backdrop-blur-md">
            <Loader2
              className="h-3.5 w-3.5 animate-spin text-[#0071E3]"
              aria-hidden="true"
            />
            <span>Calculating road km...</span>
          </div>
        ) : onPinDriverLocation ? (
          <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-full border border-black/10 bg-white/85 px-3 py-1 text-[11px] font-medium text-[#1D1D1F] shadow-sm backdrop-blur-md">
            Tap map to test another driver position
          </div>
        ) : null}
      </div>

      {/* Verified Nearby Hospitals Selector Strip (Sorted by Real Road km) */}
      {hospitals.length > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {hospitals.slice(0, 3).map((hospital, idx) => {
            const isSelected = selectedHospital?.placeId === hospital.placeId;
            return (
              <button
                key={hospital.placeId}
                type="button"
                onClick={() => onSelectHospital(hospital)}
                className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition-all ${
                  isSelected
                    ? 'border-[#0071E3]/45 bg-[#0071E3]/8 shadow-sm'
                    : 'border-black/8 bg-white/65 hover:bg-white/90'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Hospital
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isSelected ? 'text-red-600' : 'text-[#0071E3]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate text-xs font-semibold text-[#1D1D1F]">
                        {hospital.name}
                      </span>
                    </div>
                    {hospital.address && (
                      <p className="mt-1 truncate text-[11px] text-[#6E6E73]">
                        {hospital.address}
                      </p>
                    )}
                  </div>
                  {idx === 0 && (
                    <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Closest
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex items-baseline justify-between border-t border-black/5 pt-2">
                  <span className="font-mono text-sm font-bold text-[#1D1D1F] tabular-nums">
                    {hospital.distanceKm} km
                    <span className="ml-1 font-sans text-[10px] font-medium text-[#6E6E73]">
                      {hospital.isRoadDistance ? 'road' : 'est.'}
                    </span>
                  </span>
                  <span className="font-mono text-xs font-semibold text-[#0071E3] tabular-nums">
                    {hospital.etaMinutes} min
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
