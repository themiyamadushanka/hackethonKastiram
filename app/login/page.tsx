'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRight,
  LogOut,
  Mail,
  ShieldPlus,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';

export default function LoginPage() {
  const router = useRouter();
  const {
    session,
    syncStatus,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    enterGuestMode,
    signOut,
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleAuthLockRef = useRef(false);

  const handleGoogleAuth = async () => {
    if (googleAuthLockRef.current || busy) return;
    googleAuthLockRef.current = true;
    setError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      router.push('/hud');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google sign-in failed.';
      setError(msg);
    } finally {
      googleAuthLockRef.current = false;
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError('Enter your driver name.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(name, email, password);
      }
      router.push('/hud');
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Authentication failed.';
      if (raw.includes('auth/operation-not-allowed')) {
        setError(
          'Email/Password auth is not yet enabled in Firebase Console. Use Continue with Google or Guest Driver Mode.'
        );
      } else if (raw.includes('auth/invalid-credential')) {
        setError('Invalid email or password.');
      } else {
        setError(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGuestMode = () => {
    enterGuestMode();
    router.push('/hud');
  };

  if (session) {
    return (
      <div className="mx-auto max-w-md px-4 py-14">
        <div className="rounded-3xl border border-white/80 bg-white/75 p-8 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071E3] text-white shadow-sm">
              <ShieldPlus className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold tracking-tight text-[#1D1D1F]">
                {session.name}
              </h1>
              <p className="truncate text-xs text-[#6E6E73]">
                {session.email || 'Guest Driver Mode'} · {syncStatus}
              </p>
            </div>
          </div>

          <div className="mt-7 flex flex-col gap-3">
            <Link
              href="/hud"
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#0071E3] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED]"
            >
              <span>Open Driver HUD</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <Link
              href="/profile"
              className="inline-flex w-full items-center justify-center rounded-full border border-black/10 bg-white/75 px-6 py-3 text-sm font-medium text-[#1D1D1F] transition-all hover:bg-white"
            >
              Manage Medical ID
            </Link>

            <button
              type="button"
              onClick={() => signOut()}
              className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-medium text-[#6E6E73] transition-colors hover:bg-black/5 hover:text-[#1D1D1F]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-10 sm:py-14">
      <div className="rounded-3xl border border-white/80 bg-white/75 p-7 shadow-[0_8px_32px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:p-8">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071E3] text-white shadow-md shadow-blue-500/25">
            <ShieldPlus className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
            Driver Sign In
          </h1>
          <p className="mt-1 text-sm text-[#6E6E73]">
            Sync Medical ID &amp; live ER alerts.
          </p>
        </div>

        {/* 1-Click Guest Driver Mode & Google Auth */}
        <div className="mt-6 space-y-3">
          <button
            type="button"
            onClick={handleGoogleAuth}
            disabled={busy}
            className="flex w-full items-center justify-center gap-2.5 rounded-full border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-[#1D1D1F] shadow-sm transition-all hover:bg-white/95 disabled:opacity-60"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.09A12 12 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.29A7.18 7.18 0 0 1 4.9 12c0-.79.14-1.57.38-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.84 3.6-4.95 6.72-4.95z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <button
            type="button"
            onClick={handleGuestMode}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#0071E3] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED]"
          >
            <UserCheck className="h-4 w-4" aria-hidden="true" />
            <span>Guest Driver Mode</span>
          </button>
        </div>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-black/10" />
          <span className="text-xs font-medium text-[#6E6E73]">
            or email
          </span>
          <div className="h-px flex-1 bg-black/10" />
        </div>

        {/* Segmented Mode Switcher */}
        <div className="grid grid-cols-2 rounded-full border border-black/5 bg-black/[0.04] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
            }}
            className={`rounded-full py-1.5 text-xs font-semibold transition-all ${
              mode === 'signin'
                ? 'bg-white text-[#1D1D1F] shadow-sm'
                : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`rounded-full py-1.5 text-xs font-semibold transition-all ${
              mode === 'signup'
                ? 'bg-white text-[#1D1D1F] shadow-sm'
                : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleEmailSubmit} className="mt-5 space-y-3.5" noValidate>
          {mode === 'signup' && (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1 block text-xs font-medium text-[#6E6E73]"
              >
                Driver Name
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Mercer"
                className="w-full rounded-2xl border border-black/10 bg-white/80 px-4 py-2.5 text-sm text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1 block text-xs font-medium text-[#6E6E73]"
            >
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="driver@pulseshield.io"
              className="w-full rounded-2xl border border-black/10 bg-white/80 px-4 py-2.5 text-sm text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1 block text-xs font-medium text-[#6E6E73]"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={
                mode === 'signin' ? 'current-password' : 'new-password'
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-2xl border border-black/10 bg-white/80 px-4 py-2.5 text-sm text-[#1D1D1F] outline-none transition-all focus:border-[#0071E3] focus:ring-4 focus:ring-[#0071E3]/15"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-2xl border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-black/10 bg-[#1D1D1F] px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-[#1D1D1F]/90 disabled:opacity-60"
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            <span>
              {busy
                ? 'Authenticating...'
                : mode === 'signin'
                  ? 'Sign In with Email'
                  : 'Create Driver Account'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
