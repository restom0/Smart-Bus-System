import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";

import { api } from "./api";
import type {
  LiveVehicle,
  RouteDetail,
  RouteSummary,
  StationArrivals,
  StationDetail,
  StationMarker,
  StationSummary,
  VehiclePredictions,
} from "./types";

const LIVE_REFRESH_MS = 15_000;

export function useStationMarkers() {
  return useQuery({
    queryKey: ["station-markers"],
    queryFn: ({ signal }) => api<StationMarker[]>("/api/v1/stations/markers", { signal }),
    staleTime: 10 * 60_000,
  });
}

export function useRouteSearch(query: string) {
  return useQuery({
    queryKey: ["route-search", query],
    queryFn: ({ signal }) => api<RouteSummary[]>(`/api/v1/routes?q=${encodeURIComponent(query)}`, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useStationSearch(query: string) {
  return useQuery({
    queryKey: ["station-search", query],
    queryFn: ({ signal }) => api<StationSummary[]>(`/api/v1/stations?q=${encodeURIComponent(query)}`, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useRoute(routeId: number | undefined) {
  return useQuery({
    queryKey: ["route", routeId],
    queryFn: ({ signal }) => api<RouteDetail>(`/api/v1/routes/${routeId}`, { signal }),
    enabled: routeId !== undefined && !Number.isNaN(routeId),
    staleTime: 5 * 60_000,
  });
}

/** Details of several routes (same cache as useRoute), e.g. to draw the first search results on the map. */
export function useRoutes(routeIds: number[]) {
  return useQueries({
    queries: routeIds.map((routeId) => ({
      queryKey: ["route", routeId],
      queryFn: ({ signal }: { signal: AbortSignal }) => api<RouteDetail>(`/api/v1/routes/${routeId}`, { signal }),
      staleTime: 5 * 60_000,
    })),
  });
}

export function useRouteVehicles(routeId: number | undefined, direction: number) {
  return useQuery({
    queryKey: ["route-vehicles", routeId, direction],
    queryFn: ({ signal }) => api<LiveVehicle[]>(`/api/v1/routes/${routeId}/vehicles?direction=${direction}`, { signal }),
    enabled: routeId !== undefined && !Number.isNaN(routeId),
    refetchInterval: LIVE_REFRESH_MS,
  });
}

export function useVehiclePredictions(plate: string | undefined) {
  return useQuery({
    queryKey: ["vehicle-predictions", plate],
    queryFn: ({ signal }) => api<VehiclePredictions>(`/api/v1/vehicles/${encodeURIComponent(plate ?? "")}/predictions`, { signal }),
    enabled: Boolean(plate),
    refetchInterval: LIVE_REFRESH_MS,
  });
}

export function useStation(stationId: number | null | undefined) {
  return useQuery({
    queryKey: ["station", stationId],
    queryFn: ({ signal }) => api<StationDetail>(`/api/v1/stations/${stationId}`, { signal }),
    enabled: stationId != null && !Number.isNaN(stationId),
    staleTime: 5 * 60_000,
  });
}

export function useStationArrivals(stationId: number | null | undefined) {
  return useQuery({
    queryKey: ["station-arrivals", stationId],
    queryFn: ({ signal }) => api<StationArrivals>(`/api/v1/stations/${stationId}/arrivals`, { signal }),
    enabled: stationId != null && !Number.isNaN(stationId),
    refetchInterval: LIVE_REFRESH_MS,
  });
}
