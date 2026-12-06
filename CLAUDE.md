# CLAUDE.md — Smart Bus App

Guide for AI assistants and developers working in this repository.

## Modules

| Directory | Stack | Purpose |
|---|---|---|
| `backend/` | Java 25, Spring Boot 4, Flyway, PostgreSQL, Redis, ONNX Runtime | REST API `/api/v1`, JWT auth (`ADMIN`, `DATA_SCIENTIST`), transit CRUD, model registry, automatic evaluation worker, live ETA prediction |
| `frontend/` | React 19, TypeScript, Vite, React Router 7, TanStack Query, Leaflet | Public bus lookup (no login), Admin console, Data Scientist console |
| `ml/` | Python 3.12, NumPy, Pandas, scikit-learn, skl2onnx, onnxruntime | Offline GPS cleaning, map matching, label generation, purged chronological split, RF + baselines training & ONNX packaging |
| `bigdata/` | PySpark, Apache Kafka, HDFS, Docker Compose | Speed layer (Structured Streaming → Redis/Kafka/HDFS) and Batch Lakehouse/Data Warehouse (bronze/silver/gold/warehouse marts) |

## Build, Lint & Test Commands

### Frontend (`frontend/`)
```bash
cd frontend
npm run lint          # ESLint
npm test              # Vitest unit & component tests
npm run build         # tsc -b && vite build
```

### Backend (`backend/`)
Requires JDK 25 (`JAVA_HOME` pointing to JDK 25):
```bash
cd backend
./mvnw -B verify               # Unit + integration tests (embedded PostgreSQL)
./mvnw spring-boot:test-run    # Run API locally with embedded PostgreSQL + simulator
```

### ML Pipeline (`ml/`)
```bash
cd ml
python -m pytest -q
python -m smartbus_ml synth    # Synthetic data for smoke tests only
python -m smartbus_ml train    # Train RF + LR + DT + SVR + Seasonal baseline
```

### Big Data Pipeline (`bigdata/`)
```bash
cd bigdata
python -m pytest -q
# With Spark integration tests enabled:
SMARTBUS_TEST_SPARK=1 python -m pytest -q
```

### Full Review Loop (Windows PowerShell)
```powershell
powershell -NoProfile -File tools/review-loop.ps1
# Or without JDK installed locally:
powershell -NoProfile -File tools/review-loop.ps1 -SkipBackend
```

## Key Architecture & Business Rules

- **Feature Contract (8 features):** `route_id, direction, stops_remaining, distance_remaining_m, hour, weekday, minute_of_day, speed_kmh` → label `minutes_to_arrival`. Must stay aligned across `ml/smartbus_ml/features.py`, `backend/.../prediction/FeatureCatalog.java`, `backend/.../evaluation/TestSetParser.java`, `frontend/public/test-template.csv`, and `bigdata/smartbus_bigdata/schema.py`.
- **Business Rules:**
  - `BR-04`: Positions older than 120s are `STALE_POSITION`.
  - `BR-05`: Never display `0 phút`; render `"Xe sắp đến"`.
  - `BR-06`: Unavailable estimates render `"Chưa thể dự đoán"`.
  - `BR-08`: Source chips use exact labels `"Dự đoán"`, `"Lịch chạy"`, `"ETA nguồn ngoài"`.
  - `BR-09`: Random Forest displays `± N phút` on vehicle prediction screen (never on map pins, hidden for non-forest models).
- **Model Activation Policy:** Default is Random Forest only (`smartbus.model.allow-non-rf-activation=false`, Course 1). Set `APP_ALLOW_NON_RF_ACTIVATION=true` to allow activating any validated/evaluated model (Course 2).
- **Anti-Leakage:** Chronological trip-level split with purge (`ml/smartbus_ml/split.py` and `bigdata/smartbus_bigdata/batch/split.py`). Test sets are immutable versions; backend verifies zero `trip_id` overlap with `trips.txt` before ranking.
