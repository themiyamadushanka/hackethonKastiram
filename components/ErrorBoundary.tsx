'use client';

import React from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let display = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed.error) {
        display = `${parsed.error}${parsed.path ? ` (${parsed.operationType} ${parsed.path})` : ''}`;
      }
    } catch {
      // Plain error string
    }
    return { hasError: true, message: display };
  }

  componentDidCatch(error: Error) {
    console.error('PulseShield ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto mt-20 max-w-lg px-4">
          <div className="rounded-3xl border border-red-400/40 bg-white/80 p-8 text-center shadow-[0_12px_40px_rgba(239,68,68,0.12)] backdrop-blur-2xl">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-600">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-[#1D1D1F]">
              Safety System Recovery
            </h2>
            <p className="mt-2 text-sm text-[#6E6E73]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#0071E3] px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-blue-500/25 transition-all hover:bg-[#0077ED]"
            >
              <RotateCcw className="h-4 w-4" />
              Resume PulseShield
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
