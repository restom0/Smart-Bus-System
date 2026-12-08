import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, ZoomControl, useMap } from "react-leaflet";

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
  /** Optional ETA label for map pills ("4 phút" or "Xe sắp đến", never "0 phút" or "± N", BR-05/BR-09). */
  etaLabel?: string | null;
}

export { formatMapEtaPill } from "../lib/format";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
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
  initialCenter?: [number, number];
  initialZoom?: number;
  label: string;
}

const HCMC: [number, number] = [10.7769, 106.7009];
export const DEFAULT_ZOOM = 15;
export const MIN_ZOOM = 11;
const MAX_ZOOM = 19;
export const CLUSTER_BELOW_ZOOM = 15;
const CLUSTER_MIN_VISIBLE = 40;
const HCMC_BOUNDS: L.LatLngBoundsExpression = [[10.25, 106.25], [11.25, 107.15]];
const COLORS = { primary: "#0b5fa5", muted: "#4e5d6c", accent: "#f2a33a", ink: "#0f1e2e" };

export interface MapBoundsBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export function filterStationsInBounds(stations: MapStation[], bounds: MapBoundsBox | null): MapStation[] {
  if (!bounds) return stations;
  return stations.filter(
    (s) => s.lat >= bounds.south && s.lat <= bounds.north && s.lng >= bounds.west && s.lng <= bounds.east,
  );
}

export function clusterCellDeg(zoom: number): number {
  if (zoom <= 11) return 0.04;
  if (zoom === 12) return 0.022;
  if (zoom === 13) return 0.012;
  return 0.006;
}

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
      <MapContainer
        center={props.initialCenter ?? HCMC}
        zoom={props.initialZoom ?? DEFAULT_ZOOM}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        maxBounds={HCMC_BOUNDS}
        maxBoundsViscosity={0.8}
        preferCanvas
        zoomControl={false}
        scrollWheelZoom
        style={{ width: "100%", height: "100%", background: "#e9eef2" }}
        aria-label={props.label}
      >
        <ZoomControl position="topright" />
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxNativeZoom={CUSTOM_TILES ? 19 : 16} maxZoom={19}
          eventHandlers={tileEvents} />
        {LABEL_URL && <TileLayer url={LABEL_URL} maxNativeZoom={16} maxZoom={19} />}
        <Layers {...props} />
      </MapContainer>
      {tilesFailed && (
        <div role="status" style={{ position: "absolute", top: 12, left: 12, right: 56, zIndex: 400, padding: "8px 12px",
          borderRadius: 10, background: "#fff", boxShadow: "var(--shadow-1)", fontSize: 13 }}>
          Không tải được nền bản đồ. Trạm, lộ trình và xe vẫn hiển thị.
        </div>
      )}
      <Legend />
    </div>
  );
}

/** Escape untrusted text into a plain DOM text node so Leaflet never interprets station names as HTML. */
function safeTooltipContent(text: string): HTMLElement {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function vehicleDivIcon(stale: boolean, etaLabel?: string | null): L.DivIcon {
  const pill = etaLabel ? `<span style="margin-left:4px;font-size:12px;font-weight:700;color:${COLORS.ink};white-space:nowrap">${escapeHtml(etaLabel)}</span>` : "";
  const width = etaLabel ? Math.max(82, 36 + etaLabel.length * 7) : 30;
  return L.divIcon({
    className: "",
    iconSize: [width, 30],
    iconAnchor: [Math.round(width / 2), 15],
    html: `<span style="display:inline-flex;align-items:center;justify-content:center;height:30px;padding:${etaLabel ? "0 8px 0 6px" : "0"};min-width:30px;border-radius:9px;
      background:${stale ? COLORS.muted : COLORS.accent};border:2px solid ${COLORS.ink};box-shadow:0 2px 6px rgba(15,30,46,.3)">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${COLORS.ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="4" y="3" width="16" height="15" rx="3"></rect><path d="M4 11h16M8 18v2M16 18v2"></path></svg>${pill}</span>`,
  });
}

function clusterDivIcon(count: number): L.DivIcon {
  const size = count >= 100 ? 38 : count >= 20 ? 34 : 30;
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:50%;
      background:${COLORS.primary};color:#fff;font-size:12px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(15,30,46,.28)">${count}</span>`,
  });
}

function Layers({ stations, routeStops, path, vehicles, selectedStationId, onSelectStation, onSelectVehicle }: TransitMapProps) {
  const map = useMap();
  const renderer = useMemo(() => L.canvas({ padding: 0.5 }), []);
  // Latest click handlers and lookup tables, so selection or refetch never rebuilds all station markers.
  const handlers = useRef({ onSelectStation, onSelectVehicle });
  const lookupRef = useRef<{ stations?: MapStation[]; routeStops?: MapStation[]; hasPath: boolean }>({
    stations,
    routeStops,
    hasPath: Boolean(path?.length),
  });
  useEffect(() => {
    handlers.current = { onSelectStation, onSelectVehicle };
    lookupRef.current = { stations, routeStops, hasPath: Boolean(path?.length) };
  });

  const readViewport = useCallback((): { zoom: number; bounds: MapBoundsBox | null } => {
    const size = map.getSize();
    const zoom = map.getZoom();
    if (size.x <= 0 || size.y <= 0) return { zoom, bounds: null };
    const b = map.getBounds().pad(0.25);
    return {
      zoom,
      bounds: { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() },
    };
  }, [map]);

  const [viewport, setViewport] = useState(() => readViewport());

  // Leaflet measures its container once. Follow later size changes (hidden tab, rotation, lazy layout) and
  // run a view change requested while the container had no size, which would otherwise zoom to the maximum.
  const pendingView = useRef<(() => void) | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      const size = map.getSize();
      if (size.x > 0 && size.y > 0) {
        if (pendingView.current) {
          const view = pendingView.current;
          pendingView.current = null;
          view();
        }
        setViewport(readViewport());
      }
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, readViewport]);
  const showWhenSized = useCallback((view: () => void) => {
    const size = map.getSize();
    if (size.x > 0 && size.y > 0) view();
    else pendingView.current = view;
  }, [map]);

  useEffect(() => {
    const syncViewport = () => setViewport(readViewport());
    map.on("moveend", syncViewport);
    return () => {
      map.off("moveend", syncViewport);
    };
  }, [map, readViewport]);

  useEffect(() => {
    if (!stations?.length || !viewport.bounds) return;
    const routeIds = new Set(routeStops?.map((s) => s.id));
    const layer = L.layerGroup();
    const visibleStations = filterStationsInBounds(stations, viewport.bounds).filter((s) => !routeIds.has(s.id));
    // Cluster visible stations into grid cells at wider zoom (< 15) to keep rendering fast and readable (A2).
    if (viewport.zoom < CLUSTER_BELOW_ZOOM && visibleStations.length > CLUSTER_MIN_VISIBLE) {
      const cellDeg = clusterCellDeg(viewport.zoom);
      const buckets = new Map<string, MapStation[]>();
      for (const s of visibleStations) {
        const key = `${Math.floor(s.lat / cellDeg)}:${Math.floor(s.lng / cellDeg)}`;
        const list = buckets.get(key);
        if (list) list.push(s);
        else buckets.set(key, [s]);
      }
      for (const group of buckets.values()) {
        if (group.length === 1) {
          const station = group[0];
          L.circleMarker([station.lat, station.lng], {
            renderer, radius: 4, color: COLORS.muted, weight: 2, fillColor: "#fff", fillOpacity: 1,
          })
            .bindTooltip(safeTooltipContent(station.name))
            .on("click", () => handlers.current.onSelectStation?.(station.id))
            .addTo(layer);
        } else {
          const lat = group.reduce((a, s) => a + s.lat, 0) / group.length;
          const lng = group.reduce((a, s) => a + s.lng, 0) / group.length;
          L.marker([lat, lng], { icon: clusterDivIcon(group.length), title: `${group.length} trạm` })
            .on("click", () => map.setView([lat, lng], Math.min(16, viewport.zoom + 2), { animate: !prefersReducedMotion() }))
            .addTo(layer);
        }
      }
    } else {
      for (const station of visibleStations) {
        L.circleMarker([station.lat, station.lng], {
          renderer, radius: 4, color: COLORS.muted, weight: 2, fillColor: "#fff", fillOpacity: 1,
        })
          .bindTooltip(safeTooltipContent(station.name))
          .on("click", () => handlers.current.onSelectStation?.(station.id))
          .addTo(layer);
      }
    }
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, renderer, stations, routeStops, viewport]);

  useEffect(() => {
    const layer = L.layerGroup();
    if (path && path.length > 1) {
      L.polyline(path, { color: COLORS.primary, weight: 5, opacity: 0.9 }).addTo(layer);
    }
    for (const stop of routeStops ?? []) {
      L.circleMarker([stop.lat, stop.lng], {
        renderer, radius: 6, color: COLORS.primary, weight: 3, fillColor: "#fff", fillOpacity: 1,
      })
        .bindTooltip(safeTooltipContent(stop.name))
        .on("click", () => handlers.current.onSelectStation?.(stop.id))
        .addTo(layer);
    }
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, renderer, path, routeStops]);

  // Frame the route only when its geometry changes, not on every live refresh.
  useEffect(() => {
    if (!path || path.length < 2) return;
    showWhenSized(() => map.fitBounds(L.latLngBounds(path), { padding: [32, 32], maxZoom: 16, animate: !prefersReducedMotion() }));
  }, [map, path, showWhenSized]);

  const centeredSelection = useRef<number | null>(null);
  useEffect(() => {
    if (selectedStationId == null) {
      centeredSelection.current = null;
      return;
    }
    const station = [...(routeStops ?? []), ...(stations ?? [])].find((s) => s.id === selectedStationId);
    if (!station) return;
    const marker = L.circleMarker([station.lat, station.lng], {
      renderer, radius: 9, color: COLORS.ink, weight: 3, fillColor: COLORS.accent, fillOpacity: 1,
    })
      .bindTooltip(safeTooltipContent(station.name), { permanent: true, direction: "right", offset: [10, 0] })
      .addTo(map);
    if (centeredSelection.current !== selectedStationId && !lookupRef.current.hasPath) {
      centeredSelection.current = selectedStationId;
      showWhenSized(() => map.setView([station.lat, station.lng], Math.max(map.getZoom(), 15), { animate: !prefersReducedMotion() }));
    }
    return () => {
      marker.remove();
    };
  }, [map, renderer, stations, routeStops, selectedStationId, showWhenSized]);

  const vehicleLayerRef = useRef<L.LayerGroup | null>(null);
  const vehicleMarkersRef = useRef<Map<string, { marker: L.Marker; stale: boolean; etaLabel: string | null }>>(new Map());
  useEffect(() => {
    const layer = L.layerGroup().addTo(map);
    vehicleLayerRef.current = layer;
    const tracked = vehicleMarkersRef.current;
    return () => {
      tracked.clear();
      layer.remove();
      vehicleLayerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const layer = vehicleLayerRef.current;
    if (!layer) return;
    const tracked = vehicleMarkersRef.current;
    const seen = new Set<string>();
    for (const vehicle of vehicles ?? []) {
      seen.add(vehicle.plate);
      const stale = Boolean(vehicle.stale);
      const etaLabel = vehicle.etaLabel ?? null;
      const existing = tracked.get(vehicle.plate);
      if (existing) {
        existing.marker.setLatLng([vehicle.lat, vehicle.lng]);
        if (existing.stale !== stale || existing.etaLabel !== etaLabel) {
          existing.marker.setIcon(vehicleDivIcon(stale, etaLabel));
          existing.stale = stale;
          existing.etaLabel = etaLabel;
        }
      } else {
        const marker = L.marker([vehicle.lat, vehicle.lng], {
          icon: vehicleDivIcon(stale, etaLabel),
          title: etaLabel ? `${vehicle.plate} · ${etaLabel}` : vehicle.plate,
        })
          .on("click", () => handlers.current.onSelectVehicle?.(vehicle.plate))
          .addTo(layer);
        tracked.set(vehicle.plate, { marker, stale, etaLabel });
      }
    }
    for (const [plate, entry] of tracked.entries()) {
      if (!seen.has(plate)) {
        entry.marker.remove();
        tracked.delete(plate);
      }
    }
  }, [vehicles]);

  return <LocateControl />;
}

function LocateControl() {
  const map = useMap();
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const userMarkerRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => () => {
    userMarkerRef.current?.remove();
  }, []);

  const locate = () => {
    if (!navigator.geolocation) {
      setGeoError("Trình duyệt không hỗ trợ định vị");
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        userMarkerRef.current?.remove();
        userMarkerRef.current = L.circleMarker(coords, {
          radius: 8, color: "#fff", weight: 3, fillColor: COLORS.primary, fillOpacity: 1,
        }).bindTooltip(safeTooltipContent("Vị trí của tôi")).addTo(map);
        map.setView(coords, Math.max(map.getZoom(), 15), { animate: !prefersReducedMotion() });
      },
      () => {
        setLocating(false);
        setGeoError("Không lấy được vị trí hiện tại");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  return (
    <div style={{ position: "absolute", right: 12, top: 88, zIndex: 400, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={locate}
        disabled={locating}
        aria-label="Vị trí của tôi"
        title="Vị trí của tôi"
        style={{ background: "var(--surface)", boxShadow: "var(--shadow-1)", padding: "0 10px" }}
      >
        {locating ? "Đang định vị…" : "Vị trí của tôi"}
      </button>
      {geoError && (
        <span role="status" style={{ fontSize: 12, padding: "4px 8px", borderRadius: 8, background: "var(--surface)", boxShadow: "var(--shadow-1)", color: "var(--danger)" }}>
          {geoError}
        </span>
      )}
    </div>
  );
}

function Legend() {
  const dot = (border: string, fill = "#fff", size = 12) => (
    <span style={{ width: size, height: size, borderRadius: "50%", border: `3px solid ${border}`, background: fill,
      display: "inline-block" }} />
  );
  return (
    <div style={{ position: "absolute", left: 12, top: 12, zIndex: 400, display: "flex", flexWrap: "wrap", gap: "6px 14px",
      alignItems: "center", padding: "8px 12px", borderRadius: 12, background: "rgba(255, 255, 255, 0.94)",
      boxShadow: "var(--shadow-1)", fontSize: 12, pointerEvents: "none", maxWidth: "calc(100% - 72px)" }}>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.primary)}Trạm trên tuyến chọn</span>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.muted)}Trạm khác</span>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.ink, COLORS.accent, 14)}Đang chọn</span>
    </div>
  );
}
