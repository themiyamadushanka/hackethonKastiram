'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Cloud,
  Droplets,
  HeartPulse,
  Save,
  Webhook,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { BLOOD_TYPES, type BloodType, type MedicalProfile } from '@/lib/types';
import { validateMedicalProfile } from '@/lib/escalation';

export default function ProfilePage() {
  const { session, profile, syncStatus, updateMedicalProfile, enterGuestMode } =
    useAuth();

  const [draft, setDraft] = useState<Partial<MedicalProfile>>({});
  const form: MedicalProfile = { ...profile, ...draft };
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof MedicalProfile, string>>
  >({});
  const [saving, setSaving] = useState(false);
  const [savedMode, setSavedMode] = useState<'cloud' | 'local' | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const updateField = <K extends keyof MedicalProfile>(
    key: K,
    value: MedicalProfile[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSavedMode(null);

    const validation = validateMedicalProfile(form);
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }
    setFieldErrors({});

    if (!session) {
      enterGuestMode(validation.sanitized.name);
    }

    setSaving(true);
    try {
      await updateMedicalProfile(validation.sanitized);
      setDraft({});
      setSavedMode(
        session?.mode === 'firebase' && session.emailVerified
          ? 'cloud'
          : 'local'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to save Medical ID.';
      setSubmitError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-8">
      <div className="rounded-3xl border border-white/80 bg-white/75 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:p-8">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/5 pb-6">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-600">
              <HeartPulse className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
                Medical ID &amp; Sync
              </h1>
              <p className="text-xs text-[#6E6E73]">
                Transmitted instantly during Stage 3 ER dispatch.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {savedMode === 'cloud' && (
              <span
                data-testid="sync-confirmation"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3.5 py-1.5 text-xs font-semibold text-emerald-800"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cloud Synced</span>
              </span>
            )}
            {savedMode === 'local' && (
              <span
                data-testid="sync-confirmation"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3.5 py-1.5 text-xs font-semibold text-emerald-800"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cloud Synced (Demo)</span>
              </span>
            )}
            {!savedMode && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-black/5 bg-white/60 px-3 py-1.5 text-xs font-medium text-[#6E6E73]">
                <Cloud className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                <span>{syncStatus === 'Synced' ? 'Firestore Ready' : 'Demo Sync'}</span>
              </span>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-name"
                className="mb-1.5 block text-xs font-semibold text-[#1D1D1F]"
              >
                Driver Name
              </label>
              <input
                id="profile-name"
                type="text"
                value={form.name}
                onChange={(e) => updateField('name', e.target.value)}
                placeholder="Alex Mercer"
                className="w-full rounded-2xl border border-black/10 bg-white/85 px-4 py-3 text-sm text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15"
              />
              {fieldErrors.name && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {fieldErrors.name}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="profile-blood"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]"
              >
                <Droplets className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                <span>Blood Type</span>
              </label>
              <select
                id="profile-blood"
                value={form.bloodType}
                onChange={(e) =>
                  updateField('bloodType', e.target.value as BloodType)
                }
                className="w-full rounded-2xl border border-black/10 bg-white/85 px-4 py-3 text-sm font-medium text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15"
              >
                {BLOOD_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </select>
              {fieldErrors.bloodType && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {fieldErrors.bloodType}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-allergies"
                className="mb-1.5 block text-xs font-semibold text-[#1D1D1F]"
              >
                Allergies
              </label>
              <input
                id="profile-allergies"
                type="text"
                value={form.allergies}
                onChange={(e) => updateField('allergies', e.target.value)}
                placeholder="Penicillin, Peanuts"
                className="w-full rounded-2xl border border-black/10 bg-white/85 px-4 py-3 text-sm text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15"
              />
              {fieldErrors.allergies && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {fieldErrors.allergies}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="profile-conditions"
                className="mb-1.5 block text-xs font-semibold text-[#1D1D1F]"
              >
                Conditions
              </label>
              <input
                id="profile-conditions"
                type="text"
                value={form.conditions}
                onChange={(e) => updateField('conditions', e.target.value)}
                placeholder="Asthma, Type 1 Diabetes"
                className="w-full rounded-2xl border border-black/10 bg-white/85 px-4 py-3 text-sm text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15"
              />
              {fieldErrors.conditions && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {fieldErrors.conditions}
                </p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-contact"
              className="mb-1.5 block text-xs font-semibold text-[#1D1D1F]"
            >
              Emergency Contact
            </label>
            <input
              id="profile-contact"
              type="text"
              value={form.emergencyContact}
              onChange={(e) => updateField('emergencyContact', e.target.value)}
              placeholder="Sarah Mercer • +1 (415) 555-0194"
              className="w-full rounded-2xl border border-black/10 bg-white/85 px-4 py-3 text-sm text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15"
            />
            {fieldErrors.emergencyContact && (
              <p className="mt-1 text-xs font-medium text-red-600">
                {fieldErrors.emergencyContact}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="profile-webhook"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]"
            >
              <Webhook className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
              <span>Dispatch Webhook URL (Optional)</span>
            </label>
            <input
              id="profile-webhook"
              type="url"
              value={form.webhookUrl}
              onChange={(e) => updateField('webhookUrl', e.target.value)}
              placeholder="https://n8n.yourdomain.com/webhook/pulseshield"
              className="w-full rounded-2xl border border-black/10 bg-white/85 px-4 py-3 font-mono text-xs text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15 sm:text-sm"
            />
            {fieldErrors.webhookUrl && (
              <p className="mt-1 text-xs font-medium text-red-600">
                {fieldErrors.webhookUrl}
              </p>
            )}
          </div>

          {submitError && (
            <p
              role="alert"
              className="rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700"
            >
              {submitError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Link
              href="/hud"
              className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white/75 px-5 py-2.5 text-sm font-medium text-[#1D1D1F] transition-all hover:bg-white"
            >
              <span>Return to HUD</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-full bg-[#0071E3] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED] disabled:opacity-60"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Syncing...' : 'Save Medical ID'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
