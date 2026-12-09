'use client';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[#F5F5F7] px-4 text-[#1D1D1F] antialiased">
        <div className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm text-[#6E6E73]">
            PulseShield encountered an unexpected error. Try reloading this view.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#0071E3] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0077ED]"
          >
            Try Again
          </button>
        </div>
      </body>
    </html>
  );
}
