"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Map, Marker, ZoomControl } from "pigeon-maps";

// Free OpenStreetMap tiles — no API key, no billing required.
const osmProvider = (x, y, z) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

export default function MapPicker({ value, onChange, onAddress, height = 320 }) {
  const defaultCenter = useMemo(() => [41.7151, 44.8271], []); // Tbilisi
  const [view, setView] = useState({ center: defaultCenter, zoom: 13 });
  // Remounting the map is the reliable way to jump it to a new location;
  // pigeon-maps ignores large programmatic centre changes in controlled mode.
  const [mapKey, setMapKey] = useState(0);
  const [isLocating, setIsLocating] = useState(false);
  // Set when the pin change originated from this component (map click), so we
  // don't yank the map out from under the user.
  const skipRecenterRef = useRef(false);
  const watchIdRef = useRef(null);
  const watchUpdatesRef = useRef(0);
  const locateTimeoutRef = useRef(null);

  // Map pin -> street address (reverse geocoding via Nominatim)
  const reverseGeocode = useCallback(
    async (lat, lng) => {
      try {
        const r = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
          { headers: { Accept: "application/json" } }
        );
        const d = await r.json();
        const label = d?.display_name || "";
        if (label) onAddress?.(label);
      } catch {
        // ignore geocoding errors
      }
    },
    [onAddress]
  );

  const applyLocation = useCallback(
    (lat, lng, { recenter }) => {
      skipRecenterRef.current = !recenter;
      onChange?.({ lat, lng });
      reverseGeocode(lat, lng);
    },
    [onChange, reverseGeocode]
  );

  // A pin set from outside (address typed -> forward geocode) recentres the map.
  useEffect(() => {
    if (value?.lat == null || value?.lng == null) return;
    if (skipRecenterRef.current) {
      skipRecenterRef.current = false;
      return; // came from a map click; leave the viewport alone
    }
    setView({ center: [value.lat, value.lng], zoom: 16 });
    setMapKey((k) => k + 1);
  }, [value?.lat, value?.lng]);

  const stopWatching = useCallback(() => {
    if (watchIdRef.current != null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    watchUpdatesRef.current = 0;
    if (locateTimeoutRef.current != null) {
      clearTimeout(locateTimeoutRef.current);
      locateTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => () => stopWatching(), [stopWatching]);

  function locateUser() {
    if (!navigator?.geolocation) return;
    setIsLocating(true);
    stopWatching();
    const desiredAccuracyMeters = 25;
    const maxUpdates = 8;
    locateTimeoutRef.current = setTimeout(() => {
      stopWatching();
      setIsLocating(false);
    }, 12000);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        watchUpdatesRef.current += 1;
        const { latitude, longitude, accuracy } = pos.coords;
        applyLocation(latitude, longitude, { recenter: true });
        if ((accuracy && accuracy <= desiredAccuracyMeters) || watchUpdatesRef.current >= maxUpdates) {
          stopWatching();
          setIsLocating(false);
        }
      },
      () => {
        stopWatching();
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }

  return (
    <div
      style={{ height }}
      className="w-full rounded overflow-hidden border border-black/10 relative"
    >
      <button
        type="button"
        onClick={locateUser}
        disabled={isLocating}
        className="absolute top-2 left-2 z-10 btn-secondary px-3 py-1.5 rounded-lg text-sm bg-white/90"
      >
        {isLocating ? "Locating..." : "Use my location"}
      </button>
      <Map
        key={mapKey}
        provider={osmProvider}
        dprs={[1, 2]}
        defaultWidth={600}
        defaultHeight={typeof height === "number" ? height : 320}
        defaultCenter={view.center}
        defaultZoom={view.zoom}
        onClick={({ latLng }) => applyLocation(latLng[0], latLng[1], { recenter: false })}
        attribution={
          <span>
            ©{" "}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap
            </a>
          </span>
        }
      >
        <ZoomControl />
        {value?.lat != null && value?.lng != null ? (
          <Marker width={44} color="#ef4444" anchor={[value.lat, value.lng]} />
        ) : null}
      </Map>
    </div>
  );
}
