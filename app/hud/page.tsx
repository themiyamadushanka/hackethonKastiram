import { DriverHud } from '@/components/DriverHud';

export const dynamic = 'force-dynamic';

export default function HudPage() {
  const mapsApiKey =
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    '';
  const mapId =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID ||
    process.env.GOOGLE_MAPS_MAP_ID ||
    'DEMO_MAP_ID';

  return <DriverHud mapsApiKey={mapsApiKey} mapId={mapId} />;
}
