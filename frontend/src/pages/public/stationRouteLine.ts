import { useMemo } from "react";

import { decodePolyline } from "../../lib/polyline";
import { useRoute, useStation, useStationArrivals } from "../../lib/queries";

/**
 * Figma home (2-14) and station detail (2-740): the station's route is drawn on the map. The route of the next
 * arriving bus is used, otherwise the first route serving the station.
 */
export function useStationRouteLine(stationId: number | null) {
  const station = useStation(stationId);
  const arrivals = useStationArrivals(stationId);
  const group = arrivals.data?.groups.find((g) => g.arrivals.length > 0) ?? arrivals.data?.groups[0];
  const first = station.data?.routes[0];
  const routeId = group?.routeId ?? first?.routeId;
  const wanted = group?.direction ?? first?.direction;
  const route = useRoute(stationId !== null ? routeId : undefined);
  return useMemo(() => {
    if (stationId === null || !route.data) return { path: undefined, routeStops: undefined, routeId: undefined, direction: undefined };
    const direction = route.data.directions.find((d) => d.direction === wanted) ?? route.data.directions[0];
    if (!direction) return { path: undefined, routeStops: undefined, routeId: undefined, direction: undefined };
    const routeStops = direction.stops.map((stop) => ({ id: stop.stationId, name: stop.name, lat: stop.lat, lng: stop.lng }));
    const decoded = direction.path ? decodePolyline(direction.path) : [];
    return {
      path: decoded.length ? decoded : routeStops.map((s) => [s.lat, s.lng] as [number, number]),
      routeStops,
      routeId: route.data.id,
      direction: direction.direction,
    };
  }, [stationId, wanted, route.data]);
}
