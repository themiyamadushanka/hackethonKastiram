import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { AmbientBackdrop } from '@/components/AmbientBackdrop';
import { AuthProvider } from '@/components/AuthProvider';
import { ActiveEmergencyProvider } from '@/components/ActiveEmergencyProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { MapsQuotaBanner } from '@/components/MapsQuotaBanner';
import { Navbar } from '@/components/Navbar';
import { ReturnToAmbulanceBar } from '@/components/ReturnToAmbulanceBar';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'PulseShield — Autonomous In-Car Safety OS',
  description:
    'Autonomous in-car driver medical monitoring and zero-second emergency response OS with real-time vision tracking, voice verification, AI ER triage, and Firebase hospital sync.',
  openGraph: {
    title: 'PulseShield — Autonomous In-Car Safety OS',
    description:
      'Real-time vision, voice & hospital sync for every drive.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'PulseShield — Autonomous In-Car Safety OS',
    description:
      'Real-time vision, voice & hospital sync for every drive.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className={`${plusJakartaSans.className} min-h-screen bg-[#F5F5F7] text-[#1D1D1F] antialiased selection:bg-[#0071E3]/15 selection:text-[#0071E3]`}
      >
        <AmbientBackdrop />
        <ErrorBoundary>
          <AuthProvider>
            <ActiveEmergencyProvider>
              <div className="relative flex min-h-screen flex-col">
                <MapsQuotaBanner />
                <Navbar />
                <ReturnToAmbulanceBar />
                <main className="flex-1 pb-24 md:pb-8">{children}</main>
              </div>
            </ActiveEmergencyProvider>
          </AuthProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
