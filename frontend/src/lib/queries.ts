import { keepPreviousData, useQuery } from "@tanstack/react-query";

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
    queryFn: () => api<StationMarker[]>("/api/v1/stations/markers"),
    staleTime: 10 * 60_000,
  });
}

export function useRouteSearch(query: string) {
  return useQuery({
    queryKey: ["route-search", query],
    queryFn: () => api<RouteSummary[]>(`/api/v1/routes?q=${encodeURIComponent(query)}`),
    placeholderData: keepPreviousData,
  });
}

export function useStationSearch(query: string) {
  return useQuery({
    queryKey: ["station-search", query],
    queryFn: () => api<StationSummary[]>(`/api/v1/stations?q=${encodeURIComponent(query)}`),
    placeholderData: keepPreviousData,
  });
}

export function useRoute(routeId: number | undefined) {
  return useQuery({
    queryKey: ["route", routeId],
    queryFn: () => api<RouteDetail>(`/api/v1/routes/${routeId}`),
    enabled: routeId !== undefined && !Number.isNaN(routeId),
    staleTime: 5 * 60_000,
  });
}

export function useRouteVehicles(routeId: number | undefined, direction: number) {
  return useQuery({
    queryKey: ["route-vehicles", routeId, direction],
    queryFn: () => api<LiveVehicle[]>(`/api/v1/routes/${routeId}/vehicles?direction=${direction}`),
    enabled: routeId !== undefined,
    refetchInterval: LIVE_REFRESH_MS,
  });
}

export function useVehiclePredictions(plate: string | undefined) {
  return useQuery({
    queryKey: ["vehicle-predictions", plate],
    queryFn: () => api<VehiclePredictions>(`/api/v1/vehicles/${encodeURIComponent(plate ?? "")}/predictions`),
    enabled: Boolean(plate),
    refetchInterval: LIVE_REFRESH_MS,
  });
}

export function useStation(stationId: number | null | undefined) {
  return useQuery({
    queryKey: ["station", stationId],
    queryFn: () => api<StationDetail>(`/api/v1/stations/${stationId}`),
    enabled: stationId != null && !Number.isNaN(stationId),
    staleTime: 5 * 60_000,
  });
}

export function useStationArrivals(stationId: number | null | undefined) {
  return useQuery({
    queryKey: ["station-arrivals", stationId],
    queryFn: () => api<StationArrivals>(`/api/v1/stations/${stationId}/arrivals`),
    enabled: stationId != null && !Number.isNaN(stationId),
    refetchInterval: LIVE_REFRESH_MS,
  });
}
