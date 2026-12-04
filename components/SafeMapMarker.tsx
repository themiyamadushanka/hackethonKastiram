'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  AdvancedMarker,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type { GpsCoordinates } from '@/lib/types';

export type MarkerCapabilityMode = 'checking' | 'advanced' | 'overlay';

/**
 * Tracks whether the active Google Map instance has Advanced Markers enabled
 * (`map.getMapCapabilities().isAdvancedMarkersAvailable`).
 *
 * When a Map ID (e.g. DEMO_MAP_ID or a Cloud Map ID) loads normally, this resolves to
 * `'advanced'` so standard `<AdvancedMarker>` elements render. If Google Maps fails to
 * fetch the Map ID configuration (network blip, ad-blocker, or key/Map ID issue), this
 * falls back to `'overlay'` so markers render via `google.maps.OverlayView` without
 * throwing "The map is initialized without a valid Map ID" errors.
 */
export function useAdvancedMarkerCapability(
  fallbackDelayMs = 1500
): MarkerCapabilityMode {
  const map = useMap();
  const [mode, setMode] = useState<MarkerCapabilityMode>('checking');

  useEffect(() => {
    if (!map) return;
    let active = true;

    const isAvailable = (): boolean =>
      typeof map.getMapCapabilities === 'function' &&
      Boolean(map.getMapCapabilities()?.isAdvancedMarkersAvailable);

    if (isAvailable()) {
      queueMicrotask(() => {
        if (active) setMode('advanced');
      });
      return () => {
        active = false;
      };
    }

    const listener = map.addListener('mapcapabilities_changed', () => {
      if (active && isAvailable()) {
        setMode('advanced');
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (!active) return;
      setMode(isAvailable() ? 'advanced' : 'overlay');
    }, fallbackDelayMs);

    return () => {
      active = false;
      window.clearTimeout(fallbackTimer);
      listener?.remove();
    };
  }, [map, fallbackDelayMs]);

  return mode;
}

/**
 * Fallback HTML marker rendered through `google.maps.OverlayView` (non-deprecated core API)
 * ONLY when `isAdvancedMarkersAvailable` is false (e.g. Map ID config could not be fetched).
 */
function OverlayFallbackMarker({
  position,
  title,
  zIndex,
  onClick,
  children,
}: {
  position: GpsCoordinates;
  title?: string;
  zIndex?: number;
  onClick?: () => void;
  children: ReactNode;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);

  const lat = position.lat;
  const lng = position.lng;

  useEffect(() => {
    if (!map || !mapsLib || !coreLib) return;
    const OverlayViewCtor = (
      mapsLib as unknown as {
        OverlayView?: typeof google.maps.OverlayView;
      }
    ).OverlayView;
    const LatLngCtor = (
      coreLib as unknown as {
        LatLng?: typeof google.maps.LatLng;
      }
    ).LatLng;
    if (!OverlayViewCtor || !LatLngCtor) return;

    const div = document.createElement('div');
    div.style.position = 'absolute';
    div.style.transform = 'translate(-50%, -100%)';
    div.style.pointerEvents = 'auto';
    if (typeof zIndex === 'number') {
      div.style.zIndex = String(zIndex);
    }

    class HtmlOverlay extends OverlayViewCtor {
      onAdd() {
        const panes = this.getPanes();
        panes?.overlayMouseTarget.appendChild(div);
      }

      draw() {
        const projection = this.getProjection();
        if (!projection) return;
        const point = projection.fromLatLngToDivPixel(new LatLngCtor!(lat, lng));
        if (!point) return;
        div.style.left = `${point.x}px`;
        div.style.top = `${point.y}px`;
      }

      onRemove() {
        if (div.parentElement) {
          div.parentElement.removeChild(div);
        }
      }
    }

    const overlay = new HtmlOverlay();
    overlay.setMap(map);
    queueMicrotask(() => setContainerEl(div));

    return () => {
      overlay.setMap(null);
      setContainerEl(null);
    };
  }, [map, mapsLib, coreLib, lat, lng, zIndex]);

  if (!containerEl) return null;

  return createPortal(
    <div
      role={onClick ? 'button' : 'img'}
      aria-label={title}
      title={title}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={onClick ? 'cursor-pointer' : undefined}
    >
      {children}
    </div>,
    containerEl
  );
}

export interface SafeMapMarkerProps {
  position: GpsCoordinates;
  title?: string;
  zIndex?: number;
  onClick?: () => void;
  capabilityMode: MarkerCapabilityMode;
  children: ReactNode;
  fallbackContent?: ReactNode;
}

/**
 * Renders an official `<AdvancedMarker>` whenever the active Map ID has initialized
 * Advanced Markers (`capabilityMode === 'advanced'`), and seamlessly falls back to a
 * non-deprecated `OverlayView` marker if Map ID config fetching fails (`capabilityMode === 'overlay'`).
 */
export function SafeMapMarker({
  position,
  title,
  zIndex,
  onClick,
  capabilityMode,
  children,
  fallbackContent,
}: SafeMapMarkerProps) {
  if (capabilityMode === 'advanced') {
    return (
      <AdvancedMarker
        position={position}
        title={title}
        zIndex={zIndex}
        onClick={onClick}
      >
        {children}
      </AdvancedMarker>
    );
  }

  if (capabilityMode === 'overlay') {
    return (
      <OverlayFallbackMarker
        position={position}
        title={title}
        zIndex={zIndex}
        onClick={onClick}
      >
        {fallbackContent ?? children}
      </OverlayFallbackMarker>
    );
  }

  // While mapConfigs:batchGet is resolving for the first few milliseconds, defer mounting
  // AdvancedMarker so Google Maps never logs "initialized without a valid Map ID".
  return null;
}
