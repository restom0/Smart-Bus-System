import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  /** Show the stop legend at the bottom (Figma: map and station screens). */
  legend?: boolean;
  /** Pill at the top-left, e.g. the route and direction (Figma: route screen). */
  overlay?: ReactNode;
  /** Centred card over the map, e.g. "Tuyến chưa có dữ liệu lộ trình" (Figma mobile 60-1753). */
  notice?: { title: string; body: string };
  /** Search results drawn as lettered markers matching the result list (Figma mobile 4-637). */
  results?: (MapStation & { letter: string })[];
  /** Name labels on the first and last route stop (Figma route 2-249: "Bến Thành", "Bến xe Chợ Lớn"). */
  terminalLabels?: boolean;
  /** Where the bus is: the route before it and the stops already passed turn grey (Figma vehicle 2-449). */
  passedPoint?: [number, number];
  passedStopIds?: number[];
  /** ETA pills on route stops ahead of the bus ("4 phút", Figma vehicle 2-449). */
  stopLabels?: { id: number; label: string }[];
  /** Extra route lines without stops, e.g. the first route search results (Figma 2-151). */
  paths?: [number, number][][];
}

const HCMC: [number, number] = [10.7769, 106.7009];
// Street-level start: about 210 of the 6,058 stations are drawn at 1440x900 instead of about 760 at zoom 15.
export const DEFAULT_ZOOM = 16;
export const MIN_ZOOM = 11;
const MAX_ZOOM = 19;
// Below the default zoom one representative station per grid cell is drawn (plain dot, no cluster bubble).
export const CLUSTER_BELOW_ZOOM = DEFAULT_ZOOM;
// Stations just outside the view are drawn too so a short pan shows no gap; kept small to limit drawing.
export const VIEWPORT_PAD = 0.1;
const CLUSTER_MIN_VISIBLE = 40;
const HCMC_BOUNDS: L.LatLngBoundsExpression = [[10.25, 106.25], [11.25, 107.15]];
const COLORS = { primary: "#0b5fa5", muted: "#4e5d6c", accent: "#f2a33a", ink: "#0f1e2e", passed: "#a9b4bf" };

/** The part of the route behind a point: path vertices up to the one nearest the point, then the point itself. */
function pathUpTo(path: [number, number][], point: [number, number]): [number, number][] {
  let best = 0;
  let bestDist = Infinity;
  path.forEach(([lat, lng], index) => {
    const d = (lat - point[0]) ** 2 + (lng - point[1]) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = index;
    }
  });
  return [...path.slice(0, best + 1), point];
}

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
  const [tileAttempt, setTileAttempt] = useState(0);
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
        <TileLayer key={tileAttempt} url={TILE_URL} attribution={TILE_ATTRIBUTION} maxNativeZoom={CUSTOM_TILES ? 19 : 16} maxZoom={19}
          eventHandlers={tileEvents} />
        {LABEL_URL && <TileLayer url={LABEL_URL} maxNativeZoom={16} maxZoom={19} />}
        <Layers {...props} />
      </MapContainer>
      {/* BR-07, Figma mobile 75-233: a centred card with a retry; search by name still works. */}
      {tilesFailed ? (
        <div role="alert" className="map-notice">
          <strong className="map-notice-title is-bad">Không tải được bản đồ</strong>
          <span>Kiểm tra kết nối rồi thử lại. Trong lúc chờ, bạn vẫn tìm được tuyến hoặc trạm theo tên.</span>
          <button type="button" className="btn btn-primary" onClick={() => { setTilesFailed(false); setTileAttempt((n) => n + 1); }}>
            Thử lại
          </button>
        </div>
      ) : props.notice && (
        <div role="status" className="map-notice">
          <strong className="map-notice-title">{props.notice.title}</strong>
          <span>{props.notice.body}</span>
        </div>
      )}
      {props.overlay && !tilesFailed && (
        <div style={{ position: "absolute", left: 12, top: 12, zIndex: 400, maxWidth: "calc(100% - 72px)" }}>
          {props.overlay}
        </div>
      )}
      {props.legend !== false && <Legend />}
    </div>
  );
}

/**
 * Phones show the side panel as a bottom sheet over the map (MapSplit, `section[data-snap]`), and the map can run past
 * the bottom of the screen; views leave room for both so the route or station stays in sight.
 */
function sheetInset(container: HTMLElement): number {
  if (typeof window === "undefined" || !window.matchMedia("(max-width: 767px)").matches) return 0;
  const sheet = container.ownerDocument.querySelector<HTMLElement>("section[data-snap]");
  const visibleBottom = Math.min(window.innerHeight, sheet ? sheet.getBoundingClientRect().top : window.innerHeight);
  return Math.max(0, Math.round(container.getBoundingClientRect().bottom - visibleBottom));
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

function Layers({
  stations, routeStops, path, vehicles, selectedStationId, onSelectStation, onSelectVehicle, results,
  terminalLabels, passedPoint, passedStopIds, stopLabels, paths,
}: TransitMapProps) {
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
    const b = map.getBounds().pad(VIEWPORT_PAD);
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
    let visibleStations = filterStationsInBounds(stations, viewport.bounds).filter((s) => !routeIds.has(s.id));
    // Figma 2-14: with a route drawn and the map zoomed out to it, only the stops next to the route stay as plain
    // "Trạm khác" dots, so the route reads clearly instead of sitting under numbered clusters.
    if (routeStops?.length && viewport.zoom < CLUSTER_BELOW_ZOOM) {
      const near = 0.0025;
      visibleStations = visibleStations.filter((s) =>
        routeStops.some((r) => Math.abs(r.lat - s.lat) < near && Math.abs(r.lng - s.lng) < near));
    }
    // A2 (user choice 09/12/2026): below the default zoom, keep one station per grid cell so the map stays readable and
    // the marker count bounded. Figma draws stations as plain dots, so the representative is an ordinary station dot.
    if (!routeStops?.length && viewport.zoom < CLUSTER_BELOW_ZOOM && visibleStations.length > CLUSTER_MIN_VISIBLE) {
      const cellDeg = clusterCellDeg(viewport.zoom);
      const cells = new Map<string, MapStation>();
      for (const s of visibleStations) {
        const key = `${Math.floor(s.lat / cellDeg)}:${Math.floor(s.lng / cellDeg)}`;
        if (!cells.has(key)) cells.set(key, s);
      }
      visibleStations = [...cells.values()];
    }
    for (const station of visibleStations) {
      L.circleMarker([station.lat, station.lng], {
        renderer, radius: 4, color: COLORS.muted, weight: 2, fillColor: "#fff", fillOpacity: 1,
      })
        .bindTooltip(safeTooltipContent(station.name))
        .on("click", () => handlers.current.onSelectStation?.(station.id))
        .addTo(layer);
    }
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, renderer, stations, routeStops, viewport]);

  // Arrays from the page are rebuilt on every render; key them so the route layer redraws only on real changes.
  const passedKey = passedStopIds?.join(",") ?? "";
  const labelKey = stopLabels?.map((s) => `${s.id}:${s.label}`).join(",") ?? "";
  const passedLat = passedPoint?.[0];
  const passedLng = passedPoint?.[1];
  useEffect(() => {
    const layer = L.layerGroup();
    const passed = new Set(passedKey ? passedKey.split(",").map(Number) : []);
    const labels = new Map(stopLabels?.map((s) => [s.id, s.label]));
    if (path && path.length > 1) {
      L.polyline(path, { color: COLORS.primary, weight: 5, opacity: 0.9 }).addTo(layer);
      if (passedLat != null && passedLng != null) {
        const behind = pathUpTo(path, [passedLat, passedLng]);
        if (behind.length > 1) L.polyline(behind, { color: COLORS.passed, weight: 5, opacity: 1 }).addTo(layer);
      }
    }
    const stops = routeStops ?? [];
    stops.forEach((stop, index) => {
      const isPassed = passed.has(stop.id);
      const marker = L.circleMarker([stop.lat, stop.lng], {
        renderer, radius: 6, color: isPassed ? COLORS.passed : COLORS.primary, weight: 3, fillColor: "#fff", fillOpacity: 1,
      }).on("click", () => handlers.current.onSelectStation?.(stop.id));
      const label = labels.get(stop.id);
      const terminal = terminalLabels && (index === 0 || index === stops.length - 1) && stop.id !== selectedStationId;
      if (label) {
        marker.bindTooltip(safeTooltipContent(label), { permanent: true, direction: "bottom", offset: [0, 8], className: "map-eta-pill" });
      } else if (terminal) {
        marker.bindTooltip(safeTooltipContent(stop.name), { permanent: true, direction: "auto", offset: [10, 0], className: "map-terminal-label" });
      } else {
        marker.bindTooltip(safeTooltipContent(stop.name));
      }
      marker.addTo(layer);
    });
    layer.addTo(map);
    return () => {
      layer.remove();
    };
    // stopLabels is read through labelKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, renderer, path, routeStops, passedKey, labelKey, passedLat, passedLng, terminalLabels, selectedStationId]);

  useEffect(() => {
    if (!paths?.length) return;
    const layer = L.layerGroup();
    for (const line of paths) L.polyline(line, { color: COLORS.primary, weight: 4, opacity: 0.85 }).addTo(layer);
    layer.addTo(map);
    if (!path || path.length < 2) {
      showWhenSized(() => map.fitBounds(L.latLngBounds(paths.flat()), {
        paddingTopLeft: [32, 32], paddingBottomRight: [32, 40 + sheetInset(map.getContainer())], maxZoom: 16,
        animate: !prefersReducedMotion(),
      }));
    }
    return () => {
      layer.remove();
    };
  }, [map, paths, path, showWhenSized]);

  // Frame the route only when its geometry changes, not on every live refresh.
  useEffect(() => {
    if (!path || path.length < 2) return;
    showWhenSized(() => map.fitBounds(L.latLngBounds(path), {
      // Top: route label overlay; right: a station name label; bottom: the map legend and the phone sheet.
      paddingTopLeft: [32, 80], paddingBottomRight: [Math.min(140, map.getSize().x / 4), 80 + sheetInset(map.getContainer())], maxZoom: 16,
      animate: !prefersReducedMotion(),
    }));
  }, [map, path, showWhenSized]);

  // Figma 4-637: search results carry the letter of their row in the list; the view frames the first results.
  const resultKey = results?.map((r) => r.id).join(",") ?? "";
  useEffect(() => {
    if (!results?.length) return;
    const layer = L.layerGroup();
    results.forEach((result, index) => {
      const first = index === 0;
      L.marker([result.lat, result.lng], {
        title: `${result.letter}: ${result.name}`,
        zIndexOffset: first ? 600 : 500,
        icon: L.divIcon({
          className: "",
          iconSize: [24, 24],
          iconAnchor: [12, 12],
          html: `<span style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:999px;background:${first ? COLORS.accent : "#fff"};border:2px solid ${first ? COLORS.ink : COLORS.primary};color:${first ? COLORS.ink : COLORS.primary};font:700 11px/1 Inter,system-ui,sans-serif">${escapeHtml(result.letter)}</span>`,
        }),
      })
        .on("click", () => handlers.current.onSelectStation?.(result.id))
        .addTo(layer);
    });
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, results]);

  useEffect(() => {
    if (!results?.length) return;
    const first = results.slice(0, 8);
    showWhenSized(() => map.fitBounds(L.latLngBounds(first.map((r) => [r.lat, r.lng] as [number, number])), {
      paddingTopLeft: [32, 32], paddingBottomRight: [32, 40 + sheetInset(map.getContainer())], maxZoom: 16,
      animate: !prefersReducedMotion(),
    }));
    // Reframe only when the result set changes, not on every refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, resultKey, showWhenSized]);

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
      // "auto" flips the label to the left on the right half of the map so long names are not cut at the edge.
      .bindTooltip(safeTooltipContent(station.name), { permanent: true, direction: "auto", offset: [10, 0] })
      .addTo(map);
    if (centeredSelection.current !== selectedStationId && !lookupRef.current.hasPath) {
      centeredSelection.current = selectedStationId;
      showWhenSized(() => {
        const zoom = Math.max(map.getZoom(), 15);
        // Keep the station in the part of the map the phone bottom sheet does not cover.
        const center = map.unproject(map.project([station.lat, station.lng], zoom).add([0, sheetInset(map.getContainer()) / 2]), zoom);
        map.setView(center, zoom, { animate: !prefersReducedMotion() });
      });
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
    <div style={{ position: "absolute", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 400, display: "flex",
      flexWrap: "wrap", justifyContent: "center", gap: "6px 14px",
      alignItems: "center", padding: "8px 12px", borderRadius: 12, background: "rgba(255, 255, 255, 0.94)",
      boxShadow: "var(--shadow-1)", fontSize: 12, pointerEvents: "none", maxWidth: "calc(100% - 24px)" }}>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.primary)}Trạm trên tuyến chọn</span>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.muted)}Trạm khác</span>
      <span className="row" style={{ gap: 6 }}>{dot(COLORS.ink, COLORS.accent, 14)}Đang chọn</span>
    </div>
  );
}
