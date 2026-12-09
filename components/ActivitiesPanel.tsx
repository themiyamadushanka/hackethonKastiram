'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  Ambulance,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cloud,
  History,
  Lock,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import {
  ACTIVITIES_UPDATED_EVENT,
  clearLocalActivities,
  computeActivitySummary,
  filterActivities,
  loadLocalActivities,
  markLocalActivitySynced,
  mergeAllActivities,
} from '@/lib/activities';
import {
  fetchUserActivities,
  fetchUserEmergencies,
  isFirebaseConfigured,
  saveUserActivity,
} from '@/lib/firebase';
import type {
  ActivityEventType,
  ActivityFilter,
  ActivityLogEntry,
  EmergencyRecord,
} from '@/lib/types';

const FILTER_OPTIONS: ReadonlyArray<{ id: ActivityFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'ambulance', label: 'Ambulance' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'alerts', label: 'SOS Alerts' },
];

function formatActivityDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recent';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function getEventPresentation(type: ActivityEventType): {
  badgeLabel: string;
  badgeClass: string;
  iconBgClass: string;
  Icon: typeof Ambulance;
} {
  switch (type) {
    case 'AMBULANCE_COMPLETED':
      return {
        badgeLabel: 'Completed',
        badgeClass:
          'border-emerald-500/30 bg-emerald-500/12 text-emerald-800',
        iconBgClass: 'bg-emerald-500/15 text-emerald-700',
        Icon: CheckCircle2,
      };
    case 'AMBULANCE_ARRIVED':
      return {
        badgeLabel: 'Arrived / Near',
        badgeClass:
          'border-emerald-500/30 bg-emerald-500/12 text-emerald-800',
        iconBgClass: 'bg-emerald-500/15 text-emerald-700',
        Icon: Ambulance,
      };
    case 'AMBULANCE_ALLOCATED':
      return {
        badgeLabel: 'Dispatched',
        badgeClass: 'border-[#0071E3]/30 bg-[#0071E3]/10 text-[#0071E3]',
        iconBgClass: 'bg-[#0071E3]/12 text-[#0071E3]',
        Icon: Ambulance,
      };
    case 'AMBULANCE_CANCELLED':
      return {
        badgeLabel: 'Cancelled',
        badgeClass: 'border-amber-500/35 bg-amber-500/12 text-amber-900',
        iconBgClass: 'bg-amber-500/15 text-amber-700',
        Icon: XCircle,
      };
    case 'EMERGENCY_TRIGGERED':
    default:
      return {
        badgeLabel: 'SOS Alert',
        badgeClass: 'border-red-500/30 bg-red-500/12 text-red-700',
        iconBgClass: 'bg-red-500/12 text-red-600',
        Icon: ShieldAlert,
      };
  }
}

export function ActivitiesPanel() {
  const { session, authReady, enterGuestMode } = useAuth();
  const [localEntries, setLocalEntries] = useState<ActivityLogEntry[]>([]);
  const [cloudActivities, setCloudActivities] = useState<ActivityLogEntry[]>(
    []
  );
  const [cloudEmergencies, setCloudEmergencies] = useState<EmergencyRecord[]>(
    []
  );
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [syncRetryNonce, setSyncRetryNonce] = useState(0);
  const [activeFilter, setActiveFilter] = useState<ActivityFilter>('all');

  const isCloudEligible = Boolean(
    session &&
      session.mode === 'firebase' &&
      session.emailVerified &&
      isFirebaseConfigured
  );

  const refreshLocal = useCallback(() => {
    if (!session) {
      setLocalEntries([]);
      return;
    }
    setLocalEntries(loadLocalActivities(session.uid));
  }, [session]);

  useEffect(() => {
    queueMicrotask(() => {
      refreshLocal();
    });
    const onUpdated = () => refreshLocal();
    window.addEventListener(ACTIVITIES_UPDATED_EVENT, onUpdated);
    window.addEventListener('storage', onUpdated);
    return () => {
      window.removeEventListener(ACTIVITIES_UPDATED_EVENT, onUpdated);
      window.removeEventListener('storage', onUpdated);
    };
  }, [refreshLocal]);

  useEffect(() => {
    if (!session || !isCloudEligible) {
      queueMicrotask(() => {
        setCloudActivities([]);
        setCloudEmergencies([]);
        setCloudSyncError(null);
      });
      return;
    }

    const uid = session.uid;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setCloudLoading(true);
        setCloudSyncError(null);
      }
    });

    Promise.allSettled([
      fetchUserActivities(uid),
      fetchUserEmergencies(uid),
    ])
      .then(async ([activitiesRes, emergenciesRes]) => {
        if (cancelled) return;

        let loadedCloudActivities: ActivityLogEntry[] = [];
        let activitiesFailed = false;

        if (activitiesRes.status === 'fulfilled') {
          loadedCloudActivities = activitiesRes.value;
          setCloudActivities(loadedCloudActivities);
        } else {
          activitiesFailed = true;
        }

        if (emergenciesRes.status === 'fulfilled') {
          setCloudEmergencies(emergenciesRes.value);
        }

        if (activitiesFailed) {
          setCloudSyncError(
            'Could not sync cloud activities from Firebase right now. Showing saved records.'
          );
          return;
        }

        // One-time bounded backfill (<= 10 items) for any unsynced local entries created offline or before cloud sync
        const existingKeys = new Set(
          loadedCloudActivities.map((item) => `${item.emergencyId}::${item.type}`)
        );
        const unsyncedLocal = loadLocalActivities(uid)
          .filter(
            (item) =>
              item.source !== 'cloud' &&
              !existingKeys.has(`${item.emergencyId}::${item.type}`)
          )
          .slice(0, 10);

        if (unsyncedLocal.length > 0) {
          const uploaded: ActivityLogEntry[] = [];
          for (const entry of unsyncedLocal) {
            if (cancelled) return;
            try {
              const saved = await saveUserActivity(uid, entry);
              markLocalActivitySynced(uid, entry.emergencyId, entry.type);
              if (saved) {
                uploaded.push(saved);
              }
            } catch {
              // Stop backfill on write failure; error already logged via handleFirestoreError
              break;
            }
          }
          if (!cancelled && uploaded.length > 0) {
            setCloudActivities((prev) =>
              mergeAllActivities([...uploaded, ...prev], [], [])
            );
          }
        }
      })
      .finally(() => {
        if (!cancelled) setCloudLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session, isCloudEligible, syncRetryNonce]);

  const allActivities = useMemo(
    () => mergeAllActivities(cloudActivities, localEntries, cloudEmergencies),
    [cloudActivities, localEntries, cloudEmergencies]
  );

  const summary = useMemo(
    () => computeActivitySummary(allActivities),
    [allActivities]
  );

  const visibleActivities = useMemo(
    () => filterActivities(allActivities, activeFilter),
    [allActivities, activeFilter]
  );

  const hasUnsyncedLocalOnly = useMemo(() => {
    const cloudKeys = new Set(
      cloudActivities.map((item) => `${item.emergencyId}::${item.type}`)
    );
    return localEntries.some(
      (item) =>
        item.source !== 'cloud' &&
        !cloudKeys.has(`${item.emergencyId}::${item.type}`)
    );
  }, [cloudActivities, localEntries]);

  const handleClearLocal = () => {
    if (!session) return;
    clearLocalActivities(session.uid);
    setLocalEntries([]);
  };

  const handleRetrySync = () => {
    setSyncRetryNonce((n) => n + 1);
  };

  if (!authReady) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <div className="space-y-4">
          <div className="h-28 animate-pulse rounded-3xl border border-white/80 bg-white/60 backdrop-blur-2xl" />
          <div className="h-56 animate-pulse rounded-3xl border border-white/80 bg-white/60 backdrop-blur-2xl" />
        </div>
      </div>
    );
  }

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
            Sign in to view your synced emergency and ambulance activity history,
            or continue in Guest Driver Mode.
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

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-8">
      {/* Header Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/80 bg-white/75 px-6 py-5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
            <History className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#1D1D1F]">
              Activities
            </h1>
            <p className="text-xs text-[#6E6E73]">
              {isCloudEligible
                ? 'Permanently synced to Firebase across your devices'
                : 'Saved locally in Guest Mode · Sign in to sync with Firebase'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {hasUnsyncedLocalOnly && (
            <button
              type="button"
              onClick={handleClearLocal}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-black/10 bg-white/80 px-4 py-2 text-xs font-medium text-[#6E6E73] transition-all hover:bg-white hover:text-[#1D1D1F] whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear Local Cache</span>
            </button>
          )}
          <Link
            href="/hud"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#0071E3] px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-500/25 transition-all hover:bg-[#0077ED] whitespace-nowrap"
          >
            <span>Open Live HUD</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {cloudSyncError && (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-50/90 px-4 py-3 text-xs text-amber-900"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>{cloudSyncError}</span>
          </span>
          <button
            type="button"
            onClick={handleRetrySync}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-amber-900 shadow-sm transition-colors hover:bg-amber-100 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry Sync</span>
          </button>
        </div>
      )}

      {/* 4 Summary Metrics */}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-3xl border border-white/80 bg-white/75 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
            <Activity className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
            <span>Total Events</span>
          </div>
          <p
            data-testid="activities-total-count"
            className="mt-2 font-mono text-3xl font-bold text-[#1D1D1F] tabular-nums"
          >
            {summary.total}
          </p>
        </div>

        <div className="rounded-3xl border border-white/80 bg-white/75 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
            <Ambulance className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
            <span>Ambulances Came</span>
          </div>
          <p
            data-testid="activities-dispatched-count"
            className="mt-2 font-mono text-3xl font-bold text-[#0071E3] tabular-nums"
          >
            {summary.dispatched}
          </p>
        </div>

        <div className="rounded-3xl border border-white/80 bg-white/75 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
            <CheckCircle2
              className="h-4 w-4 text-emerald-600"
              aria-hidden="true"
            />
            <span>Completed Trips</span>
          </div>
          <p
            data-testid="activities-completed-count"
            className="mt-2 font-mono text-3xl font-bold text-emerald-700 tabular-nums"
          >
            {summary.completed}
          </p>
        </div>

        <div className="rounded-3xl border border-white/80 bg-white/75 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
            <XCircle className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span>Cancelled</span>
          </div>
          <p
            data-testid="activities-cancelled-count"
            className="mt-2 font-mono text-3xl font-bold text-amber-700 tabular-nums"
          >
            {summary.cancelled}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter activities"
          className="inline-flex items-center gap-1 rounded-full border border-black/5 bg-black/[0.04] p-1"
        >
          {FILTER_OPTIONS.map((option) => {
            const selected = activeFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveFilter(option.id)}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all sm:text-sm ${
                  selected
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {cloudLoading && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73]">
            <Cloud className="h-3.5 w-3.5 animate-pulse text-[#0071E3]" />
            <span>Syncing cloud history...</span>
          </span>
        )}
      </div>

      {/* Activity Timeline */}
      {visibleActivities.length === 0 ? (
        <section
          aria-label="Empty Activities State"
          className="rounded-3xl border border-white/80 bg-white/75 p-12 text-center shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-black/[0.04] text-[#6E6E73]">
            <Clock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-[#1D1D1F]">
            No activity recorded yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#6E6E73]">
            When an emergency alert is sent, an ambulance is allocated, a trip
            finishes, or an ambulance is cancelled, it will be saved here
            automatically.
          </p>
          <Link
            href="/hud"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#0071E3] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-500/25 transition-all hover:bg-[#0077ED]"
          >
            <span>Go to Live HUD</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>
      ) : (
        <ul
          aria-label="Emergency and Ambulance Activity Log"
          data-testid="activities-list"
          className="space-y-3"
        >
          {visibleActivities.map((entry) => {
            const { badgeLabel, badgeClass, iconBgClass, Icon } =
              getEventPresentation(entry.type);
            return (
              <li
                key={entry.id}
                className="rounded-3xl border border-white/80 bg-white/80 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl transition-all hover:bg-white/95"
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${iconBgClass}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold tracking-tight text-[#1D1D1F]">
                          {entry.title}
                        </h2>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeClass}`}
                        >
                          {badgeLabel}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[#6E6E73]">
                        {entry.description}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6E6E73]">
                        <span className="font-mono tabular-nums">
                          Incident #{entry.emergencyId.slice(-6)}
                        </span>
                        {entry.unitNumber && (
                          <span className="font-mono font-semibold text-[#1D1D1F]">
                            Unit {entry.unitNumber}
                          </span>
                        )}
                        {entry.driverName && (
                          <span>Driver: {entry.driverName}</span>
                        )}
                        {typeof entry.distanceKm === 'number' &&
                          entry.distanceKm > 0 && (
                            <span className="font-mono tabular-nums">
                              {entry.distanceKm} km
                            </span>
                          )}
                        {entry.etaLabel && <span>ETA: {entry.etaLabel}</span>}
                        {entry.gps &&
                          (entry.gps.lat !== 0 || entry.gps.lng !== 0) && (
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <MapPin
                                className="h-3 w-3 text-[#0071E3]"
                                aria-hidden="true"
                              />
                              {entry.gps.lat.toFixed(4)},{' '}
                              {entry.gps.lng.toFixed(4)}
                            </span>
                          )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 text-xs font-medium text-[#6E6E73] sm:flex-col sm:items-end">
                    <span className="whitespace-nowrap">
                      {formatActivityDate(entry.timestamp)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6E73]">
                      {entry.source === 'cloud' ? (
                        <>
                          <Cloud
                            className="h-3 w-3 text-[#0071E3]"
                            aria-hidden="true"
                          />
                          <span>Synced</span>
                        </>
                      ) : (
                        <span>Local only</span>
                      )}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
