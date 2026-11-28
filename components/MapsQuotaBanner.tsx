'use client';

import { useEffect, useState } from 'react';

const GMP_QUOTA_EVENT = 'gmp-quota-exceeded';
let globalListenersRegistered = false;

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

function registerTier1QuotaListeners(): void {
  if (typeof window === 'undefined' || globalListenersRegistered) return;
  globalListenersRegistered = true;

  const prevAuthFailure = window.gm_authFailure;
  window.gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent(GMP_QUOTA_EVENT));
    if (typeof prevAuthFailure === 'function') {
      prevAuthFailure();
    }
  };

  const origError = console.error;
  console.error = (...args: unknown[]) => {
    origError.apply(console, args);
    const msg = args.map((arg) => String(arg)).join(' ');
    if (
      msg.includes('OverQuotaMapError') ||
      msg.includes('QuotaExceededError')
    ) {
      window.dispatchEvent(new CustomEvent(GMP_QUOTA_EVENT));
    }
  };
}

/**
 * Tier 2 quota error detector for async Maps JS SDK / Places / Routes calls.
 * Triggers the quota banner strictly on quota exhaustion errors (never on 0 results or generic network errors).
 */
export function reportMapsQuotaError(err: unknown): boolean {
  if (!err) return false;
  const record =
    typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const status = record?.status ?? record?.code;
  const message =
    err instanceof Error
      ? err.message
      : typeof record?.message === 'string'
        ? record.message
        : String(err);

  const isQuotaError =
    status === 429 ||
    status === 'RESOURCE_EXHAUSTED' ||
    status === 'OVER_QUERY_LIMIT' ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.includes('OVER_QUERY_LIMIT') ||
    message.includes('OverQuotaMapError') ||
    message.includes('QuotaExceededError') ||
    message.includes('429');

  if (isQuotaError && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(GMP_QUOTA_EVENT));
    return true;
  }
  return false;
}

if (typeof window !== 'undefined') {
  registerTier1QuotaListeners();
}

export function MapsQuotaBanner() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    registerTier1QuotaListeners();
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener(GMP_QUOTA_EVENT, handleQuota);
    return () => {
      window.removeEventListener(GMP_QUOTA_EVENT, handleQuota);
    };
  }, []);

  if (!quotaExceeded) return null;

  return (
    <div
      role="status"
      className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm"
    >
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-amber-950 underline hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  );
}
