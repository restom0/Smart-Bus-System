import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, useMap } from "react-leaflet";

export interface MapStation {
  id: number;
  name: string;
  lat: number;
  lng: number;
}

export interface MapVehicle {
  plate: string;
  lat: number;
  lng: number;
  stale?: boolean;
}

export interface TransitMapProps {
  /** Every active station (grey markers, FR-01). */
  stations?: MapStation[];
  /** Stops of the selected route direction (blue ring). */
  routeStops?: MapStation[];
  /** Road geometry of the selected direction. */
  path?: [number, number][];
  vehicles?: MapVehicle[];
  selectedStationId?: number | null;
  onSelectStation?: (id: number) => void;
  onSelectVehicle?: (plate: string) => void;
  label: string;
}

const HCMC: [number, number] = [10.7769, 106.7009];
const COLORS = { primary: "#0b5fa5", muted: "#4e5d6c", accent: "#f2a33a", ink: "#0f1e2e" };

// Light gray canvas without an API key, close to the map of the design. VITE_MAP_TILE_URL switches provider
// (for example https://tile.openstreetmap.org/{z}/{x}/{y}.png); the label overlay is then left out.
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
const CUSTOM_TILES = import.meta.env.VITE_MAP_TILE_URL as string | undefined;
const TILE_URL = CUSTOM_TILES || `${ESRI}/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`;
const LABEL_URL = CUSTOM_TILES ? null : `${ESRI}/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`;
const TILE_ATTRIBUTION = (import.meta.env.VITE_MAP_TILE_ATTRIBUTION as string | undefined)
  || 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** Leaflet map with the legend of the design: route stops, other stops, selected stop. */
export function TransitMapView(props: TransitMapProps) {
  // BR-07: base map tiles that fail to load are reported; stations, routes and vehicles are drawn regardless.
  const [tilesFailed, setTilesFailed] = useState(false);
  const tileEvents = useMemo(() => ({
    loading: () => setTilesFailed(false),
    tileerror: () => setTilesFailed(true),
  }), []);
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", minHeight: 280 }}>
      <MapContainer center={HCMC} zoom={13} preferCanvas zoomControl scrollWheelZoom
        style={{ width: "100%", height: "100%", background: "#e9eef2" }} aria-label={props.label}>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxNativeZoom={CUSTOM_TILES ? 19 : 16} maxZoom={19}
          eventHandlers={tileEvents} />
        {LABEL_URL && <TileLayer url={LABEL_URL} maxNativeZoom={16} maxZoom={19} />}
        <Layers {...props} />
      </MapContainer>
      {tilesFailed && (
        <div role="status" style={{ position: "absolute", top: 12, left: 56, right: 12, zIndex: 400, padding: "8px 12px",
          borderRadius: 10, background: "#fff", boxShadow: "var(--shadow-1)", fontSize: 13 }}>
          Không tải được nền bản đồ. Trạm, lộ trình và xe vẫn hiển thị.
        </div>
      )}
      <Legend />
    </div>
  );
}

function Layers({ stations, routeStops, path, vehicles, selectedStationId, onSelectStation, onSelectVehicle }: TransitMapProps) {
  const map = useMap();
  const renderer = useMemo(() => L.canvas({ padding: 0.5 }), []);
  // Latest click handlers, so a page passing a new function does not rebuild thousands of markers.
  const handlers = useRef({ onSelectStation, onSelectVehicle });
  useEffect(() => {
    handlers.current = { onSelectStation, onSelectVehicle };
  });

  // Leaflet measures its container once. Follow later size changes (hidden tab, rotation, lazy layout) and
  // run a view change requested while the container had no size, which would otherwise zoom to the maximum.
  const pendingView = useRef<(() => void) | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      const size = map.getSize();
      if (pendingView.current && size.x > 0 && size.y > 0) {
        const view = pendingView.current;
        pendingView.current = null;
        view();
      }
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  const showWhenSized = useCallback((view: () => void) => {
    const size = map.getSize();
    if (size.x > 0 && size.y > 0) view();
    else pendingView.current = view;
  }, [map]);

  useEffect(() => {
    if (!stations?.length) return;
    const routeIds = new Set(routeStops?.map((s) => s.id));
    const layer = L.layerGroup();
    for (const station of stations) {
      if (routeIds.has(station.id) || station.id === selectedStationId) continue;
      L.circleMarker([station.lat, station.lng], {
        renderer, radius: 4, color: COLORS.muted, weight: 2, fillColor: "#fff", fillOpacity: 1,
      })
        .bindTooltip(station.name)
        .on("click", () => handlers.current.onSelectStation?.(station.id))
        .addTo(layer);
    }
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, renderer, stations, routeStops, selectedStationId]);

  useEffect(() => {
    const layer = L.layerGroup();
    if (path && path.length > 1) {
      L.polyline(path, { color: COLORS.primary, weight: 5, opacity: 0.9 }).addTo(layer);
    }
    for (const stop of routeStops ?? []) {
      if (stop.id === selectedStationId) continue;
      L.circleMarker([stop.lat, stop.lng], {
        renderer, radius: 6, color: COLORS.primary, weight: 3, fillColor: "#fff", fillOpacity: 1,
      })
        .bindTooltip(stop.name)
        .on("click", () => handlers.current.onSelectStation?.(stop.id))
        .addTo(layer);
    }
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, renderer, path, routeStops, selectedStationId]);

  // Frame the route only when its geometry changes, not on every live refresh.
  useEffect(() => {
    if (!path || path.length < 2) return;
    showWhenSized(() => map.fitBounds(L.latLngBounds(path), { padding: [32, 32] }));
  }, [map, path, showWhenSized]);

  useEffect(() => {
    if (selectedStationId == null) return;
    const station = [...(routeStops ?? []), ...(stations ?? [])].find((s) => s.id === selectedStationId);
    if (!station) return;
    const marker = L.circleMarker([station.lat, station.lng], {
      renderer, radius: 9, color: COLORS.ink, weight: 3, fillColor: COLORS.accent, fillOpacity: 1,
    })
      .bindTooltip(station.name, { permanent: true, direction: "right", offset: [10, 0] })
      .addTo(map);
    if (!path?.length) {
      showWhenSized(() => map.setView([station.lat, station.lng], Math.max(map.getZoom(), 15)));
    }
    return () => {
      marker.remove();
    };
  }, [map, renderer, stations, routeStops, selectedStationId, path, showWhenSized]);

  useEffect(() => {
    if (!vehicles?.length) return;
    const layer = L.layerGroup();
    for (const vehicle of vehicles) {
      const icon = L.divIcon({
        className: "",
        iconSize: [30, 30],
        iconAnchor: [15, 15],
        html: `<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;
          background:${vehicle.stale ? COLORS.muted : COLORS.accent};border:2px solid ${COLORS.ink};box-shadow:0 2px 6px rgba(15,30,46,.3)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${COLORS.ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="4" y="3" width="16" height="15" rx="3"></rect><path d="M4 11h16M8 18v2M16 18v2"></path></svg></span>`,
      });
      L.marker([vehicle.lat, vehicle.lng], { icon, keyboard: false, title: vehicle.plate })
        .on("click", () => handlers.current.onSelectVehicle?.(vehicle.plate))
        .addTo(layer);
    }
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, vehicles]);

  return null;
}

function Legend() {
  const dot = (border: string, fill = "#fff", size = 12) => (
    <span style={{ width: size, height: size, borderRadius: "50%", border: `3px solid ${border}`, background: fill,
      display: "inline-block" }} />
  );
  return (
    <div style={{ position: "absolute", left: 16, bottom: 20, zIndex: 400, display: "flex", flexWrap: "wrap", gap: "6px 16px",
      alignItems: "center", padding: "10px 14px", borderRadius: 12, background: "#fff", boxShadow: "var(--shadow-1)", fontSize: 13 }}>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.primary)}Trạm trên tuyến chọn</span>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.muted)}Trạm khác</span>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.ink, COLORS.accent, 14)}Đang chọn</span>
    </div>
  );
}
