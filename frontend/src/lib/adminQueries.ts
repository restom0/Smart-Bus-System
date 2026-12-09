import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError } from "./api";
import type {
  ActivationRow,
  AdminRouteDetail,
  AdminRouteRow,
  AdminStationRow,
  Comparison,
  ImportDetail,
  ImportRow,
  JobRow,
  ModelDetail,
  ModelImportResult,
  ModelSummary,
  ModelUploadJob,
  RouteForm,
  StationReferences,
  TestSetDetail,
  TestSetImportOutcome,
  TestSetSummary,
} from "./types";

/** Evaluation jobs run in the background (FR-12), so screens that show them poll fast while any job is unfinished. */
const JOB_POLL_MS = 4_000;
/** Uploads and test sets from another session show up without a reload, also when nothing is running here. */
const DISCOVERY_POLL_MS = 30_000;

export function pollInterval(openWork: boolean): number {
  return openWork ? JOB_POLL_MS : DISCOVERY_POLL_MS;
}

export interface StationFormValues {
  code: string;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
}

export function useAdminRoutes(query: string) {
  return useQuery({
    queryKey: ["admin", "routes", query],
    queryFn: () => api<AdminRouteRow[]>(`/api/v1/admin/routes?q=${encodeURIComponent(query)}`),
    placeholderData: keepPreviousData,
  });
}

export function useAdminRoute(routeId: number | undefined) {
  return useQuery({
    queryKey: ["admin", "route", routeId],
    queryFn: () => api<AdminRouteDetail>(`/api/v1/admin/routes/${routeId}`),
    enabled: routeId !== undefined && !Number.isNaN(routeId),
  });
}

export function useAdminStations(query: string, enabled = true) {
  return useQuery({
    queryKey: ["admin", "stations", query],
    queryFn: () => api<AdminStationRow[]>(`/api/v1/admin/stations?q=${encodeURIComponent(query)}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useAdminStation(stationId: number | undefined) {
  return useQuery({
    queryKey: ["admin", "station", stationId],
    queryFn: () => api<AdminStationRow>(`/api/v1/admin/stations/${stationId}`),
    enabled: stationId !== undefined && !Number.isNaN(stationId),
  });
}

export function useStationReferences(stationId: number | null) {
  return useQuery({
    queryKey: ["admin", "station-references", stationId],
    queryFn: () => api<StationReferences>(`/api/v1/admin/stations/${stationId}/references`),
    enabled: stationId !== null,
  });
}

/** After any transit edit the public screens must show the new data (UC-04 postcondition). */
function useInvalidateTransit() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ["admin"] });
    for (const key of [
      "route",
      "route-search",
      "route-vehicles",
      "vehicle-predictions",
      "station",
      "station-search",
      "station-markers",
      "station-arrivals",
    ]) {
      void client.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function useSaveRoute(routeId: number | undefined) {
  const invalidate = useInvalidateTransit();
  return useMutation({
    mutationFn: (form: RouteForm) =>
      api<{ id: number }>(routeId ? `/api/v1/admin/routes/${routeId}` : "/api/v1/admin/routes", {
        method: routeId ? "PUT" : "POST",
        body: form,
      }),
    onSuccess: invalidate,
  });
}

export function useSetRouteStatus() {
  const invalidate = useInvalidateTransit();
  return useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      api<{ id: number }>(`/api/v1/admin/routes/${id}/${active ? "activate" : "deactivate"}`, { method: "POST" }),
    onSuccess: invalidate,
  });
}

/** Figma "Ngừng sử dụng lộ trình / lịch chạy": stop or resume one direction's stop list or timetable. */
export function useSetDirectionPartStatus(routeId: number, direction: number, part: "stops" | "schedules") {
  const invalidate = useInvalidateTransit();
  return useMutation({
    mutationFn: (active: boolean) =>
      api<{ id: number }>(`/api/v1/admin/routes/${routeId}/${part}/${direction}/${active ? "activate" : "deactivate"}`,
        { method: "POST" }),
    onSuccess: invalidate,
  });
}

export function useUpdateRouteStops(routeId: number, direction: number) {
  const invalidate = useInvalidateTransit();
  return useMutation({
    mutationFn: (stops: { seq: number; stationId: number }[]) =>
      api<{ id: number }>(`/api/v1/admin/routes/${routeId}/stops/${direction}`, {
        method: "PUT",
        body: { stops },
      }),
    onSuccess: invalidate,
  });
}

export function useUpdateRouteSchedules(routeId: number, direction: number) {
  const invalidate = useInvalidateTransit();
  return useMutation({
    mutationFn: (departures: string[]) =>
      api<{ id: number }>(`/api/v1/admin/routes/${routeId}/schedules/${direction}`, {
        method: "PUT",
        body: { departures },
      }),
    onSuccess: invalidate,
  });
}

export function useGenerateSchedules(routeId: number) {
  return useMutation({
    mutationFn: (body: { firstTime: string; lastTime: string; headwayMinutes: number }) =>
      api<{ departures: string[] }>(`/api/v1/admin/routes/${routeId}/schedules/generate`, {
        method: "POST",
        body,
      }),
  });
}

export function useSaveStation(stationId: number | null) {
  const invalidate = useInvalidateTransit();
  return useMutation({
    mutationFn: (form: StationFormValues) =>
      api<{ id: number }>(stationId ? `/api/v1/admin/stations/${stationId}` : "/api/v1/admin/stations", {
        method: stationId ? "PUT" : "POST",
        body: form,
      }),
    onSuccess: invalidate,
  });
}

export function useSetStationStatus() {
  const invalidate = useInvalidateTransit();
  return useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      api<{ id: number }>(`/api/v1/admin/stations/${id}/${active ? "activate" : "deactivate"}`, { method: "POST" }),
    onSuccess: invalidate,
  });
}

export function useImports() {
  return useQuery({
    queryKey: ["admin", "imports"],
    queryFn: () => api<ImportRow[]>("/api/v1/admin/imports"),
  });
}

export function useImportDetail(importId: number | null, page = 0) {
  return useQuery({
    queryKey: ["admin", "import", importId, page],
    queryFn: () => api<ImportDetail>(`/api/v1/admin/imports/${importId}?page=${page}`),
    enabled: importId !== null,
    placeholderData: keepPreviousData,
  });
}

export function useImportStations() {
  const invalidate = useInvalidateTransit();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api<ImportRow>("/api/v1/admin/imports/stations", { form });
    },
    onSuccess: invalidate,
  });
}

// Test sets (UC-11, Admin)

export function useAdminTestSets() {
  return useQuery({
    queryKey: ["admin", "test-sets"],
    queryFn: () => api<TestSetSummary[]>("/api/v1/admin/test-sets"),
  });
}

export function useTestSetDetail(testSetId: number | undefined) {
  return useQuery({
    queryKey: ["admin", "test-set", testSetId],
    queryFn: () => api<TestSetDetail>(`/api/v1/admin/test-sets/${testSetId}`),
    enabled: testSetId !== undefined && !Number.isNaN(testSetId),
    refetchInterval: (query) =>
      pollInterval(query.state.data?.evaluations.some((job) => job.status === "QUEUED" || job.status === "RUNNING") ?? false),
  });
}

export interface TestSetUpload {
  file: File;
  code: string;
  version: number;
  source: string;
}

export function useImportTestSet() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ file, code, version, source }: TestSetUpload) => {
      const form = new FormData();
      form.append("file", file);
      form.append("code", code);
      form.append("version", String(version));
      form.append("source", source);
      return api<TestSetImportOutcome>("/api/v1/admin/test-sets", { form, acceptStatuses: [422] });
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin"] });
      void client.invalidateQueries({ queryKey: ["evaluation"] });
    },
  });
}

export function useMakeTestSetCurrent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (testSetId: number) =>
      api<TestSetSummary>(`/api/v1/admin/test-sets/${testSetId}/current`, { method: "POST" }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin"] });
      void client.invalidateQueries({ queryKey: ["evaluation"] });
      void client.invalidateQueries({ queryKey: ["models"] });
    },
  });
}

// Models and evaluation results (FR-10 to FR-12)

function hasOpenWork(models: ModelSummary[] | undefined) {
  return models?.some((model) => model.status === "PENDING_EVALUATION") ?? false;
}

export function useModels() {
  return useQuery({
    queryKey: ["models"],
    queryFn: () => api<ModelSummary[]>("/api/v1/models"),
    refetchInterval: (query) => pollInterval(hasOpenWork(query.state.data)),
  });
}

/** Polls like useModels, so a change by another Admin shows up in both the active model and its history. */
export function useActivations() {
  return useQuery({
    queryKey: ["models", "activations"],
    queryFn: () => api<ActivationRow[]>("/api/v1/models/activations"),
    refetchInterval: DISCOVERY_POLL_MS,
  });
}

/** `expectedActivationId`: latest activation the Admin saw (0: none); the API answers 409 if it has changed since. */
function guarded(path: string, expectedActivationId: number | undefined, reason?: string) {
  const params = new URLSearchParams();
  if (expectedActivationId !== undefined) params.set("expectedActivationId", String(expectedActivationId));
  if (reason && reason.trim()) params.set("reason", reason.trim());
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export function useModelDetail(modelId: number | null) {
  return useQuery({
    queryKey: ["models", "detail", modelId],
    queryFn: () => api<ModelDetail>(`/api/v1/models/${modelId}`),
    enabled: modelId !== null,
  });
}

export function useModelEvaluations(modelId: number | null) {
  return useQuery({
    queryKey: ["models", "evaluations", modelId],
    queryFn: () => api<JobRow[]>(`/api/v1/models/${modelId}/evaluations`),
    enabled: modelId !== null,
    refetchInterval: (query) =>
      pollInterval(query.state.data?.some((job) => job.status === "QUEUED" || job.status === "RUNNING") ?? false),
  });
}

export function useActivateModel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ modelId, expectedActivationId, reason }: { modelId: number; expectedActivationId?: number; reason?: string }) =>
      api<ModelSummary>(guarded(`/api/v1/admin/models/${modelId}/activate`, expectedActivationId, reason), { method: "POST" }),
    onSettled: () => client.invalidateQueries({ queryKey: ["models"] }),
  });
}

export function useRollbackModel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (arg?: number | { expectedActivationId?: number; reason?: string }) => {
      const expectedActivationId = typeof arg === "number" ? arg : arg?.expectedActivationId;
      const reason = typeof arg === "object" ? arg?.reason : undefined;
      return api<ModelSummary>(guarded("/api/v1/admin/models/rollback", expectedActivationId, reason), { method: "POST" });
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["models"] }),
  });
}

/** Checking a large package (ONNX trial run) and storing it can take minutes, so upload runs as a server job. */
export const UPLOAD_POLL_MS = 2_000;
/** Poll failures in a row (network blip, proxy restart) tolerated before the upload is reported as failed. */
const UPLOAD_POLL_RETRIES = 3;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * UC-07: queue the package, then poll its job until the checks finish. {@code job} holds the latest job state
 * (null while the file itself is uploading) so the page can show which stage is running.
 */
export function useUploadModel() {
  const client = useQueryClient();
  const [job, setJob] = useState<ModelUploadJob | null>(null);
  const mutation = useMutation({
    mutationFn: async (file: File): Promise<ModelImportResult> => {
      setJob(null);
      const form = new FormData();
      form.append("file", file);
      let current = await api<ModelUploadJob>("/api/v1/ds/models/uploads", { form });
      setJob(current);
      let failures = 0;
      while (current.status !== "DONE" && current.status !== "FAILED") {
        await wait(UPLOAD_POLL_MS);
        try {
          current = await api<ModelUploadJob>(`/api/v1/ds/models/uploads/${encodeURIComponent(current.id)}`);
          failures = 0;
          setJob(current);
        } catch (error) {
          failures += 1;
          const gone = error instanceof ApiError && (error.status === 404 || error.status === 401 || error.status === 403);
          if (gone || failures > UPLOAD_POLL_RETRIES) throw error;
        }
      }
      if (current.status === "FAILED" || !current.result) {
        throw new ApiError(500, "UPLOAD_FAILED", current.error ?? "Không kiểm tra được gói; thử nhập lại", [], current);
      }
      return current.result;
    },
    onSuccess: (result) => {
      if (result.accepted) {
        void client.invalidateQueries({ queryKey: ["models"] });
        void client.invalidateQueries({ queryKey: ["evaluation"] });
      }
    },
  });
  return { ...mutation, job };
}

export function useEvaluationTestSets() {
  return useQuery({
    queryKey: ["evaluation", "test-sets"],
    queryFn: () => api<TestSetSummary[]>("/api/v1/evaluations/test-sets"),
    refetchInterval: DISCOVERY_POLL_MS,
  });
}

export function useCurrentTestSet() {
  return useQuery({
    queryKey: ["evaluation", "current"],
    queryFn: () => api<TestSetSummary | null>("/api/v1/evaluations/test-sets/current"),
    refetchInterval: DISCOVERY_POLL_MS,
  });
}

export function useEvaluationJobs() {
  return useQuery({
    queryKey: ["evaluation", "jobs"],
    queryFn: () => api<JobRow[]>("/api/v1/evaluations/jobs?limit=20"),
    refetchInterval: (query) =>
      pollInterval(query.state.data?.some((job) => job.status === "QUEUED" || job.status === "RUNNING") ?? false),
  });
}

/** Polls fast while evaluation jobs are still open, slowly otherwise, so new results appear without a reload. */
export function useComparison(testSetId: number | null, enabled: boolean, poll: boolean) {
  return useQuery({
    queryKey: ["evaluation", "comparison", testSetId],
    queryFn: () => api<Comparison>(`/api/v1/evaluations/comparison${testSetId ? `?testSetId=${testSetId}` : ""}`),
    enabled,
    retry: false,
    refetchInterval: pollInterval(poll),
  });
}

export function useStreamingHealth(role: "ADMIN" | "DATA_SCIENTIST") {
  const prefix = role === "ADMIN" ? "/api/v1/admin" : "/api/v1/ds";
  return useQuery({
    queryKey: ["streaming", "health", role],
    queryFn: () => api<import("./types").StreamingHealthSnapshot>(`${prefix}/streaming-health`),
    refetchInterval: 10_000,
  });
}
