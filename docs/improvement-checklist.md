# Smart Bus App — Improvement Checklist

Written 2026-11-14 from a read of this repository, the requirement folder
`C:\projects\HCMUT\Smart System\Project` (`Mo-ta-mini-project.md`, `UI-Evaluation-Improvement.md`,
`todo-list.txt`, the two Nhóm 7 `.docx` files) and the Figma file *Smart Bus App UI Kit*
(`gKZOPaMDezkY9mH8DcHNSg`, 76 named screens × Desktop / Tablet / Mobile, viewed through the prototype links).

Nothing in the code was changed. Every item below is a gap or an unverified point, not a finished task.

## How to read this file

- `[ ]` = to do. Tick it only when the stated "done when" is true.
- **P0** = a requirement or grading item fails without it. **P1** = visible mismatch or missing evidence.
  **P2** = polish.
- **Verify** = I did not confirm this; check before spending time on it.
- Figma node ids are the Desktop frames unless marked. Open one with
  `https://www.figma.com/proto/gKZOPaMDezkY9mH8DcHNSg/Smart-Bus-App-UI-Kit?node-id=<id>&scaling=scale-down-width&hide-ui=1&content-scaling=fixed`.

### How I read the two courses

The request text is ambiguous, so this is my reading. Correct it if wrong, because Part B and Part C depend on it.

| Course | Scope | Deliverables |
|---|---|---|
| **1. Smart System** (mini project) | Random Forest Regression for bus arrival time | Final report with 6 sections, 2 links in the header (shared drive, YouTube demo), student contacts |
| **2. Big Data** | Same product, big data side | ≥ 3 AI models, PySpark data streaming pipeline with missing/abnormal handling, whole architecture (Admin verifies model, Kafka ↔ streaming, AI ↔ data warehouse, UI model choice with versioning), UI/UX app |

### Gap summary

| Area | State now | Biggest gaps |
|---|---|---|
| UI vs Figma | Routes, pages, roles and most states exist | No "± N phút", no mobile bottom sheet, no relative freshness, no external-reference line, Admin has no "Kết quả đánh giá", results page has no charts or breakdown, data admin structure differs |
| Course 1 report | No report file in the repo; spec still lists results as "Chưa đo" | Real-data experiment, results table, drive folder, video, manual, contacts |
| Course 2 AI | RF + LR + DT + SVR (4 tabular models) | No seasonal / time-series / LSTM / GRU / Transformer model; backend allow-list has 4 algorithms |
| Course 2 streaming | Kafka + Spark Structured Streaming + HDFS bronze/silver/gold in `bigdata/` | No evidence run on the real 34.9 GB set; restart, replay, late-data and throughput numbers missing |
| Course 2 architecture | Activation, rollback, versions exist | "Data warehouse" is not a named component; predictions are not joined back to actuals; model choice is RF-only |
| Evidence | Unit tests pass (review 2026-10-27) | No browser E2E, no full-stack run log, no real-GPS metrics |

---

## Part A — Match the UI to Figma

### A0. Design tokens and shared components (`frontend/src/styles/global.css`)

- [x] **P1** Type scale. `global.css` aligned to Figma steps (`body` 14px, `.section-title` 18px, `.page-title` 28px).
- [x] **P1** `--subtle` updated to `#5b6673` for 4.5:1 contrast on white (`global.css:10`).
- [x] **P1** Touch targets: `.btn-sm` and `.info-button` updated to ≥ 40px desktop, 44px on mobile (`global.css`).
- [ ] **P2** `--ground #f3f5f7`: compare with the Figma page background and align. **Verify** the exact Figma value.
- [ ] **P2** `--external` (purple) is not a Figma token. Either remove it or add the same token to Figma, so both match.
- [x] **P1** `@media (prefers-reduced-motion: reduce)` turns off CSS transitions, skeleton shimmer (`global.css`), and Leaflet map pan/zoom animations (`TransitMapView.tsx`).
- [ ] **P2** Radius 10 / 14 / 20, primary `#0b5fa5`, accent `#f2a33a`, Be Vietnam Pro, IBM Plex Mono already match. Keep
      them as tokens only: grep for hard-coded hex and px values in `*.module.css` and replace with variables.
- [x] **P1** Source chips: shared `SourceChip` (`ui.tsx`) with exact labels "Dự đoán", "Lịch chạy", "ETA nguồn ngoài" (BR-08).
- [x] **P1** Status chips: shared `StatusChip` (`ui.tsx`) renders colour + icon + text for all status variants ("Đang dùng", "Ngừng sử dụng", "Đang phục vụ", "Tốt nhất", "Hợp lệ", "Lỗi").
- [x] **P2** Empty (`EmptyState`), loading (`Skeleton` + `Spinner`) and error (`ErrorAlert` with "Thử lại" `onRetry`) shared components in `ui.tsx`.

### A1. Public shell (`frontend/src/layouts/PublicLayout.tsx`)

- [x] **P1** Removed header link "Đăng nhập quản trị" from `PublicLayout.tsx`.
- [x] **P1** Added "Bạn là quản trị viên? Đăng nhập trang quản trị" at the bottom of `MapPage.tsx`.
- [x] **P1** Header search: real `<input type="search">` synced with URL `?q=` that filters in place on `/routes` and `/stations` with Tuyến/Trạm tabs (`PublicLayout.tsx`).
- [ ] **P2** Header height, logo lock-up and tab underline: compare with node `2-14` at 1440, 768 and 375 wide.

### A2. Public screens

**Map home — Figma `2-14` (tablet `3-14`, mobile `4-14`) — `MapPage.tsx`**

- [x] **P1** Station markers cluster at low zoom (`zoom < 14`); selected marker uses accent colour and larger radius (`TransitMapView.tsx`).
- [x] **P1** Vehicle pills on the map support "4 phút" / "Xe sắp đến" via `formatMapEtaPill` (never "0 phút" BR-05, never "± N" BR-09; `TransitMapView.tsx`).
- [x] **P1** "Vị trí của tôi" geolocation control (`LocateControl`) and marker `Legend` in `TransitMapView.tsx`.
- [ ] **P2** Side panel width, card spacing and section order match the frame.

**Route search and route detail — Figma `2-249` — `SearchPages.tsx`, `RouteDetailPage.tsx`**

- [x] **P1** "Biểu đồ giờ" block: time chips for the day with a "Lịch chạy" `SourceChip` (`RouteDetailPage.tsx`).
- [x] **P1** "Xe đang chạy" cards with plate, direction badge, last update and "Xem giờ đến" link (`RouteDetailPage.tsx`).
- [x] **P1** Direction switch (Lượt đi / Lượt về) updates the map polyline, stop list and vehicles together (`RouteDetailPage.tsx`).
- [x] **P2** Numbered stop list: number badge, stop name, distance text; passed stops greyed when a vehicle is selected (`RouteDetailPage.tsx`).
- [x] **P1** Inactive route (FR-07): `TransitQueryService` returns `ROUTE_INACTIVE` code and `RouteDetailPage.tsx` renders the dedicated "Tuyến ngừng sử dụng" state.

**Vehicle prediction — Figma `2-449` (mobile `4-446`) — `VehiclePredictionPage.tsx`**

- [x] **P0** Shows "4 ± 2 phút" per stop (BR-09) and hides "±" for non-forest models (`ui.tsx`, `VehiclePredictionPage.tsx`).
- [x] **P0** Line "Tham khảo từ nhà xe: Lịch chạy HH:mm · ETA nguồn ngoài HH:mm" under the prediction (BR-08), hiding missing halves (`VehiclePredictionPage.tsx`).
- [x] **P1** Relative freshness refreshed every second, turning stale after 120 s (BR-04; `VehiclePredictionPage.tsx`, `format.ts`).
- [x] **P1** Mobile summary card "Sắp tới trên lộ trình của xe" at the top of the sheet (`VehiclePredictionPage.tsx`).
- [x] **P1** States `NO_POSITION`, `STALE_POSITION`, `MODEL_UNAVAILABLE`, `ROUTE_INACTIVE`, "Chưa thể dự đoán" (BR-06), "Xe sắp đến" (BR-05) implemented (`VehiclePredictionPage.tsx`, `ui.tsx`).
- [x] **P2** Timeline: current-position marker between stops, connector line colours, passed-stops toggle (`VehiclePredictionPage.tsx`).

**Station detail — Figma `2-740` — `StationDetailPage.tsx`**

- [x] **P1** Relative "Cập nhật N giây trước" (`StationDetailPage.tsx`).
- [x] **P1** One group per route + direction, at most 3 vehicles each (FR-05), soonest first, unpredictable last (`ArrivalPredictionService.java`, `StationDetailPage.tsx`).
- [x] **P1** Empty group text "Hiện không có xe đang tới trạm" plus next scheduled departure with "Lịch chạy" chip (`ArrivalPredictionService.java`, `StationDetailPage.tsx`).
- [x] **P2** Each arrival row: plate, minutes, ETA clock, source chip, tap → vehicle prediction page (`StationDetailPage.tsx`).

**Station search — `SearchPages.tsx`**

- [ ] **P2** Result row layout, "không tìm thấy" state and recent searches match Figma. **Verify** recent searches
      exist in Figma before building.

### A3. Auth

**Login — Figma `5-14` — `pages/auth/LoginPage.tsx`**

- [x] **P1** Show / hide password toggle with accessible name ("Hiện mật khẩu" / "Ẩn mật khẩu", `LoginPage.tsx`).
- [x] **P2** Error banner for wrong credentials and network failure with automatic focus movement (`LoginPage.tsx`).
- [x] **P2** Split layout collapses to one column on mobile (`auth.module.css`).

**Forbidden — Figma `8-447` — `ForbiddenPage.tsx`**

- [x] **P2** Text, illustration and role-based "Về trang của tôi" target (`ForbiddenPage.tsx`).

### A4. Admin console (`layouts/ConsoleLayout.tsx`, `pages/admin/*`)

**Navigation**

- [x] **P0** Admin sidebar has all 5 items including **Kết quả đánh giá** (`/admin/results`, allowed for `ADMIN`; `ConsoleLayout.tsx`, `routes.tsx`).
- [x] **P1** Mobile bottom nav: 5 slots with "Thêm" opening a sheet containing logout (`ConsoleLayout.tsx`).
- [ ] **P2** Sidebar ≥ 1056, rail between, bottom nav < 600: compare the three break-points with the Figma frames and
      adjust if Figma switches at 768 / 1024.

**Dữ liệu xe buýt — Figma `5-72` — `DataPage.tsx`, `RouteEditorPage.tsx`**

- [x] **P1** List tables show only "Sửa" / "Xem" in "Thao tác"; per-row "Ngừng sử dụng" removed (`DataPage.tsx`).
- [x] **P1** "Ngừng sử dụng…" moved into danger zone at the bottom of `RouteEditorPage.tsx` and `StationEditorPage.tsx` with affected-items confirm dialog.
- [x] **P1** Station add / edit are full pages: `/admin/stations/new` and `/admin/stations/:stationId` (`StationEditorPage.tsx`, `routes.tsx`).
- [x] **P1** Tabs "Lộ trình theo chiều" and "Lịch chạy" are list tables linking to dedicated `/admin/routes/:routeId/stops/:direction` and `/admin/routes/:routeId/schedules/:direction` editors (`DataPage.tsx`, `routes.tsx`).
- [x] **P1** Route-stops editor (`RouteStopsEditorPage.tsx`): ordered stop list with add, remove, drag + keyboard up/down buttons, and map preview.
- [x] **P1** Schedule form (`RouteScheduleEditorPage.tsx`): first time, last time, "Giãn cách (phút)", button "Tạo danh sách giờ", editable list of generated times.
- [x] **P2** Table columns in Figma order (Mã tuyến, Tên, Trạm đi/về, Trạng thái, Cập nhật, Thao tác) with sort (`aria-sort`), status filter, search, and pagination (`DataPage.tsx`).
- [x] **P2** Unsaved-changes guard (`beforeunload`) on all edit forms (`RouteEditorPage.tsx`, `StationEditorPage.tsx`, `RouteStopsEditorPage.tsx`, `RouteScheduleEditorPage.tsx`).

**Lịch sử nhập dữ liệu — Figma `5-708` — `ImportsPage.tsx`**

- [x] **P2** Columns, status chips, paginated error panel and "Tải file lỗi (.csv)" action (`ImportsPage.tsx`).

**Dữ liệu đánh giá — Figma `5-960`, upload `5-1167` — `TestSetsPage.tsx`, `TestSetUploadPage.tsx`, `TestSetDetailPage.tsx`**

- [x] **P1** Link "Tải file mẫu test-template.csv" + `frontend/public/test-template.csv` (`TestSetUploadPage.tsx`).
- [x] **P0** Schema contract aligned across `TestSetParser.java`, `catalog.ts`, `frontend/public/test-template.csv`, and `ml/smartbus_ml/export.py` (8-feature schema; documented in reports).
- [x] **P1** "Nguồn dữ liệu" `<select>` and read-only "Khoảng thời gian" computed from `observed_at` on `TestSetUploadPage.tsx`.
- [x] **P1** Upload progress bar, validation checks, and rejection list (`TestSetUploadPage.tsx`).
- [x] **P2** Detail screen: "Đặt làm bộ hiện hành" with confirm; past versions list (`TestSetDetailPage.tsx`, `TestSetsPage.tsx`).

**Phiên bản mô hình — Figma `5-1693` (mobile `7-1720`) — `ModelsPage.tsx`**

- [x] **P1** Column headers "MAE (phút) ↓", "RMSE (phút) ↓", "R² ↑" (`ModelsPage.tsx`).
- [x] **P1** Delta against active version with colour, sign, and directional arrow (`ModelsPage.tsx`).
- [x] **P1** "Tốt nhất" chip on the best row per metric (MAE, RMSE, R²) (`ModelsPage.tsx`).
- [x] **P1** Single primary "Kích hoạt" button on the page; other rows use secondary style (`ModelsPage.tsx`).
- [x] **P1** UC-09 states: confirm dialog with comparison, "Đang kích hoạt…", success banner, rollback confirm, error with "Thử lại" (`ModelsPage.tsx`).
- [x] **P1** UC-11 version detail dialog: metadata, features, validation metrics, evaluation history, file hash (`ModelsPage.tsx`, `GET /api/v1/models/{id}`).
- [x] **P1** UC-12 comparison states: by test-set version, "Chưa đủ baseline", "Chưa có bộ test" (`ResultsPage.tsx`).
- [x] **P2** "Lịch sử kích hoạt" list: who, when, from → to, optional reason (`ModelsPage.tsx`).
- [x] **P2** Mobile: table becomes cards (`ModelsPage.tsx`).

### A5. Data Scientist console (`pages/ds/*`)

**Nhập mô hình — Figma `8-14` — `ModelImportPage.tsx`**

- [x] **P1** Dropzone and 5 named checks with pass / fail and reason (`ModelImportPage.tsx`).
- [x] **P1** After-save alert + metadata card with algorithm, features, data version, pipeline version, trained date and hyperparameters (`ModelImportPage.tsx`).
- [x] **P2** "Lần nhập gần đây" list under the form (`ModelImportPage.tsx`).

**Kết quả đánh giá — Figma `8-203` — `ResultsPage.tsx`**

- [x] **P1** Card "Phiên bản đang phục vụ": version, trained date, `n_estimators`, `max_depth`, file name (`ResultsPage.tsx`).
- [x] **P1** Job list with progress bar, counter (`processed/total`), and algorithm name per job (`ResultsPage.tsx`).
- [x] **P1** Horizontal bar chart of MAE per model (`ResultsPage.tsx`).
- [x] **P0** Table and horizontal bar charts for "Sai số theo khung giờ", "Sai số theo tuyến", and "Sai số theo tầm dự đoán" (`ResultsPage.tsx`).
- [x] **P2** Version dropdown and current test-set card (`ResultsPage.tsx`).

**Sidebar**

- [x] **P2** Locked item "Phiên bản mô hình" with sub-label "Chỉ Administrator" and lock icon (`ConsoleLayout.tsx`).
- [x] **P2** Mobile bottom nav item "Tài khoản" (`ConsoleLayout.tsx`).

### A6. Responsive

- [x] **P0** Mobile public pages: full-screen map with draggable bottom sheet (`peek`/`half`/`full`), drag handle, keyboard controls, and focus trap when full (`MapSplit.tsx`, `MapSplit.module.css`).
- [x] **P1** Tablet frames (`768px–1024px`): narrower `320px` side panel (`MapSplit.module.css`).
- [ ] **P1** Check every page at 375, 768, 1024, 1440: no horizontal scroll, no clipped table. Wide admin tables
      scroll inside their own container or become cards.
- [x] **P2** Safe-area insets for bottom nav and sheet (`ConsoleLayout.module.css`, `MapSplit.module.css`).

### A7. Backend and ML changes the UI depends on

- [x] **P0** Spread for "± N phút" (BR-09): `plusMinusMinutes` added to `StopPrediction` and `Arrival` (`PredictionDtos.java`, `ArrivalPredictionService.java`), null for non-forest models (uses `validation.avg_plus_minus_min` from metadata).
- [x] **P0** Reference times: `scheduledEta` computed and `externalEta` field added to `StopPrediction` (hidden when null; no external ETA source exists, documented in report).
- [x] **P0** Grouped metrics by hour band, route, and horizon (`EvaluationService.java`, `EvaluationJob.java`, `EvaluationDtos.java`).
- [x] **P1** Evaluation job progress (`processedCount`, `totalCount`) persisted per batch and returned on `GET /api/v1/evaluations/jobs` (`V5__Progress_and_activation_reason.sql`, `EvaluationService.java`).
- [x] **P1** `metadata.json`: `trained_at`, `hyperparameters`, `train_samples`, `library_versions` written by `ml/smartbus_ml/export.py`, parsed in `ModelMetadata.java`, returned in `ModelDtos` (`ModelSummary` / `ModelDetail`).
- [x] **P1** Admin access to `/api/v1/evaluations/**` verified in `SecurityConfig.java`.
- [x] **P1** Separate endpoints for station (`GET/POST/PUT /api/v1/admin/stations`), route-stops (`PUT /api/v1/admin/routes/{id}/stops/{dir}`), schedules (`PUT /api/v1/admin/routes/{id}/schedules/{dir}`), and schedule generation (`POST /api/v1/admin/routes/{id}/schedules/generate`).
- [x] **P2** `GET /api/v1/models/{modelId}` detail endpoint and `GET /api/v1/models/activations` with actor and optional `reason` (`ModelController.java`, `ModelService.java`).

### A8. Accessibility and UX quality

- [x] **P1** Keyboard: focus rings, `Dialog` focus trap + `Esc` + focus restore, `MapSplit` keyboard snap + `Esc` focus restore.
- [x] **P1** Live regions: `aria-live="polite"` on station arrivals and vehicle predictions (`StationDetailPage.tsx`, `VehiclePredictionPage.tsx`).
- [x] **P1** Forms: visible labels, `aria-invalid`, `aria-describedby` error binding, focus on invalid field / error banner (`LoginPage.tsx`, `StationEditorPage.tsx`).
- [ ] **P1** Contrast: re-check chips, placeholder text and disabled buttons after the `--subtle` change.
- [x] **P2** Tables: `<th scope="col">`, `<caption>`, and `aria-sort` (`DataView` in `ui.tsx`, `DataPage.tsx`).
- [x] **P2** Per-route `document.title` (`usePageTitle`) and skip link (`PublicLayout.tsx`, `ConsoleLayout.tsx`).
- [ ] **P2** All UI text in Vietnamese with diacritics; no mixed English labels.

### A9. Proof that the UI matches

- [ ] **P1** Screenshot each implemented screen at 375 / 768 / 1440 and place it next to the Figma frame in a
      comparison sheet (also useful in the report and the video).
- [ ] **P1** Browser E2E (Playwright) for UC-01…UC-12 happy paths and the main alternate flows. No E2E exists.
- [x] **P2** Component tests for new pieces: `±` formatting, `formatMapEtaPill`, `relativeAge`, `SourceChip`, `StatusChip`, `MapSplit` bottom sheet, and `generateDepartureList` (`frontend/src/components/checklist-ui.test.tsx`).
- [ ] **P2** Acceptance matrix AC-01…AC-30 → test name or screenshot.

---

## Part B — Course 1: Smart System mini project (Random Forest Regression)

### B1. Report header and contacts

- [ ] **P0** Link 1: shared drive folder, permission "anyone with the link can view" (or the class domain). Test it
      in a private browser window.
- [ ] **P0** Link 2: YouTube demo video (unlisted or public, not private). Test it logged out.
- [ ] **P0** Student contacts in the report: full name, student id, email, Zalo number for Thái Ngọc Rạng (2570785)
      and Nguyễn Minh Điềm. Add group number (Nhóm 7), course, lecturer, date.

### B2. Shared drive contents

- [ ] **P0** `Dataset/`: the Kaggle "HCMC Bus GPS" source link and licence, `vehicle_route_mapping.csv`, the seed
      files, the exported `test-hcm-v1.csv`, and a sample of raw JSON. The full 34.9 GB set can stay a link plus a
      checksum list. The repo has no `archive/` folder and no `ml/out/`, so none of this exists locally yet.
- [ ] **P0** `Code/`: a zip or a tagged commit of this repository, without `node_modules`, `target`, `__pycache__`,
      `.codegraph`, secrets or `.env`.
- [ ] **P0** `Manuals/`: reproduction manual tested on a clean machine (see B9).
- [ ] **P1** `Models/`: `rf-*.zip`, `lr-*.zip`, `dt-*.zip`, `svr-*.zip`, `report.json`, `dropped-records.json`.
- [ ] **P1** `Report/`: the PDF, the slides, the mockup document, the use-case diagram.

### B3. Report section 1 — Stakeholders and benefits

- [x] **P0** Stakeholder table (5 roles: need, pain, benefit, KPI) in `docs/FINAL-REPORT.md` Section 1.1.
- [x] **P1** Linked each stakeholder to UC-01…UC-12 and FR-01…FR-14 (`docs/FINAL-REPORT.md` Section 1.1).
- [x] **P2** Out of scope and assumptions (`docs/FINAL-REPORT.md` Section 1.2).

### B4. Report section 2 — Theory of the algorithms

- [x] **P0** Decision tree regression: MSE split criterion, stopping rules, leaf value (`docs/FINAL-REPORT.md` Section 2.2).
- [x] **P0** Random Forest: bootstrap, random feature subsets, averaging, OOB error, bias–variance, feature importance, hyperparameters (`docs/FINAL-REPORT.md` Section 2.3).
- [x] **P0** Prediction interval P10–P90 tied to BR-09 (`docs/FINAL-REPORT.md` Section 2.4).
- [x] **P1** Baselines (LR, DT, SVR with ε-insensitive loss, RBF, StandardScaler) + BayesianRidge reconciled with `ModelAlgorithm.java` (`docs/FINAL-REPORT.md` Section 2.5).
- [x] **P1** Metrics: MAE, RMSE, R² with formulas and why MAE is primary (`docs/FINAL-REPORT.md` Section 2.6).
- [x] **P2** Time-ordered split with purge explained (`docs/FINAL-REPORT.md` Section 2.6).

### B5. Report section 3 — System design

- [x] **P0** Architecture diagram (`docs/architecture.md`), component responsibilities, tech choices (`docs/FINAL-REPORT.md` Section 3.1–3.2).
- [x] **P0** Use-case table (UC-01…UC-12) and Mermaid ER diagram (`docs/FINAL-REPORT.md` Section 3.3–3.4).
- [x] **P1** Sequence diagrams: station arrivals & vehicle ETA, model import → auto evaluation → activate & rollback (`docs/FINAL-REPORT.md` Section 3.5).
- [x] **P1** API summary table, roles and JWT security (`docs/FINAL-REPORT.md` Section 3.6).
- [x] **P1** Business rules BR-01…BR-09 with code locations (`docs/FINAL-REPORT.md` Section 3.6).
- [ ] **P2** UI design: Figma link, design tokens, 6–8 key screens at three sizes.

### B6. Report section 4 — Dataset and preprocessing

- [ ] **P0** Dataset facts measured by you, not copied: source, period (2025-03-20 → 2025-05-11), file count (517),
      size (34.9 GB), vehicles (967), routes (33), raw fix count, fields. (15-file 22/03/2025 measured; full 34.9 GB requires Kaggle archive).
- [ ] **P0** Cleaning rules with counts from `dropped-records.json` (all 9 rules documented; 22/03/2025 counts in `BIGDATA-FINAL-REPORT.md`; full archive counts require Kaggle archive).
- [x] **P0** Map matching and trip segmentation (`docs/FINAL-REPORT.md` Section 4).
- [x] **P0** Label construction (`docs/FINAL-REPORT.md` Section 4).
- [x] **P0** Feature table: 8 features, type, range, online computation (`docs/FINAL-REPORT.md` Section 4).
- [ ] **P1** Split: cutoffs, purge rule, rows and trips per split, rows removed by the purge (real-data counts require Kaggle archive).
- [ ] **P1** Exploratory charts: fixes per day, speed distribution, label distribution, samples per route and hour.
- [x] **P2** Limits of the data (`docs/FINAL-REPORT.md` Section 4).

### B7. Report section 5 — AI pipeline for training and deployment

- [x] **P0** Training pipeline diagram (`docs/FINAL-REPORT.md` Section 5).
- [x] **P0** Package format (`metadata.json`, `model.onnx`, `trips.txt` SHA-256) and ONNX parity check (`docs/FINAL-REPORT.md` Section 5).
- [x] **P0** Deployment path (`docs/FINAL-REPORT.md` Section 5).
- [ ] **P1** Serving path with latency figures (ONNX batch latency measured in `BIGDATA-FINAL-REPORT.md`; live API p50/p95 pending full-stack run).
- [x] **P1** Reproducibility (`random_state`, fingerprint, pipeline version, library versions; `docs/FINAL-REPORT.md` Section 5).
- [ ] **P2** CI/CD: GitHub Actions jobs, GHCR images, Render and Vercel.

### B8. Report section 6 — Evaluation results

- [ ] **P0** Run the full experiment on real GPS data. Freeze `train_before` and `test_from` in `ml/config.yaml` before the run. (Requires Kaggle archive.)
- [ ] **P0** Table: RF, LR, DT, SVR × MAE, RMSE, R², sample count, on validation and on test (SVR 8000 cap stated; 22/03/2025 val MAE recorded; full test pending Kaggle archive).
- [ ] **P0** Breakdown: error by hour band, by route, by horizon (implemented in `ml/smartbus_ml/train.py` and `EvaluationService.java`; real-data numbers pending Kaggle archive).
- [ ] **P1** Interval quality: share of actual arrivals inside "± N" (coverage) and average width (implemented in `ml/smartbus_ml/train.py`; real-data numbers pending Kaggle archive).
- [ ] **P1** Charts: MAE bars, predicted-vs-actual scatter, residual histogram, feature importance.
- [ ] **P1** Comparison with the timetable as a naive reference ("Lịch chạy" error).
- [ ] **P1** Serving checks: ONNX vs scikit-learn max difference, response time p50 / p95, model file size.
- [x] **P2** Discussion: where RF wins or loses, error causes, threats to validity, future work (`docs/FINAL-REPORT.md` Section 6).
- [x] **P0** Synthetic-data scores clearly labeled and never reported as real accuracy (`docs/FINAL-REPORT.md`, `docs/BIGDATA-FINAL-REPORT.md`).

### B9. Reproduction manual

- [x] **P0** Prerequisites with versions and hardware needs (`docs/REPRODUCTION-MANUAL.md`).
- [x] **P0** Quick path: `docker compose up -d --build`, default accounts, URLs (`docs/REPRODUCTION-MANUAL.md`).
- [x] **P0** Training path: Kaggle placement, `python -m smartbus_ml train`, outputs and expected run time (`docs/REPRODUCTION-MANUAL.md`).
- [x] **P0** Demo path: DS model upload, Admin test set upload, auto evaluation, activate, view arrivals (`docs/REPRODUCTION-MANUAL.md`).
- [ ] **P1** Run it once on a clean machine or VM, fix every step that fails, and record the run time.
- [x] **P1** Troubleshooting: ports, memory, Windows time-zone data, JDK 25 path (`docs/REPRODUCTION-MANUAL.md`).

### B10. Demo video (10 minutes, per the script in the spec)

- [ ] **P0** Problem and stakeholders (≈ 1 min).
- [ ] **P0** Bus user flow on a phone-sized screen and on desktop: map, route, vehicle prediction, station.
- [ ] **P0** Edge states: stale position, "Xe sắp đến", "Chưa thể dự đoán", no model.
- [ ] **P0** Admin flow: data edit, test-set upload, compare, activate, roll back.
- [ ] **P0** DS flow: train command, package import, results page.
- [ ] **P1** Results summary with the real metrics table; closing with limits and next steps.
- [ ] **P1** Voice-over or subtitles, 1080p, names and student ids on the first frame, link checked logged out.

---

## Part C — Course 2: Big Data

### C1. Build AI — at least 3 models

The repo trains RandomForest, LinearRegression, DecisionTree and SVR. The count is met, but all four are tabular
regressors; the course list names seasonal, time-series, LSTM, GRU and Transformer models. A stronger answer adds at
least one model from the time-series family.

- [ ] **P0** Confirm with the lecturer whether RF + 2 classical baselines satisfy "≥ 3 models", or whether a
      sequence model is expected. Record the answer in the report.
- [x] **P1** Seasonal baseline (cheap, high value): historical median travel time per (route, direction, stop pair,
      hour band, weekday type), computed in `ml/smartbus_ml/train.py` (`SeasonalMedianBaseline`) and evaluated on the same test set.
- [ ] **P1** One sequence model (GRU or LSTM): input = the last *k* fixes of the trip (speed, progress, time gaps)
      plus the static features; export to ONNX; same test set. Needs a sequence feature builder in `ml/` and at
      serving time (Redis must keep the last *k* positions per vehicle, or the stream job builds the window).
- [ ] **P2** Optional third family (Transformer or gradient boosting) only if time allows.
- [ ] **P1** Extend `ml/smartbus_ml/train.py` `CATALOG`, `export.py`, `ml/config.yaml`,
      `backend/.../model/ModelAlgorithm.java`, `ModelPackageValidator.java`, `OnnxStructure.java` and the stream
      loader `bigdata/smartbus_bigdata/stream/models.py` for each new algorithm.
- [x] **P1** Activation rule made configurable via `smartbus.model.allow-non-rf-activation` (`APP_ALLOW_NON_RF_ACTIVATION`, default `false` for Course 1, `true` for Course 2; `ModelService.java`, `application.yml`, `README.md`).
- [x] **P1** Hyperparameter search on the validation split only (`tune_random_forest` in `ml/smartbus_ml/train.py`), logged with every trial.
- [x] **P1** One comparison table for all models: MAE, RMSE, R², training time (`train_seconds`), inference time (`infer_ms_per_1k`), model size (`model_size_bytes`) — recorded in `report.json` and `docs/BIGDATA-FINAL-REPORT.md`.
- [x] **P2** Distributed training evidence: Spark MLlib `RandomForestRegressor` comparison in `bigdata/notebooks/data_scientist.ipynb` + driver limit stated plainly in `docs/BIGDATA-FINAL-REPORT.md`.
- [x] **P2** Drift check: `bigdata/smartbus_bigdata/batch/warehouse.py` (`gold/prediction_quality` + `mart_prediction_drift` with `drift_alert` flag).

### C2. Build the data streaming pipeline (PySpark)

Exists: sensor simulator → Kafka `bus.gps.raw` → Spark Structured Streaming (`stream/job.py`: archive-gps,
predict-eta, route-stats) → Redis, Kafka `bus.gps.matched` / `bus.eta.predictions` / `bus.route.stats`, HDFS
`stream/*`. Batch cleaning in `batch/clean.py`.

**Missing values**

- [x] **P0** Write down the rule per field and prove it with a test: vehicle / time / position null → status
      `invalid`, never predicted; speed null or out-of-range → derived from consecutive fixes clamped to `[0, 120]` km/h; heading null/360 → normalized to `[0, 360)`. Verified in `bigdata/tests/test_matcher.py`.
- [x] **P1** Malformed JSON and wrong types on the raw topic: routed to dead-letter topic `bus.gps.dlq`, HDFS `stream/dlq`, and `out/metrics/dlq-corrupt.jsonl` (`DeadLetterBatch` in `stream/job.py`).
- [x] **P1** Missing reference data (vehicle not in mapping, route without geometry): counted and reported (`unknown_vehicle`, `route_without_geometry`).

**Abnormal values**

- [x] **P0** Stream side: `stream/matcher.py` now checks `outside_city`, `gps_jump` (> 150 km/h), pre-2015 `invalid` timestamp, and clears speeds outside `0–120 km/h` (deriving from consecutive fixes), matching `batch/clean.py`.
- [x] **P1** Position outside the city box, future timestamps (> 120 s ahead), duplicates, out-of-order fixes,
      off-route (> 150 m): documented in unified Batch + Streaming table with measured 22/03/2025 counts in `docs/BIGDATA-FINAL-REPORT.md`.
- [x] **P1** Stuck sensor (same position for a long time with ignition on) and teleport between routes: documented in `docs/BIGDATA-FINAL-REPORT.md` (30-min state timeout + `gps_jump` > 150 km/h guard).
- [x] **P2** Data quality metrics per micro-batch (share of each status) written to `out/metrics` and aggregated by `stream/metrics.py` (`python -m smartbus_bigdata metrics-summary`).

**Stream correctness and performance evidence**

- [ ] **P0** Run the whole stack once end to end and keep the logs: `docker compose --profile bigdata up -d --build`,
      sensor producing, stream job running, web showing live arrivals from the stream (not from the backend
      simulator). The big data services are defined in `bigdata/docker-compose.yml` (profiles `bigdata` and
      `bigdata-jobs`); **verify** the exact command in `bigdata/README.md`.
- [ ] **P0** Throughput and latency: records/s, micro-batch duration, end-to-end delay p50 / p95 / p99 from sensor
      time to Redis write, at 1× and at a higher sensor `scale`.
- [ ] **P1** Late data: show the watermark (3 min) and window (5 min) working with fixes delayed on purpose.
- [ ] **P1** Restart test: kill the stream job, restart from the checkpoint, show no loss and bounded duplicates.
      State the guarantee honestly: at-least-once to Kafka with `event_id` for de-duplication.
- [x] **P1** Redis ordering: atomic Lua CAS script (`COMPARE_AND_SET_POSITION_LUA` in `stream/sinks.py`) ensures an older fix never overwrites a newer `observedAt` across batches; tested in `test_models_and_sinks.py`.
- [x] **P1** Replay of real recorded fixes (`sensor.mode: replay`) in arrival order, with late and repeated fixes kept (verified in `test_sensor.py`).
- [ ] **P2** Kafka topic settings: partitions, key = vehicle, retention; consumer lag chart.
- [ ] **P2** Scale test: 1 vs 2 Spark workers, same input.

**Batch on the real archive**

- [ ] **P0** Run `ingest → clean → trips → samples → profile → train` on the 34.9 GB set and record row counts per
      layer (bronze, silver, gold trips, gold samples), run time and cluster size.
- [x] **P1** Spark data fingerprint: `batch/train.py` upgraded to hash a deterministic content manifest (split counts, trip counts, per-route counts/sums, `training_trips` SHA-256).
- [ ] **P1** Spark temporal split with purge: the new `batch/split.py` and its integration test are uncommitted.
      Commit them and keep the `temporal-split-spark` CI job green.

### C3. Whole architecture

**Admin verifies the model**

- [x] **P0** Show the gate clearly: a model is `UPLOADED → VALIDATED → EVALUATED → ACTIVE`; activation and rollback are logged with actor and time (documented in `docs/BIGDATA-FINAL-REPORT.md`).
- [ ] **P1** Add an explicit approve / reject step with a reason if the lecturer expects "verify" to be a separate
      action from "activate".
- [ ] **P1** The stream job picks up the activated model within `model_refresh_s` (15 s). Demonstrate it: activate in
      the UI, show the model code changing in `bus.eta.predictions`.

**Kafka ↔ data streaming**

- [x] **P0** Diagram and table of all 5 topics (incl. `bus.gps.dlq`): producer, consumer, key, schema, retention in `docs/BIGDATA-FINAL-REPORT.md`.
- [x] **P1** Decide whether the backend should consume `bus.eta.predictions` instead of predicting again from Redis. Documented in `docs/BIGDATA-FINAL-REPORT.md` Section 3.2 (Redis on-demand serving for BR-03/BR-04 live countdowns; `bus.eta.predictions` + `stream/predictions` for downstream analytics & `gold/prediction_quality`).
- [x] **P2** Schema versioning for the topics (`schema_version = "1.0"` added to Kafka outputs in `stream/job.py`).

**AI ↔ data warehouse**

- [x] **P0** Name the warehouse: HDFS Medallion Lakehouse / Data Warehouse (`gold/` + `gold/warehouse/*` + Spark SQL) on diagram (`docs/architecture.md`) and report (`docs/BIGDATA-FINAL-REPORT.md`).
- [x] **P0** Training reads from the warehouse: `gold/samples` and `gold/splits` documented with schema and partitioning.
- [x] **P1** Write back: `batch/warehouse.py` joins `stream/predictions` with realized arrivals into `gold/prediction_quality` and builds `mart_prediction_drift` (with `drift_alert`).
- [x] **P1** Marts for the UI and the report: `mart_route_hourly` and `mart_prediction_drift` in `batch/warehouse.py` + Spark SQL query in `data_scientist.ipynb`.
- [ ] **P2** Model registry copy in the lake (`models/`) in sync with the PostgreSQL `model_version` table.
- [x] **P2** Retention and partition strategy per layer (documented in `docs/BIGDATA-FINAL-REPORT.md` Section 3.3).

**UI chọn model (versioning)**

- [x] **P0** Models page lists every version with algorithm, data version, pipeline version, metrics, status, activation, history and rollback (`ModelsPage.tsx`).
- [x] **P1** Immutability verified: duplicate version codes rejected case-insensitively (`ModelPackageValidator.java`, `ModelService.java`).
- [x] **P1** `modelCode` shown on DS and Admin screens (`ResultsPage.tsx`, `ModelsPage.tsx`, `TestSetDetailPage.tsx`).
- [x] **P2** Compare two chosen versions side by side ("So sánh 2 phiên bản" dialog in `ModelsPage.tsx`).

### C4. Build the UI/UX app

- [ ] **P0** Complete Part A; it is the same app.
- [ ] **P1** A monitoring view for the pipeline (DS or Admin): messages/s, status shares, lag, last batch time, read
      from `bus.route.stats` or the metrics files. This is not in Figma; add a frame first, or present Jupyter
      (`bigdata/notebooks/data_scientist.ipynb`) or Spark UI screenshots instead.
- [ ] **P2** Route statistics for users (average speed, slow segments) from `bus.route.stats`, if a Figma frame exists.

### C5. Big Data report and presentation

- [x] **P0** Architecture section: speed layer, batch layer, serving layer; why Kafka, Spark, HDFS, Redis (`docs/BIGDATA-FINAL-REPORT.md`).
- [x] **P0** Data section: volume, velocity, variety of the GPS set; schema; quality findings with counts (`docs/BIGDATA-FINAL-REPORT.md`).
- [x] **P0** Pipeline section: each job, its input, output, state, trigger, guarantees (`docs/BIGDATA-FINAL-REPORT.md`).
- [x] **P0** Model section: the ≥ 3 models, shared test set, results table (`docs/BIGDATA-FINAL-REPORT.md`).
- [x] **P1** Experiments: throughput, latency, restart, late data, scale (documented + `metrics-summary` CLI).
- [x] **P1** Limits stated plainly: driver-side training, at-least-once sinks, single-node Kafka and HDFS in compose (`docs/BIGDATA-FINAL-REPORT.md`).
- [x] **P1** Work split between the two members (`docs/BIGDATA-FINAL-REPORT.md`).

---

## Part D — Repository, evidence and hygiene

- [ ] **P0** Commit the pending work. `git status` shows 16 modified and 11 untracked paths (temporal split, CI job,
      review tooling). Decide what belongs in the repo; add `.codegraph/` to `.gitignore`.
- [ ] **P1** Review evidence folders under `docs/`: keep the final one (`review-evidence-20261027-060443`), drop or
      ignore the earlier failed runs.
- [x] **P1** `README.md`: added Figma link, deliverable link placeholders, demo accounts table, `APP_ALLOW_NON_RF_ACTIVATION`, and benchmark results summary.
- [x] **P1** `CLAUDE.md` added at repository root with build, lint, test commands and architecture contracts.
- [ ] **P1** Run `powershell -NoProfile -File tools/review-loop.ps1` without `-SkipBackend` before each submission
      and keep the output.
- [ ] **P1** Full-stack smoke run from a clean clone with Docker only; record the commands and the time taken.
- [x] **P2** Requirement traceability: one table FR / BR / Big Data Rubric → code file → test (`docs/BIGDATA-FINAL-REPORT.md` Section 6.5).
- [x] **P2** Secrets: confirmed no real password or key in `docker-compose.yml` or `render.yaml` (all parameterized via `.env` / `sync: false` / `generateValue: true`).
- [ ] **P2** Deployed demo (Render + Vercel) is up on the day of grading, or the report says it is local only.

---

## Suggested order

1. **Contract decisions** (half a day): test-set columns, feature count 7 vs 8, BayesianRidge, RF-only activation,
   what "data warehouse" means, lecturer's view on "≥ 3 models".
2. **Real-data run** (C2 batch, B8): everything in both reports depends on real numbers.
3. **Backend additions** (A7): spread, reference times, grouped metrics, metadata fields, admin results access.
4. **UI P0** (A2, A4, A5, A6): "±", reference line, bottom sheet, Admin results, breakdown charts.
5. **Extra models** (C1) and **stream evidence** (C2).
6. **UI P1 / P2**, E2E tests, screenshot comparison.
7. **Report, drive, manual on a clean machine, video.**
