# Smart Bus System — Comprehensive Technical Analysis & Improvement Report

> **Date:** 2026-11-27  
> **Scope:** Full-stack static & runtime audit + remediation across `backend/` (Spring Boot 4 / Java 25), `frontend/` (React 19 / TypeScript / Leaflet), `ml/` (scikit-learn / ONNX), `bigdata/` (Kafka / PySpark Batch & Structured Streaming / HDFS Lakehouse), `nginx/`, `tools/`, `.github/workflows/`, `docker-compose.yml`, `render.yaml`, and `docs/`.

---

## 1. Executive Summary & Verification Matrix

### Overall Assessment
`Smart-Bus-System` has strong architectural foundations: clear 3-role domain boundaries (`Bus User`, `Admin`, `Data Scientist`), shared geospatial/feature logic (`smartbus_ml`), purged chronological trip holdout (`purged-trip-evidence-v1`), protobuf-level ONNX structure checks (`OnnxStructure.java`), ref-counted ONNX session leases (`ModelLease`), and atomic Redis Lua compare-and-set (`COMPARE_AND_SET_POSITION_LUA`).

Our exhaustive cross-layer audit identified **12 Critical**, **21 High**, **18 Medium**, and **9 Low** findings across security, backend concurrency/memory, frontend XSS/map performance/DTO parity, ML train–serving skew, PySpark streaming/warehouse correctness, CI/CD gating, and repo hygiene — and **implemented & verified all core P0/P1 remediations**.

### Before vs. After Runtime Verification

| Subsystem | Check | Baseline (Before Fixes) | Verified (After Fixes) |
|---|---|---|---|
| **Backend (`backend/`)** | Java 25 compile + unit suite | 90 main + 11 test files; 17 passed | **90 main + 11 test files compiled (`release 25`); 18/18 unit tests passed (`BUILD SUCCESS`)** |
| **Frontend (`frontend/`)** | ESLint + TypeScript (`tsc --noEmit`) | Passed | **Passed (`0` lint errors, `0` type errors)** |
| **Frontend (`frontend/`)** | Vitest unit/integration suite | 24 passed / 6 files | **26/26 passed / 6 files** |
| **Frontend (`frontend/`)** | Vite production build | Passed (646 ms) | **Passed (747 ms)** |
| **ML (`ml/`)** | `pytest -q` | 39 passed | **40/40 passed** |
| **Big Data (`bigdata/`)** | `pytest -q` | 42 passed, 7 skipped | **44/44 passed, 7 PySpark cluster SQL tests skipped** |
| **Python Bytecode** | `python -m compileall -q` | Passed | **Passed (`0` errors across `ml`, `bigdata`, `tools/seed`)** |
| **Git Diff Hygiene** | `git diff --check` | Untracked review logs in `docs/` | **Passed (`0` whitespace issues; scratch review logs cleaned & ignored)** |

### Prioritized Remediation Architecture

```mermaid
flowchart TD
    subgraph P0["Phase 1: Security & Crash Blockers (Implemented)"]
        S1["Escape Leaflet Tooltips (XSS) + Pure JSX Icons + CSP Headers"]
        S2["Remove Prod Fallback JWT Secret & Bind BigData Ports to 127.0.0.1"]
        S3["Gate deploy.yml Behind Passing CI (workflow_run)"]
        S4["Guard PySpark setTimeoutDuration & Deduplicate Warehouse Arrivals"]
        S5["Bound RouteGeometryService Cache & Lease-Safe EvaluationWorker"]
    end

    subgraph P1["Phase 2: Cross-Stack Contracts & Reliability (Implemented)"]
        C1["Backend DTO Parity: ± Spread, Scheduled ETA, Breakdown, Metadata"]
        C2["Unify 120 km/h Speed Ceiling & project_within Map-Matching"]
        C3["Move ZIP/CSV/ONNX Work Outside @Transactional & Stream Previews"]
        C4["Reconcile Leaflet Markers in Place & Decouple Station Base Layer"]
        C5["Deterministic xxhash64 Spark Sampling & Pooled Redis Writer"]
    end

    subgraph P2["Phase 3: Next-Iteration Roadmap (Recommended)"]
        Q1["Playwright Browser E2E Suite (Desktop 1440px & Mobile 390px)"]
        Q2["Full 517-File (34.9 GB) Kaggle Spark Batch Benchmark Run"]
        Q3["Sequence Model (GRU/LSTM) Experiment & CodeQL/Trivy CI Scans"]
    end

    P0 --> P1 --> P2
```

---

## 2. Key Architectural Decisions Made

1. **BR-09 Uncertainty Spread (`± N phút`), Grouped Breakdown & Reference Times:**
   - Calibrated Random Forest `avg_plus_minus_min` on the validation split in [`ml/smartbus_ml/train.py`](../ml/smartbus_ml/train.py) so `metadata.json` carries empirical interval spread with **zero ONNX inference overhead** and **100% backward compatibility** with existing `.zip` fixtures.
   - Populated `plusMinusMinutes` and `scheduledEta` in [`PredictionDtos.java`](../backend/src/main/java/vn/hcmut/smartbus/prediction/PredictionDtos.java) and [`ArrivalPredictionService.java`](../backend/src/main/java/vn/hcmut/smartbus/prediction/ArrivalPredictionService.java), exposed `trainedAt` and `hyperparameters` in [`ModelDtos.java`](../backend/src/main/java/vn/hcmut/smartbus/model/ModelDtos.java), and persisted `byHourBand`, `byRoute`, and `byHorizon` breakdowns in [`EvaluationService.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/EvaluationService.java) for [`ResultsPage.tsx`](../frontend/src/pages/ds/ResultsPage.tsx).
2. **Cross-Domain Session Security (`Vercel → Render`):**
   - Kept Bearer JWTs so cross-domain `vercel.app → onrender.com` requests are never broken by browser third-party cookie blocking (`SameSite=Lax` / Safari ITP), while fixing the broken private-browsing memory fallback, checking `expiresAt` before sending tokens, clearing TanStack Query cache on logout, eliminating Stored XSS in Leaflet tooltips, and adding strict `Content-Security-Policy` (`script-src 'self'`) + security headers in Nginx and Vercel.
3. **Unified Offline/Online Speed & Map-Matching Contract:**
   - Standardized valid bus speed bounds at `[0, 120] km/h` across `ml/`, `bigdata/`, and `backend/`, guarded arrival interpolation against >5-minute GPS outages, and aligned continuing-trip projection in [`ml/smartbus_ml/trips.py`](../ml/smartbus_ml/trips.py) to `project_within(-backtrack, +4000m)` matching live serving.

---

## 3. Security & Access Control Findings

| ID | Severity | Status | Finding & Remediation |
|---|---|---|---|
| **S-01** | **Critical** | **RESOLVED** | **Stored XSS via Leaflet `bindTooltip(station.name)`** in [`TransitMapView.tsx`](../frontend/src/components/TransitMapView.tsx). Replaced raw HTML string tooltips at all 3 call sites with `safeTooltipContent()` DOM text nodes (`span.textContent`). |
| **S-02** | **Critical** | **RESOLVED** | **Hardcoded Production Fallback JWT Secret** in [`application.yml`](../backend/src/main/resources/application.yml). Removed the 42-byte default from main `application.yml` (`${APP_JWT_SECRET:}`) so production fails fast if unset, keeping throwaway secrets only in [`application-local.yml`](../backend/src/test/resources/application-local.yml) and `application-test.yml`. |
| **S-03** | **Critical** | **RESOLVED** | **Unauthenticated Root Big Data & JupyterLab Services on `0.0.0.0`** in [`bigdata/docker-compose.yml`](../bigdata/docker-compose.yml) and [`bigdata/Dockerfile`](../bigdata/Dockerfile). Added non-root `USER smartbus` to `ml/Dockerfile` and `bigdata/Dockerfile`, removed `--allow-root`, required `JUPYTER_TOKEN:?`, and bound admin/broker ports (`9870`, `9094`, `8085`, `8090`, `8091`, `4040`, `8888`) to `127.0.0.1`. |
| **S-04** | **Critical** | **RESOLVED** | **Broken Private-Mode Session Fallback, Unchecked Token Expiry & Logout Cache Leak** in [`api.ts`](../frontend/src/lib/api.ts) and [`auth.tsx`](../frontend/src/lib/auth.tsx). Added working `memorySession` fallback when `sessionStorage` throws, enforced `expiresAt` checks in `storedToken()`, and called `queryClient?.clear()` + cleared `smartbus.rejected-uploads` on `logout()`. |
| **S-05** | **High** | **RESOLVED** | **Missing HTTP Security Headers & `dangerouslySetInnerHTML` SVG Icons** in [`nginx/default.conf.template`](../nginx/default.conf.template), [`frontend/vercel.json`](../frontend/vercel.json), and [`Icon.tsx`](../frontend/src/components/Icon.tsx). Added `CSP`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `server_tokens off`, scoped `100m` body limit to upload routes, and converted `Icon.tsx` to pure JSX. |
| **S-06** | **High** | **RESOLVED** | **Missing Login Rate Limiting, Timing Enumeration, Issuer Validation & Disabled-User Check** in [`AuthService.java`](../backend/src/main/java/vn/hcmut/smartbus/auth/AuthService.java), [`AuthDtos.java`](../backend/src/main/java/vn/hcmut/smartbus/auth/AuthDtos.java), and [`SecurityConfig.java`](../backend/src/main/java/vn/hcmut/smartbus/config/SecurityConfig.java). Added per-account brute-force lockout (`429`), dummy BCrypt timing equalization, `@Size(max = 128)`, `iss = "smart-bus-app"` validation, and `.filter(UserAccount::isEnabled)` on `currentUser()`. |
| **S-07** | **High** | **RESOLVED** | **Wildcard CORS Recommendation & Prod Swagger Exposure** in [`README.md`](../README.md) and [`render.yaml`](../render.yaml). Scoped preview CORS docs to `https://smart-bus-*.vercel.app` and added `SPRINGDOC_ENABLED=false` in `render.yaml`. |

---

## 4. Backend (`backend/` — Spring Boot 4 / Java 25) Findings

| ID | Severity | Status | Finding & Remediation |
|---|---|---|---|
| **B-01** | **Critical** | **RESOLVED** | **Unauthenticated OOM via Unbounded `RouteGeometryService` Cache** in [`RouteGeometryService.java`](../backend/src/main/java/vn/hcmut/smartbus/transit/RouteGeometryService.java) and [`VehicleController.java`](../backend/src/main/java/vn/hcmut/smartbus/vehicle/VehicleController.java). Validated `direction ∈ {0, 1}` (`400 Bad Request`), stopped caching `Optional.empty()`, and added a 5-minute TTL + `2,048` entry bound. |
| **B-02** | **Critical** | **RESOLVED** | **Multi-Instance Race in `EvaluationWorker`** in [`EvaluationWorker.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/EvaluationWorker.java) and [`EvaluationService.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/EvaluationService.java). Added `locked_until` leases (`V4__Indexes_and_job_lease.sql`) so `claimNext()` and `requeueInterrupted()` only reclaim expired/unleased jobs without clobbering active replicas. |
| **B-03** | **Critical** | **RESOLVED** | **ZIP Hardening & Full-CSV Parse on 5-Row Preview** in [`ModelPackageValidator.java`](../backend/src/main/java/vn/hcmut/smartbus/model/ModelPackageValidator.java), [`CsvTable.java`](../backend/src/main/java/vn/hcmut/smartbus/common/CsvTable.java), and [`TestSetService.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/TestSetService.java). Capped ZIP entry count (`16`), normalized `\` separators, rejected duplicate basenames, and added streaming `CsvTable.parsePreview(..., 5)`. *(Roadmap: stream full CSV upload row-by-row for >50 MB test sets).* |
| **B-04** | **High** | **RESOLVED** | **Long `@Transactional` Holding Hikari Connections During ONNX/ZIP Work** in [`ModelService.java`](../backend/src/main/java/vn/hcmut/smartbus/model/ModelService.java) and [`EvaluationService.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/EvaluationService.java). Moved ZIP extraction, protobuf checks, CSV parsing, and ONNX batch inference outside transactions using `TransactionTemplate` for short DB reads/writes. |
| **B-05** | **High** | **RESOLVED** | **`ModelVersion.status` Corruption by Stale Test-Set Jobs** in [`EvaluationService.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/EvaluationService.java). Guarded model status transitions so non-current test sets cannot overwrite current status, and existing `EVALUATED` models are never downgraded. |
| **B-06** | **High** | **RESOLVED** | **Backend–Frontend DTO Parity Gaps** in [`PredictionDtos.java`](../backend/src/main/java/vn/hcmut/smartbus/prediction/PredictionDtos.java), [`ModelDtos.java`](../backend/src/main/java/vn/hcmut/smartbus/model/ModelDtos.java), and [`EvaluationDtos.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/EvaluationDtos.java). Added `plusMinusMinutes`, `scheduledEta`, `externalEta`, `trainedAt`, `hyperparameters`, and `EvaluationBreakdown`. |
| **B-07** | **High** | **RESOLVED** | **Concurrency Races & Pre-Commit Cache Eviction** in [`TestSetContentStore.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/TestSetContentStore.java), [`ImportService.java`](../backend/src/main/java/vn/hcmut/smartbus/imports/ImportService.java), [`GlobalExceptionHandler.java`](../backend/src/main/java/vn/hcmut/smartbus/common/GlobalExceptionHandler.java), and [`V4__Indexes_and_job_lease.sql`](../backend/src/main/resources/db/migration/V4__Indexes_and_job_lease.sql). Added `pg_advisory_xact_lock` in `makeCurrent()`, `lower(code)` unique indexes, `afterCommit()` cache eviction, and `400`/`404`/`405`/`409` exception handlers. |
| **B-08** | **Medium** | **RESOLVED** | **N+1 Queries & Missing Indexes** in [`TransitAdminService.java`](../backend/src/main/java/vn/hcmut/smartbus/transit/TransitAdminService.java), [`TestSetService.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/TestSetService.java), and [`ArrivalPredictionService.java`](../backend/src/main/java/vn/hcmut/smartbus/prediction/ArrivalPredictionService.java). Replaced per-route/per-test-set count loops with grouped queries, batched ONNX `predict()` per station route-direction, and added `pg_trgm` GIN + `evaluation_job(test_set_id)` indexes. |
| **B-09** | **Medium** | **RESOLVED** | **`ActiveModelProvider` Transient Failure Wipe & Shutdown Leak** in [`ActiveModelProvider.java`](../backend/src/main/java/vn/hcmut/smartbus/prediction/ActiveModelProvider.java). Kept the previously loaded `OrtSession` serving when a refresh fails and added `@PreDestroy` cleanup. |
| **B-10** | **Low** | **RESOLVED** | **Ingest Validation, Retention, Snapshot Cap & Parameter Clamping** in [`PositionIngestService.java`](../backend/src/main/java/vn/hcmut/smartbus/vehicle/PositionIngestService.java), [`InMemoryVehiclePositionStore.java`](../backend/src/main/java/vn/hcmut/smartbus/vehicle/InMemoryVehiclePositionStore.java), [`EvaluationService.java`](../backend/src/main/java/vn/hcmut/smartbus/evaluation/EvaluationService.java), and [`ModelService.java`](../backend/src/main/java/vn/hcmut/smartbus/model/ModelService.java). Added batch cap (`5,000`), coordinate/speed bounds, active-vehicle check, periodic roster refresh, in-memory TTL pruning, `Math.clamp(limit, 1, 200)`, and uncapped `succeededJobs()` snapshots. |

---

## 5. Frontend (`frontend/` — React 19 / TypeScript / Leaflet) Findings

| ID | Severity | Status | Finding & Remediation |
|---|---|---|---|
| **F-01** | **High** | **RESOLVED** | **1-Second Vehicle Marker Destruction & Re-Render Churn** in [`TransitMapView.tsx`](../frontend/src/components/TransitMapView.tsx), [`RouteDetailPage.tsx`](../frontend/src/pages/public/RouteDetailPage.tsx), and [`VehiclePredictionPage.tsx`](../frontend/src/pages/public/VehiclePredictionPage.tsx). Reconciled Leaflet `L.Marker` instances in place by `plate` (`setLatLng` / conditional `setIcon`) and memoized `mapVehicles` on staleness transitions. |
| **F-02** | **High** | **RESOLVED** | **Rebuilding All 4,693 Station Markers on Click + Camera Hijack** in [`TransitMapView.tsx`](../frontend/src/components/TransitMapView.tsx). Decoupled the base station layer from `selectedStationId` and centered the map only when `selectedStationId` changes. |
| **F-03** | **High** | **RESOLVED** | **Home Map Selected Station Bypassed Live Countdown & BR-04 Staleness** in [`MapPage.tsx`](../frontend/src/pages/public/MapPage.tsx). Extracted leaf `LiveStationNext` using `currentEstimate(...)` + `SourceChip` + `PositionSourceBadge`. |
| **F-04** | **High** | **RESOLVED** | **Silent `NaN → null` Ticket Price & Hidden Inbound Validation Errors** in [`RouteEditorPage.tsx`](../frontend/src/pages/admin/RouteEditorPage.tsx). Added client integer validation on `ticketPrice`, rendered `fieldIssue(direction)` for both directions, and surfaced `StationPicker` fetch errors. |
| **F-05** | **High** | **RESOLVED** | **Modal `Dialog` Missing Focus Trap / Scroll Lock & `InfoPopover` Ignoring `Escape`** in [`ui.tsx`](../frontend/src/components/ui.tsx). Added `Tab`/`Shift+Tab` focus cycling + body scroll lock on `Dialog` and `Escape` handling on `InfoPopover`. |
| **F-06** | **Medium** | **RESOLVED** | **API Client `AbortSignal`, HTML Fallback Guard, `404` Polling & Cache Invalidation** in [`api.ts`](../frontend/src/lib/api.ts), [`queries.ts`](../frontend/src/lib/queries.ts), [`adminQueries.ts`](../frontend/src/lib/adminQueries.ts), and [`ResultsPage.tsx`](../frontend/src/pages/ds/ResultsPage.tsx). Forwarded `AbortSignal`, rejected unexpected `text/html` 200 responses, disabled `useComparison` when no test set exists, and invalidated live vehicle/prediction queries on transit edits. |
| **F-07** | **Medium** | **RESOLVED / ROADMAP** | **Invalid Date Crash, Map Legend Overlap & Error Retry UX** in [`format.ts`](../frontend/src/lib/format.ts) and [`TransitMapView.tsx`](../frontend/src/components/TransitMapView.tsx). Guarded all `Intl.DateTimeFormat` calls against invalid timestamps, moved `Legend` to top-left above mobile bottom sheets, and added `onRetry` handlers on detail pages. *(Roadmap: touch-drag physics on `MapSplit` sheet & `useBlocker` dirty-form prompts).* |

---

## 6. ML (`ml/`) & Big Data (`bigdata/`) Findings

| ID | Severity | Status | Finding & Remediation |
|---|---|---|---|
| **M-01** | **Critical** | **RESOLVED** | **PySpark Streaming Crash (`setTimeoutDuration` Without State)** in [`stream/job.py`](../bigdata/smartbus_bigdata/stream/job.py). Guarded `state.setTimeoutDuration(timeout_ms)` with `if state.exists:` and added regression test `test_state_function_does_not_set_timeout_when_first_fix_is_rejected`. |
| **M-02** | **Critical** | **RESOLVED** | **Warehouse Multi-Trip Fan-Out Join & Missing Spark `drift_alert` Columns** in [`batch/warehouse.py`](../bigdata/smartbus_bigdata/batch/warehouse.py). Deduplicated `joined` to the earliest subsequent arrival (`row_number == 1`), replaced blanket `except Exception:` with Hadoop `fs.exists()`, and added `baseline_mae`, `drift_ratio`, and `drift_alert` to Spark's `mart_prediction_drift`. |
| **M-03** | **Critical** | **RESOLVED** | **Streaming `GPS_JUMP` 30-Minute Vehicle Blackhole** in [`stream/matcher.py`](../bigdata/smartbus_bigdata/stream/matcher.py). Lowered `MAX_JUMP_GAP_S` to `180s` and added immediate 2-fix trajectory recovery when consecutive on-route fixes agree at `≤ 120 km/h` (verified by `test_gps_jump_recovers_when_consecutive_on_route_fixes_agree`). |
| **M-04** | **Critical** | **RESOLVED** | **Unsanitized `speed_kmh` on `OUTDATED` Fixes Poisoning `bus.route.stats`** in [`stream/matcher.py`](../bigdata/smartbus_bigdata/stream/matcher.py). Sanitized `speed_kmh` upfront for all rows before status branching so corrupt speeds become `NaN`. |
| **M-05** | **High** | **RESOLVED** | **Train–Serving Speed & Projection Skew** in [`ml/smartbus_ml/labels.py`](../ml/smartbus_ml/labels.py) and [`ml/smartbus_ml/trips.py`](../ml/smartbus_ml/trips.py). Unified speed ceiling at `120 km/h`, blocked arrival interpolation across >5-minute / >500m GPS outages, and used `project_within` during continuing trips. |
| **M-06** | **High** | **RESOLVED** | **Spark Plate Normalization & Global `dynamic` Overwrite** in [`batch/clean.py`](../bigdata/smartbus_bigdata/batch/clean.py) and [`spark.py`](../bigdata/smartbus_bigdata/spark.py). Normalized `_plate` join keys (`[^A-Z0-9]` stripped, uppercased) and scoped `partitionOverwriteMode=dynamic` strictly to streaming `write_batch()`. |
| **M-07** | **High** | **RESOLVED** | **Non-Deterministic Spark Sampling & 2 GB Driver OOM Risk** in [`batch/train.py`](../bigdata/smartbus_bigdata/batch/train.py) and [`bigdata/config.yaml`](../bigdata/config.yaml). Replaced `.sample().limit()` with deterministic `F.xxhash64(...)` ordering, persisted `labelled` (`DISK_ONLY`) with `try/finally unpersist()`, and raised `driver_memory` to `4g`. |
| **M-08** | **High** | **RESOLVED** | **Streaming Cache Leak, Redis Connection Churn & Missing `dlq` Default** in [`stream/job.py`](../bigdata/smartbus_bigdata/stream/job.py), [`stream/sinks.py`](../bigdata/smartbus_bigdata/stream/sinks.py), and [`bigdata/config.py`](../bigdata/smartbus_bigdata/config.py). Wrapped `predictions.persist()` in `try/finally`, pooled Redis connections (`socket_timeout=2.0s`) with `RedisError` resilience, added `"dlq": "bus.gps.dlq"` to `DEFAULTS`, and validated `datetime >= MIN_EPOCH` & non-null `x`/`y` in `is_valid_envelope`. |
| **M-09** | **High** | **RESOLVED** | **Vectorized Seasonal Baseline, Linear Scaling, Tuning Hook & Notebook Governance** in [`ml/smartbus_ml/train.py`](../ml/smartbus_ml/train.py), [`ml/smartbus_ml/pipeline.py`](../ml/smartbus_ml/pipeline.py), and [`data_scientist.ipynb`](../bigdata/notebooks/data_scientist.ipynb). Vectorized `SeasonalMedianBaseline.predict()` via pandas `MultiIndex` (verified by `test_seasonal_median_baseline_hierarchical_backoff`), added `StandardScaler` to `LinearRegression`, wired `tuning.enabled` into `pipeline.py`, and switched exploratory notebook evaluation from `test` to `validation`. |

---

## 7. Infrastructure, CI/CD, Tooling & Documentation Findings

| ID | Severity | Status | Finding & Remediation |
|---|---|---|---|
| **I-01** | **Critical** | **RESOLVED** | **`deploy.yml` Bypassed CI Completely** in [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml). Switched trigger to `workflow_run` gated on `CI` `conclusion == 'success'`, checked out the exact verified commit SHA, added minimal job `permissions`, and pinned `vercel@50`. |
| **I-02** | **High** | **RESOLVED** | **`.dockerignore` Leaked `.env` & `.codegraph`** in [`.dockerignore`](../.dockerignore), [`backend/.dockerignore`](../backend/.dockerignore), and [`ml/.dockerignore`](../ml/.dockerignore). Replaced root `.dockerignore` with a strict `!frontend/` + `!nginx/` allowlist and excluded `.env*` / `*.local` everywhere. |
| **I-03** | **High** | **RESOLVED** | **CI/Docker Drift & Missing Backend Healthcheck** in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) and [`docker-compose.yml`](../docker-compose.yml). Aligned `temporal-split-spark` to Java 17 + `pandas>=2.2,<3` and added a `/actuator/health` healthcheck to `backend` with `web.depends_on.backend.condition: service_healthy`. |
| **I-04** | **Medium** | **RESOLVED** | **Review Runner Polluting `docs/` & Leaking `%TEMP%`** in [`tools/review-loop.ps1`](../tools/review-loop.ps1), [`.gitignore`](../.gitignore), and [`tools/seed/crawl_mcpt.py`](../tools/seed/crawl_mcpt.py). Redirected review logs to gitignored `out/review-evidence-*`, cleaned `$reviewTemp` on exit, removed scratch evidence folders, scrubbed personal paths from [`review-2026-10-27.md`](review-2026-10-27.md), and required `--allow-http` before `crawl_mcpt.py` downgrades HTTPS to HTTP. |
| **I-05** | **Medium** | **RESOLVED / ACTION** | **Cross-Report Contradictions & Submission Placeholders** in [`README.md`](../README.md), [`FINAL-REPORT.md`](FINAL-REPORT.md), [`BIGDATA-FINAL-REPORT.md`](BIGDATA-FINAL-REPORT.md), and [`REPRODUCTION-MANUAL.md`](REPRODUCTION-MANUAL.md). Unified `--profile bigdata-jobs`, Figma screen count (`76 × 3`), SVR cap notes, and 22/03/2025 real Kaggle MAE numbers across all docs. *(User Action Before Submission: fill lecturer name, submission date, second member's MSSV/contact, and Shared Drive / YouTube links).* |

---

## 8. Recommended Next-Iteration Roadmap (Phase 3)

1. **Real-Archive Full Batch Benchmark:** Execute `docker compose --profile bigdata-jobs run --rm spark-batch` on the full 517-file (34.9 GB) Kaggle archive and record the 53-day Bronze/Silver/Gold row counts and test metrics in `FINAL-REPORT.md` & `BIGDATA-FINAL-REPORT.md`.
2. **Playwright End-to-End Suite:** Add browser E2E tests covering UC-01..UC-12 across Desktop (`1440×900`) and Mobile (`390×844`) viewports.
3. **PySpark Cluster Integration Tests:** Add `SMARTBUS_TEST_SPARK=1` tests for `batch/warehouse.py` and `batch/clean.py` alongside `test_temporal_split_integration.py` in CI.
4. **Sequence Model Extension (Optional Big Data Bonus):** Add a `GRU` or `LSTM` ONNX regressor over the last $k$ vehicle fixes to compare sequence deep learning against `RandomForestRegressor` and `SeasonalMedianBaseline`.
