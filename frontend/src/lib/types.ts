// Shapes of the backend API (vn.hcmut.smartbus.*Dtos).

export type Role = "ADMIN" | "DATA_SCIENTIST";

export interface CurrentUser {
  username: string;
  displayName: string;
  role: Role;
}

export interface TokenResponse {
  accessToken: string;
  expiresAt: string;
  user: CurrentUser;
}

export interface FieldIssue {
  field: string | null;
  message: string;
}

export interface StationMarker {
  id: number;
  name: string;
  lat: number;
  lng: number;
}

export interface StationSummary extends StationMarker {
  address: string | null;
  routeCodes?: string[];
}

export interface RouteSummary {
  id: number;
  code: string;
  name: string;
  operatingStart: string | null;
  operatingEnd: string | null;
  ticketPrice: number | null;
  directionCount?: number;
}

export interface StopItem {
  seq: number;
  stationId: number;
  name: string;
  lat: number;
  lng: number;
  distanceM: number;
}

export interface DirectionDetail {
  direction: number;
  label: string;
  fromName: string;
  toName: string;
  path: string;
  stops: StopItem[];
  departures: string[];
}

export interface RouteDetail {
  id: number;
  code: string;
  name: string;
  routeType: string | null;
  operatorName: string | null;
  ticketPrice: number | null;
  distanceM: number | null;
  tripMinutes: string | null;
  headway: string | null;
  operatingStart: string | null;
  operatingEnd: string | null;
  color: string | null;
  directions: DirectionDetail[];
}

export interface StationRoute {
  routeId: number;
  code: string;
  name: string;
  direction: number;
  directionLabel: string;
  headsign: string;
  seq: number;
}

export interface StationDetail {
  id: number;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  routes: StationRoute[];
}

export interface LiveVehicle {
  plate: string;
  direction: number;
  lat: number;
  lng: number;
  speedKmh: number;
  observedAt: string;
  stale: boolean;
  nextStopSeq: number | null;
  nextStopName: string | null;
  validUntil: string;
  source: PositionSource;
}

export type PositionSource = "LIVE" | "SIMULATED" | "REPLAY" | "UNKNOWN";
export type EstimateState = "MINUTES" | "ARRIVING" | "UNAVAILABLE";
export type VehicleState = "OK" | "NO_POSITION" | "STALE_POSITION" | "MODEL_UNAVAILABLE" | "ROUTE_INACTIVE";

export interface StopPrediction {
  seq: number;
  stationId: number;
  stationName: string;
  state: EstimateState;
  minutes: number | null;
  plusMinusMinutes?: number | null;
  eta: string | null;
  scheduledEta?: string | null;
  externalEta?: string | null;
  message: string | null;
  etaAt: string | null;
}

export interface VehiclePredictions {
  plate: string;
  routeId: number | null;
  routeCode: string | null;
  direction: number | null;
  directionLabel: string | null;
  observedAt: string | null;
  state: VehicleState;
  message: string | null;
  modelCode: string | null;
  sourceLabel: string;
  stops: StopPrediction[];
  validUntil: string | null;
  source: PositionSource;
}

export interface Arrival {
  plate: string;
  state: EstimateState;
  minutes: number | null;
  plusMinusMinutes?: number | null;
  eta: string | null;
  observedAt: string;
  reason: string | null;
  etaAt: string | null;
  validUntil: string;
  source: PositionSource;
}

export interface ArrivalGroup {
  routeId: number;
  routeCode: string;
  routeName: string;
  direction: number;
  directionLabel: string;
  headsign: string;
  nextScheduledDeparture: string | null;
  arrivals: Arrival[];
  emptyMessage: string | null;
}

export interface StationArrivals {
  stationId: number;
  generatedAt: string;
  modelAvailable: boolean;
  groups: ArrivalGroup[];
}

// Admin: transit data

export type RecordStatus = "ACTIVE" | "INACTIVE";

export interface AdminRouteRow {
  id: number;
  code: string;
  name: string;
  status: RecordStatus;
  outboundStops: number;
  inboundStops: number;
  updatedAt: string;
  /** Per-direction summary for the "Lộ trình theo chiều" and "Lịch chạy" tabs. */
  directions?: AdminDirectionSummary[];
}

export interface AdminDirectionSummary {
  direction: number;
  label: string;
  firstStop: string | null;
  lastStop: string | null;
  stopCount: number;
  departureCount: number;
  firstDeparture: string | null;
  lastDeparture: string | null;
  headwayMinutes: number | null;
  /** False after "Ngừng sử dụng lộ trình" / "Ngừng sử dụng lịch chạy" for this direction. */
  stopsActive: boolean;
  scheduleActive: boolean;
}

export interface AdminDirectionState {
  direction: number;
  stopsActive: boolean;
  scheduleActive: boolean;
}

export interface AdminStop {
  seq: number;
  stationId: number;
  name: string;
  active: boolean;
}

export interface AdminRouteDetail {
  id: number;
  code: string;
  name: string;
  routeType: string | null;
  operatorName: string | null;
  ticketPrice: number | null;
  operatingStart: string | null;
  operatingEnd: string | null;
  status: RecordStatus;
  outbound: AdminStop[];
  inbound: AdminStop[];
  outboundDepartures: string[];
  inboundDepartures: string[];
  directionStates?: AdminDirectionState[];
}

export interface AdminStationRow {
  id: number;
  /** FR-07 station code: the official MCPT code for seeded stations, unique ignoring case. */
  code: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  status: RecordStatus;
  updatedAt: string;
  /** Codes of every route listing the station ("Tuyến đi qua"), numeric codes first. */
  routeCodes: string[];
}

export interface StationReferences {
  stationId: number;
  name: string;
  routes: { routeId: number; code: string; name: string; direction: number; directionLabel: string; seq: number }[];
}

export interface RouteForm {
  code: string;
  name: string;
  routeType: string;
  operatorName: string;
  ticketPrice: number | null;
  operatingStart: string;
  operatingEnd: string;
  outbound: { seq: number | null; stationId: number | null }[];
  inbound: { seq: number | null; stationId: number | null }[];
  outboundDepartures: string[];
  inboundDepartures: string[];
}

// Imports

export type ImportKind = "LEGACY_SEED" | "STATIONS_CSV" | "EVALUATION_DATA";
export type ImportStatus = "RUNNING" | "SUCCEEDED" | "FAILED";

export interface ImportRow {
  id: number;
  kind: ImportKind;
  source: string;
  startedAt: string;
  finishedAt: string | null;
  receivedCount: number;
  errorCount: number;
  status: ImportStatus;
  testSetCode: string | null;
  testSetVersion: number | null;
  createdBy: string;
}

export interface RecordError {
  lineNo: number | null;
  field: string | null;
  message: string;
}

export interface ImportDetail {
  job: ImportRow;
  /** Page `page` (from 0) of the stored errors, `pageSize` per page. */
  errors: RecordError[];
  page: number;
  pageSize: number;
  /** Lower than job.errorCount only for imports recorded before every error was kept. */
  storedErrors: number;
}

// Models and evaluation

export type ModelFamily = "RANDOM_FOREST" | "BASELINE";
export type ModelStatus = "PENDING_EVALUATION" | "EVALUATED" | "EVALUATION_FAILED";

export interface EvaluationSnapshot {
  testSetId: number;
  testSetCode: string;
  testSetVersion: number;
  mae: number | null;
  rmse: number | null;
  r2: number | null;
  sampleCount: number | null;
  finishedAt: string | null;
}

export interface ModelSummary {
  id: number;
  code: string;
  algorithm: string;
  family: ModelFamily;
  status: ModelStatus;
  statusReason: string | null;
  features: string[];
  dataVersion: string;
  pipelineVersion: string;
  trainedAt?: string | null;
  hyperparameters?: Record<string, unknown> | null;
  fileName?: string | null;
  uploadedBy: string;
  uploadedAt: string;
  active: boolean;
  activatable?: boolean;
  evaluation: EvaluationSnapshot | null;
}

export interface ModelDetail {
  summary: ModelSummary;
  packageSize: number;
  tripsSha256: string | null;
  trainingRows: number | null;
  libraryVersions: Record<string, string> | null;
  validationMetrics: Record<string, unknown> | null;
  evaluations: JobRow[];
}

export interface Check {
  label: string;
  passed: boolean;
  detail: string | null;
}

export interface ModelImportResult {
  fileName: string;
  sizeBytes: number;
  accepted: boolean;
  checks: Check[];
  model: ModelSummary | null;
  evaluationNote: string | null;
}

/** Background upload job (UC-07): poll until DONE (result) or FAILED (error). */
export interface ModelUploadJob {
  id: string;
  fileName: string;
  sizeBytes: number;
  status: "QUEUED" | "CHECKING" | "SAVING" | "DONE" | "FAILED";
  /** Packages before this one while it is queued. */
  ahead: number | null;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  result: ModelImportResult | null;
  error: string | null;
}

export interface ActivationRow {
  id: number;
  action: "ACTIVATE" | "ROLLBACK";
  previousCode: string | null;
  newCode: string;
  performedBy: string;
  performedAt: string;
  reason?: string | null;
}

export interface TestSetSummary {
  id: number;
  code: string;
  version: number;
  label: string;
  source: string;
  fileName: string;
  rowCount: number;
  tripCount: number;
  routeCount: number;
  timeFrom: string | null;
  timeTo: string | null;
  current: boolean;
  evaluationCount: number;
  createdBy: string;
  createdAt: string;
}

export type JobStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";

export interface JobRow {
  id: number;
  modelId: number;
  modelCode: string;
  algorithm: string;
  family: ModelFamily;
  testSetId: number;
  testSetCode: string;
  testSetVersion: number;
  testSetLabel: string;
  status: JobStatus;
  trigger: "MODEL_UPLOADED" | "TEST_SET_CURRENT";
  sampleCount: number | null;
  failedSampleCount: number | null;
  processedCount?: number | null;
  totalCount?: number | null;
  mae: number | null;
  rmse: number | null;
  r2: number | null;
  message: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface TestSetDetail {
  summary: TestSetSummary;
  columns: string[];
  preview: Record<string, string>[];
  evaluations: JobRow[];
}

export interface TestSetImportOutcome {
  accepted: boolean;
  importJobId: number;
  testSet: TestSetSummary | null;
  errorCount: number;
  errors: RecordError[];
}

export interface BreakdownBucket {
  segment: string;
  samples: number;
  mae: number;
  rmse: number;
  meanActual?: number | null;
  meanPredicted?: number | null;
}

export interface EvaluationBreakdown {
  byHourBand: BreakdownBucket[];
  byRoute: BreakdownBucket[];
  byHorizon: BreakdownBucket[];
  routeEquityGap?: number | null;
}

export interface ComparisonRow {
  modelId: number;
  modelCode: string;
  algorithm: string;
  family: ModelFamily;
  mae: number;
  rmse: number;
  r2: number;
  sampleCount: number;
  bestMae: boolean;
  finishedAt: string;
  breakdown?: EvaluationBreakdown | null;
}

export interface Comparison {
  testSet: TestSetSummary;
  rows: ComparisonRow[];
  baselineCount: number;
  complete: boolean;
  note: string | null;
}

export interface RouteDriftRow {
  routeId: number;
  routeCode: string;
  maeMin: number;
  baselineMaeMin: number;
  maeDriftMin: number;
  sampleCount: number;
  driftAlert: boolean;
  recentMaeSeries: number[];
}

export interface StreamingHealthSnapshot {
  generatedAt: string;
  sourceMode: string;
  activeVehicles: number;
  inputRowsPerSec: number;
  processedRowsPerSec: number;
  triggerLatencyP50Ms: number;
  triggerLatencyP95Ms: number;
  eventSkewP50Sec: number;
  eventSkewP95Sec: number;
  watermarkLateDrops: number;
  dlqCorruptCount: number;
  duplicateFilteredCount: number;
  okShare: number;
  offRouteShare: number;
  unknownVehicleShare: number;
  anyDriftAlert: boolean;
  driftRecommendation: string | null;
  routeDrift: RouteDriftRow[];
}
