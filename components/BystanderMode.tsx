'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Ambulance,
  CheckCircle2,
  Clock,
  Droplets,
  ExternalLink,
  Flag,
  History,
  Lock,
  MapPin,
  PhoneCall,
  Radio,
  RotateCcw,
  ShieldAlert,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  AmbulanceProgressStatus,
  EmergencyRecord,
  LiveAmbulanceData,
  NearestHospital,
  PatientDispatchProgress,
} from '@/lib/types';
import {
  formatProgressLabel,
  normalizeProgressStatus,
  type AmbulanceTelemetry,
  type CancellationLockState,
  type EmergencyMapVisibility,
} from '@/lib/ambulance';

interface BystanderModeProps {
  emergency: EmergencyRecord;
  nearestHospital: NearestHospital | null;
  liveAmbulance?: LiveAmbulanceData | null;
  patientProgress?: PatientDispatchProgress | null;
  ambulanceTelemetry?: AmbulanceTelemetry | null;
  cancelLock: CancellationLockState;
  mapVisibility: EmergencyMapVisibility;
  triageError: string | null;
  webhookDispatched: boolean;
  isDemoMode: boolean;
  routeMapSlot?: ReactNode;
  onPlayVoiceFirstAid: () => void;
  onSimulateErDispatch: () => void;
  onSimulateEndTrip?: () => void;
  onResolve: () => void;
}

export function BystanderMode({
  emergency,
  nearestHospital,
  liveAmbulance,
  patientProgress,
  ambulanceTelemetry,
  cancelLock,
  mapVisibility,
  triageError,
  webhookDispatched,
  isDemoMode,
  routeMapSlot,
  onPlayVoiceFirstAid,
  onSimulateErDispatch,
  onSimulateEndTrip,
  onResolve,
}: BystanderModeProps) {
  const isDispatched =
    emergency.status === 'DISPATCHED' || mapVisibility === 'completed';
  const progressStatus: AmbulanceProgressStatus | null =
    mapVisibility === 'completed'
      ? 'COMPLETED'
      : isDispatched
        ? patientProgress?.status ??
          normalizeProgressStatus(liveAmbulance?.status) ??
          'DISPATCHED'
        : null;
  const activeUnit =
    liveAmbulance?.unitNumber ||
    patientProgress?.unitNumber ||
    emergency.assignedAmbulanceId ||
    null;
  const activeDriver =
    liveAmbulance?.driverName || patientProgress?.driverName || null;
  const liveEtaLabel =
    ambulanceTelemetry?.etaLabel ||
    patientProgress?.hospitalEta ||
    emergency.hospitalEta ||
    (nearestHospital ? `${nearestHospital.etaMinutes} min` : 'En Route');

  const dispatchHeadline =
    mapVisibility === 'completed'
      ? `Trip Completed${activeUnit ? ` • ${activeUnit}` : ''}`
      : mapVisibility === 'waiting'
        ? 'Alert Sent — Waiting for Ambulance'
        : progressStatus === 'ARRIVED'
          ? `Ambulance Arrived${activeUnit ? ` • ${activeUnit}` : ''}`
          : `Ambulance ${progressStatus ? formatProgressLabel(progressStatus) : 'Dispatched'} • ETA ${liveEtaLabel}`;

  const briefLines = emergency.triageBrief
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <section
      aria-label="Bystander First-Aid Mode"
      className="space-y-6"
    >
      {/* Top Emergency Glass Status Banner */}
      <div
        className={`rounded-3xl p-6 backdrop-blur-2xl ${
          isDispatched
            ? 'border border-emerald-400/50 bg-emerald-500/15 shadow-[0_12px_40px_rgba(16,185,129,0.16)]'
            : 'border border-red-400/50 bg-red-500/15 shadow-[0_12px_40px_rgba(239,68,68,0.18)]'
        }`}
      >
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="flex items-center gap-4">
            <div
              className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white shadow-md ${
                isDispatched ? 'bg-emerald-600' : 'bg-red-600'
              }`}
            >
              {mapVisibility === 'completed' ? (
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              ) : isDispatched ? (
                <Ambulance className="h-7 w-7" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-7 w-7" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-[#1D1D1F]/70">
                Bystander First-Aid Mode
              </p>
              <h1
                data-testid="dispatch-status-badge"
                className="text-2xl font-bold tracking-tight text-[#1D1D1F] sm:text-3xl"
              >
                {dispatchHeadline}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onPlayVoiceFirstAid}
              className="inline-flex items-center gap-2 rounded-full bg-[#0071E3] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED] whitespace-nowrap"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              <span>Play Voice First-Aid</span>
            </button>

            {isDemoMode && mapVisibility === 'waiting' && (
              <button
                type="button"
                onClick={onSimulateErDispatch}
                className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/80 px-4 py-3 text-sm font-medium text-[#1D1D1F] backdrop-blur-md transition-all hover:bg-white whitespace-nowrap"
              >
                <Radio className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>Simulate ER Dispatch</span>
              </button>
            )}

            {isDemoMode && cancelLock.locked && onSimulateEndTrip && (
              <button
                type="button"
                onClick={onSimulateEndTrip}
                className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-600/25 transition-all hover:bg-emerald-700 whitespace-nowrap"
              >
                <Flag className="h-4 w-4" aria-hidden="true" />
                <span>Simulate End Trip</span>
              </button>
            )}

            <button
              type="button"
              onClick={onResolve}
              disabled={cancelLock.locked}
              data-testid="emergency-cancel-reset-btn"
              title={cancelLock.lockReason ?? cancelLock.actionLabel}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-medium backdrop-blur-md transition-all whitespace-nowrap ${
                cancelLock.locked
                  ? 'cursor-not-allowed border border-amber-500/40 bg-amber-500/15 text-amber-950 opacity-85'
                  : cancelLock.isTripCompleted
                    ? 'bg-[#1D1D1F] text-white shadow-md hover:bg-black'
                    : 'border border-black/10 bg-white/75 text-[#1D1D1F] hover:bg-white'
              }`}
            >
              {cancelLock.locked ? (
                <Lock className="h-4 w-4 text-amber-700" aria-hidden="true" />
              ) : cancelLock.isTripCompleted ? (
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
              )}
              <span>{cancelLock.actionLabel}</span>
            </button>
          </div>
        </div>

        {/* Cancel Lock Explanation Banner when Ambulance is Very Near / Arrived */}
        {cancelLock.locked && cancelLock.lockReason && (
          <div
            role="status"
            data-testid="cancel-lock-notice"
            className="mt-4 flex items-center gap-2.5 rounded-2xl border border-amber-500/35 bg-white/75 px-4 py-2.5 text-xs font-semibold text-amber-950 backdrop-blur-md"
          >
            <Lock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>{cancelLock.lockReason}</span>
          </div>
        )}
      </div>

      {/* High-Contrast Medical ID + AI ER Triage Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Critical Medical Facts */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2">
          <div className="rounded-3xl border border-white/80 bg-white/80 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
            <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
              <Droplets className="h-4 w-4 text-red-600" aria-hidden="true" />
              <span>Blood Type</span>
            </div>
            <p className="mt-3 font-mono text-5xl font-bold tracking-tight text-red-600 tabular-nums">
              {emergency.medicalProfile.bloodType}
            </p>
            <p className="mt-2 text-sm font-medium text-[#1D1D1F]">
              {emergency.driverName}
            </p>
          </div>

          <div className="rounded-3xl border border-white/80 bg-white/80 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
            <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
              <AlertTriangle
                className="h-4 w-4 text-amber-600"
                aria-hidden="true"
              />
              <span>Critical Allergies</span>
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight text-[#1D1D1F]">
              {emergency.medicalProfile.allergies || 'None reported'}
            </p>
            <p className="mt-2 text-xs text-[#6E6E73]">
              Conditions: {emergency.medicalProfile.conditions || 'None reported'}
            </p>
          </div>

          <div className="rounded-3xl border border-white/80 bg-white/80 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
            <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
              <PhoneCall className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
              <span>Emergency Contact</span>
            </div>
            <p className="mt-3 text-xl font-semibold tracking-tight text-[#1D1D1F]">
              {emergency.medicalProfile.emergencyContact || 'Not configured'}
            </p>
            <p className="mt-2 text-xs text-[#6E6E73]">
              {webhookDispatched
                ? 'Webhook alert delivered'
                : 'Synced to emergency feed'}
            </p>
          </div>

          <div className="rounded-3xl border border-white/80 bg-white/80 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
            {isDispatched && activeUnit ? (
              <>
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#6E6E73]">
                  <span className="inline-flex items-center gap-2">
                    <Ambulance
                      className="h-4 w-4 text-emerald-600"
                      aria-hidden="true"
                    />
                    <span>Assigned Ambulance</span>
                  </span>
                  <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {progressStatus ? formatProgressLabel(progressStatus) : 'Live'}
                  </span>
                </div>
                <p className="mt-3 text-xl font-semibold tracking-tight text-[#1D1D1F]">
                  {activeUnit}
                  {activeDriver ? ` · ${activeDriver}` : ''}
                </p>
                <p className="mt-1 text-xs font-medium text-emerald-700">
                  {mapVisibility === 'completed'
                    ? 'Trip ended by ambulance driver'
                    : ambulanceTelemetry?.distanceKm !== null &&
                        ambulanceTelemetry?.distanceKm !== undefined
                      ? `${ambulanceTelemetry.distanceKm} km away · ETA ${liveEtaLabel}`
                      : `Live ETA: ${liveEtaLabel}`}
                </p>
                <p className="mt-2 font-mono text-xs text-[#6E6E73] tabular-nums">
                  SOS: {emergency.gps.lat.toFixed(4)}, {emergency.gps.lng.toFixed(4)}
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#6E6E73]">
                  <span className="inline-flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                    <span>Nearest Hospital &amp; GPS</span>
                  </span>
                  {nearestHospital?.googleMapsUri && (
                    <a
                      href={nearestHospital.googleMapsUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0071E3] hover:underline"
                    >
                      <span>Route</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
                <p className="mt-3 text-xl font-semibold tracking-tight text-[#1D1D1F]">
                  {nearestHospital ? nearestHospital.name : 'GPS Coordinates Active'}
                </p>
                {nearestHospital?.address && (
                  <p className="mt-1 truncate text-xs text-[#6E6E73]">
                    {nearestHospital.address}
                  </p>
                )}
                <p className="mt-2 font-mono text-xs text-[#6E6E73] tabular-nums">
                  {emergency.gps.lat.toFixed(4)}, {emergency.gps.lng.toFixed(4)}
                  {nearestHospital
                    ? ` · ${nearestHospital.distanceKm} km road (${nearestHospital.etaMinutes} min)`
                    : ''}
                </p>
              </>
            )}
          </div>
        </div>

        {/* Right Column: AI ER Triage Brief + Cabin Snapshot */}
        <div className="flex flex-col gap-4">
          <div className="flex-1 rounded-3xl border border-white/80 bg-white/80 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">
                ER Triage Brief
              </h2>
              <span className="text-xs font-medium text-[#6E6E73]">
                Incident #{emergency.id.slice(-6)}
              </span>
            </div>

            {triageError && (
              <p className="mt-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800">
                {triageError}
              </p>
            )}

            <ul className="mt-4 space-y-2.5 text-sm text-[#1D1D1F]">
              {briefLines.map((line, index) => (
                <li
                  key={index}
                  className={
                    index === 0 && !line.startsWith('•')
                      ? 'font-semibold text-[#1D1D1F]'
                      : 'leading-snug text-[#1D1D1F]/90'
                  }
                >
                  {line}
                </li>
              ))}
            </ul>
          </div>

          {emergency.snapshotBase64 && (
            <div className="overflow-hidden rounded-3xl border border-white/80 bg-white/70 p-3 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
              <p className="mb-2 px-1 text-xs font-medium text-[#6E6E73]">
                Cabin Snapshot Transmitted
              </p>
              <img
                src={emergency.snapshotBase64}
                alt="Driver cabin snapshot captured at emergency dispatch"
                className="h-36 w-full rounded-2xl object-cover"
              />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Dispatch Stage Panel: Waiting Card -> Live Ambulance Map -> Trip Completed Card */}
      {mapVisibility === 'waiting' && (
        <section
          aria-label="Waiting for Ambulance Allocation"
          data-testid="waiting-ambulance-card"
          className="rounded-3xl border border-white/80 bg-white/75 p-8 text-center shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#0071E3]/10 text-[#0071E3]">
            <Clock className="h-8 w-8 animate-pulse" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-xl font-semibold tracking-tight text-[#1D1D1F]">
            Waiting for Ambulance Driver Allocation
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-[#6E6E73]">
            Your SOS alert and live GPS coordinates (
            <span className="font-mono tabular-nums text-[#1D1D1F]">
              {emergency.gps.lat.toFixed(4)}, {emergency.gps.lng.toFixed(4)}
            </span>
            ) have been transmitted to ER Dispatch. Live ambulance tracking will
            open automatically as soon as an ambulance driver is allocated.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {isDemoMode && (
              <button
                type="button"
                onClick={onSimulateErDispatch}
                className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-600/25 transition-all hover:bg-emerald-700"
              >
                <Radio className="h-4 w-4" aria-hidden="true" />
                <span>Simulate ER Dispatch</span>
              </button>
            )}
            <Link
              href="/activities"
              className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/85 px-5 py-2.5 text-sm font-medium text-[#1D1D1F] transition-all hover:bg-white"
            >
              <History className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
              <span>View Activities</span>
            </Link>
          </div>
        </section>
      )}

      {mapVisibility === 'live_map' && routeMapSlot}

      {mapVisibility === 'completed' && (
        <section
          aria-label="Trip Completed"
          data-testid="trip-completed-card"
          className="rounded-3xl border border-emerald-400/40 bg-white/80 p-8 text-center shadow-[0_8px_32px_rgba(16,185,129,0.1)] backdrop-blur-2xl"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-500/15 text-emerald-700">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-xl font-semibold tracking-tight text-[#1D1D1F]">
            Ambulance Trip Completed
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-[#6E6E73]">
            {activeUnit
              ? `Unit ${activeUnit}${activeDriver ? ` (${activeDriver})` : ''} has ended the emergency trip.`
              : 'The ambulance driver has ended the emergency trip.'}{' '}
            This dispatch has been saved in your <strong>Activities</strong> log.
            You can now reset and return to Live HUD monitoring.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onResolve}
              className="inline-flex items-center gap-2 rounded-full bg-[#0071E3] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset to HUD</span>
            </button>
            <Link
              href="/activities"
              className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/85 px-5 py-3 text-sm font-medium text-[#1D1D1F] transition-all hover:bg-white"
            >
              <History className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
              <span>View Activities</span>
            </Link>
          </div>
        </section>
      )}
    </section>
  );
}
