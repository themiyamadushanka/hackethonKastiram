import { DriverHud } from '@/components/DriverHud';

export const dynamic = 'force-dynamic';

export default function HudPage() {
  const mapsApiKey =
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    '';

  return <DriverHud mapsApiKey={mapsApiKey} />;
}
