# Smart Bus App

Tra cứu tuyến, trạm và thời gian xe buýt TP.HCM dự kiến đến (Bus user, không cần đăng nhập); Admin quản lý dữ liệu xe buýt, bộ test và phiên bản mô hình; Data Scientist nhập gói mô hình và xem kết quả đánh giá tự động.

| Thư mục | Nội dung |
|---|---|
| `frontend/` | React 19 + TypeScript (Vite), React Router, TanStack Query, Leaflet. Màn hình theo file Figma (Design system, Bus user, Admin & Data Scientist): desktop, tablet, điện thoại |
| `backend/` | Spring Boot 4 (Java 25): REST API `/api/v1`, đăng nhập JWT, Flyway (schema + seed từ smart-bus-system), PostgreSQL, Redis (cache, vị trí xe), ONNX Runtime chạy mô hình, hàng đợi đánh giá tự động |
| `ml/` | Pipeline Python: GPS Kaggle → khớp lộ trình → nhãn số phút → Random Forest + 3 baseline → gói mô hình `.zip` và bộ test `.csv` |
| `bigdata/` | Kafka + Spark Structured Streaming (cảm biến GPS mô phỏng → dự đoán ETA trực tiếp) và HDFS + Spark batch (34,9 GB Kaggle → data lake → gói mô hình, notebook cho Data Scientist) |
| `docs/architecture.md` | Sơ đồ kiến trúc (Mermaid) |
| `tools/seed/` | Chuyển `data.json`, `bus.json` của smart-bus-system thành seed `backend/src/main/resources/db/seed/*.csv.gz`; `crawl_mcpt.py` + `mcpt_seed.py` crawl tuyến, trạm, lộ trình, giờ chạy từ buyttphcm.com.vn thành `data/seed-mcpt` ([bigdata/README.md](bigdata/README.md#dữ-liệu-tuyến-trạm-từ-buyttphcmcomvn)); `station_codes.py` lấy mã trạm MCPT (`Q1 029`, `BX 20`) cho seed thành `station_codes.csv.gz` |
| `nginx/` | nginx phục vụ web và chuyển `/api` tới backend (Docker) |

```
Trình duyệt ──► Vercel (web) ──────────────► Render: Spring Boot API ──► PostgreSQL
           └─► nginx :8081 (Docker) ──/api──►                         └─► Key Value (Redis)
ml/, bigdata/ (Spark) ──► rf/lr/dt/svr-*.zip + test-*.csv ──► Data Scientist / Admin nhập qua web
cảm biến GPS ──► Kafka ──► Spark Structured Streaming ──► Redis (vị trí xe), Kafka (ETA), HDFS
```

Sơ đồ đầy đủ: [docs/architecture.md](docs/architecture.md) · Báo cáo Smart System: [docs/FINAL-REPORT.md](docs/FINAL-REPORT.md) · Báo cáo Big Data: [docs/BIGDATA-FINAL-REPORT.md](docs/BIGDATA-FINAL-REPORT.md) · Hướng dẫn tái lập: [docs/REPRODUCTION-MANUAL.md](docs/REPRODUCTION-MANUAL.md) · Figma UI Kit: [Smart Bus App UI Kit](https://www.figma.com/design/gKZOPaMDezkY9mH8DcHNSg/Smart-Bus-App-UI-Kit).

> **Liên kết bàn giao (điền trước khi nộp):** Shared Drive: `[https://drive.google.com/drive/folders/YOUR_FOLDER_ID]` · Video Demo YouTube: `[https://youtu.be/YOUR_VIDEO_ID]`

### Tài khoản demo (chế độ cục bộ `application-local.yml`)

| Vai trò | Tên đăng nhập | Mật khẩu | Trang mặc định |
|---|---|---|---|
| **Bus User** | *(không cần đăng nhập)* | — | `/` |
| **Administrator** | `admin` | Xem `backend/src/test/resources/application-local.yml` | `/admin/data` |
| **Data Scientist** | `scientist` | Xem `backend/src/test/resources/application-local.yml` | `/ds/import` |

### Tóm tắt kết quả thực nghiệm (mẫu thực tế 22/03/2025 — 16 tệp Kaggle, 2.855.614 fixes, seed 195 tuyến MCPT)

| Mô hình | Validation MAE (phút) ↓ | Test MAE (phút) ↓ | Ghi chú |
|---|---:|---:|---|
| **Random Forest Regressor** | **3,09** | **5,42** | Mô hình chính; khoảng `± N phút` per-tree P10–P90 + Conformal Q80 (BR-09) |
| **Decision Tree Regressor** | 3,38 | 5,84 | Baseline cây đơn |
| **Linear Regression (OneHot)** | 4,42 | 6,81 | Baseline tuyến tính (`route_id` OneHotEncoded) |
| **SVR (RBF, 15.000 mẫu)** | 4,89 | 8,40 | Baseline kernel (hỗ trợ thêm Nyström + LinearSVR) |

*(Báo cáo chuẩn nộp môn học: [HCMUT-SmartSystem-MiniProject-Report.md](docs/HCMUT-SmartSystem-MiniProject-Report.md) và [HCMUT-BigData-MiniProject-and-Seminar-Report.md](docs/HCMUT-BigData-MiniProject-and-Seminar-Report.md); kết quả benchmark Big Data E1–E6 tại `bigdata/results/`.)*

## Chạy cục bộ

### Không cần Docker

Cần JDK 25 và Node 24.

```bash
cd backend
./mvnw spring-boot:test-run
```

API chạy ở `http://localhost:8080` với PostgreSQL nhúng (tạo mới mỗi lần chạy, đã nạp 195 tuyến MCPT, ~6.058 trạm qua Flyway V2 + V6), cache trong bộ nhớ và xe mô phỏng trên các tuyến 01, 03, 08, 19, 56, D4. Tài khoản Admin và Data Scientist của chế độ này nằm trong `backend/src/test/resources/application-local.yml`. Dừng bằng Ctrl+C để PostgreSQL nhúng tắt theo; nếu tiến trình Java bị buộc dừng, các tiến trình `postgres` trong `%TEMP%\embedded-pg` cần tắt thủ công.

```bash
cd frontend
npm install
npm run dev
```

Web chạy ở `http://localhost:5173`, gọi API qua proxy của Vite.

Dữ liệu mẫu để thử luồng đánh giá: `backend/src/test/resources/fixtures/` có bộ test `test-set.csv` và 4 gói mô hình `rf.zip`, `lr.zip`, `dt.zip`, `svr.zip`. Admin nhập bộ test và đặt làm hiện hành, Data Scientist nhập 4 gói, hệ thống tự đánh giá, Admin kích hoạt Random Forest; màn dự đoán của Bus user bắt đầu hiện số phút.

### Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

Đặt `DB_PASSWORD`, `APP_JWT_SECRET` và mật khẩu hai tài khoản trong `.env` trước khi chạy. Web ở `http://localhost:8081`; nginx chuyển `/api` tới backend, PostgreSQL và Redis chạy trong compose.

## Dữ liệu GPS và huấn luyện mô hình

1. Đăng nhập Kaggle và tải bộ dữ liệu [HCMC BUS GPS DATASET](https://www.kaggle.com/datasets/8b1d299354235aa132cd794c75b6d5ff9c43a0a30877a9a2015ec6e7e2b50924/data).
2. Cài môi trường và đưa dữ liệu vào `ml/data/raw`: vài file `sub_raw_*.json` cùng `vehicle_route_mapping.csv` (pipeline này giữ mọi fix trong bộ nhớ và dừng khi `raw_dir` quá 4 GB; cả bộ 34,9 GB chạy bằng Spark, xem [bigdata/README.md](bigdata/README.md)):
   ```bash
   cd ml
   pip install -r requirements.txt
   ```
3. Huấn luyện:
   ```bash
   python -m smartbus_ml train
   ```
   Kết quả trong `ml/out/`: `packages/rf-*.zip`, `lr-*.zip`, `dt-*.zip`, `svr-*.zip` (mỗi gói gồm `model.onnx`, `metadata.json`, `trips.txt`), `testset/test-*.csv` (chuyến không dùng để train), `report.json` (MAE, RMSE, R² trên tập validation) và `dropped-records.json` (bản ghi GPS bị loại kèm lý do).
4. Admin nhập `test-*.csv` ở **Dữ liệu đánh giá → Nhập bộ test** rồi đặt làm hiện hành; Data Scientist nhập 4 gói ở **Nhập mô hình**; Admin kích hoạt gói Random Forest ở **Phiên bản mô hình**.

Backend nhận gói khi `algorithm` trong `metadata.json` thuộc danh mục `ModelAlgorithm` mở rộng (`RandomForestRegressor`, `LinearRegression`, `Ridge`, `ElasticNet`, `DecisionTreeRegressor`, `SVR`, `NystroemLinearSVR`, `GradientBoostingRegressor`, `HistGradientBoostingRegressor`, `LGBMRegressor`, `KNeighborsRegressor`, `MLPRegressor`, `SeasonalMedianBaseline`) và khớp cấu trúc đồ thị `model.onnx` (Random Forest / GBDT / LightGBM: tập hợp từ 2 cây; Decision Tree: 1 cây; Linear / Ridge / ElasticNet: tuyến tính không cây hay SVM; SVR: có `SVMRegressor`; k-NN: có `TopK`/`CDist`/`ReduceSum`; MLP: `MatMul`/`Gemm` + hàm kích hoạt phi tuyến). Họ mô hình suy ra từ `algorithm`; trường `family`, nếu có, phải khớp. `trips.txt` bắt buộc, có ít nhất một chuyến và khớp `trips_sha256` khi metadata có trường này. Mặc định chỉ phiên bản Random Forest được kích hoạt (bật `APP_ALLOW_NON_RF_ACTIVATION=true` để cho phép kích hoạt các mô hình baseline đã đánh giá); baseline được đếm theo số thuật toán khác nhau, không theo số phiên bản.

File Kaggle được đọc trực tiếp (message `msgBusWayPoint`, mã xe băm, tuyến lấy từ `vehicle_route_mapping.csv`). `python -m smartbus_ml fetch --zip <file-tai-ve.zip>` giải nén cả bộ (34,9 GB) vào `ml/data/raw`, quá lớn cho pipeline này; Spark đọc thẳng thư mục `archive/` đã giải nén.

Tên cột GPS được nhận diện tự động; nếu file dùng tên khác, khai báo trong `ml/config.yaml` (`gps.columns`). Không có dữ liệu Kaggle thì `python -m smartbus_ml synth` sinh GPS mô phỏng từ lộ trình và biểu đồ giờ (chỉ để demo và CI, không phản ánh giao thông thật). Có thể chạy pipeline trong Docker: `docker compose --profile ml run --rm ml train`.

## Dữ liệu lớn: Kafka, Spark, HDFS

```bash
docker compose --profile bigdata up -d --build
```

Thêm HDFS, Kafka, Spark, JupyterLab, cảm biến GPS mô phỏng và job Spark Structured Streaming. Cảm biến sinh dữ liệu theo profile đo từ bộ Kaggle; job streaming khớp lộ trình từng xe, dự đoán ETA bằng mô hình Admin đã kích hoạt, ghi vị trí vào Redis nên web app hiển thị xe và dự đoán từ luồng này.

```bash
docker compose --profile bigdata-jobs run --rm spark-batch
```

Xử lý toàn bộ dữ liệu Kaggle thành data lake bronze/silver/gold trên HDFS, profile cảm biến, gói mô hình và bộ test trong `bigdata/out/`. Chi tiết, cấu hình và cách chạy không cần cluster: [bigdata/README.md](bigdata/README.md).

## Triển khai: GitHub → GHCR → Render, Vercel

Các workflow trong `.github/workflows` giả định thư mục này là gốc của repository GitHub.

- `ci.yml`: mỗi push và pull request chạy 5 job kiểm thử: backend (PostgreSQL nhúng), lint + test + build frontend, test pipeline ML, test pipeline Big Data và kiểm thử tích hợp chia tập thời gian bằng PySpark (`temporal-split-spark`).
- `deploy.yml`: chỉ chạy sau khi workflow `CI` trên nhánh `main` hoàn tất thành công (`workflow_run`), build và đẩy `ghcr.io/<owner>/smart-bus-backend` cùng `ghcr.io/<owner>/smart-bus-web` lên GitHub Container Registry, gọi Deploy Hook của Render với image vừa build, rồi deploy frontend lên Vercel.

### Render (API, PostgreSQL, Key Value)

1. Sửa `OWNER` trong `render.yaml` thành tên GitHub (chữ thường). Nếu package GHCR để private, thêm Registry Credential trên Render và bỏ chú thích `creds`.
2. Render → **New → Blueprint** → chọn repository. Render tạo `smart-bus-api`, `smart-bus-db`, `smart-bus-cache`; `APP_JWT_SECRET` được sinh tự động.
3. Nhập các biến `sync: false`: `APP_CORS_ALLOWED_ORIGINS` (địa chỉ Vercel, ví dụ `https://smart-bus.vercel.app`; có thể thêm `https://smart-bus-*.vercel.app` cho bản preview của dự án), mật khẩu Admin và Data Scientist, `APP_INGEST_API_KEY` nếu nối nguồn GPS thật.
4. Lấy **Settings → Deploy Hook** của `smart-bus-api`, lưu vào secret `RENDER_DEPLOY_HOOK_URL` của GitHub.

Gói free của Render tắt dịch vụ khi không có truy cập (lần gọi đầu chậm vài chục giây) và cơ sở dữ liệu free có thời hạn; dùng gói trả phí khi chạy thật.

### Vercel (web)

1. Vercel → **Add New Project** → chọn repository, **Root Directory** = `frontend` (`vercel.json` đã khai báo build Vite và chuyển mọi đường dẫn về `index.html`).
2. Biến môi trường: `VITE_API_BASE_URL` = địa chỉ API trên Render, ví dụ `https://smart-bus-api.onrender.com`.
3. Để GitHub Actions deploy: tạo token Vercel, chạy `npx vercel link` trong `frontend/` để lấy `orgId`, `projectId` (`.vercel/project.json`), lưu thành secret `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`. Không đặt các secret này thì có thể để Vercel tự deploy khi push.

## Biến môi trường của backend

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | `localhost`, `5432`, `smartbus`, `smartbus`, `smartbus` | PostgreSQL |
| `REDIS_URL` | `redis://localhost:6379` | Cache và vị trí xe |
| `CACHE_TYPE` | `redis` | `simple` để cache trong bộ nhớ |
| `APP_POSITION_STORE` | `redis` | `memory` để giữ vị trí xe trong bộ nhớ |
| `APP_JWT_SECRET` | chỉ dùng khi phát triển | Khóa ký token, tối thiểu 32 byte |
| `APP_CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://localhost:8081` | Địa chỉ web được gọi API, phân tách bằng dấu phẩy |
| `APP_ADMIN_USERNAME`, `APP_ADMIN_PASSWORD` | trống | Tạo tài khoản Admin lần đầu chạy |
| `APP_SCIENTIST_USERNAME`, `APP_SCIENTIST_PASSWORD` | trống | Tạo tài khoản Data Scientist lần đầu chạy |
| `APP_INGEST_API_KEY` | trống | Khóa `X-Api-Key` cho `POST /api/v1/ingest/positions`; trống thì từ chối mọi lần gửi |
| `APP_SIMULATOR_ENABLED`, `APP_SIMULATOR_ROUTES` | `false`, `01,03,08,19,56,D4` | Xe mô phỏng khi chưa có GPS thật |
| `APP_ALLOW_NON_RF_ACTIVATION` | `false` | Cho phép kích hoạt mọi mô hình đã đánh giá (Course 2) thay vì chỉ Random Forest (Course 1) |
| `PORT` | `8080` | Cổng HTTP (Render tự đặt) |

Tài liệu API: `http://localhost:8080/swagger-ui.html`.

## Kiểm thử

Vòng kiểm tra có lưu log trên Windows: `powershell -File tools/review-loop.ps1` (cần Python trong `.venv`, JDK 25 và dependency frontend). Dùng `-SkipBackend` khi chưa có JDK; kết quả đó không xác nhận backend. Script chạy một lượt, trả mã lỗi nếu có kiểm tra thất bại và ghi bằng chứng vào `out/review-evidence-<timestamp>/`. Đọc lỗi, sửa nguyên nhân rồi chạy lại; không tự động sửa mã hoặc chạy vô hạn.

Báo cáo ML hiện ghi metric validation và test cho từng mô hình, cấu hình và phiên bản thư viện. Chỉ dùng validation để chọn/tinh chỉnh mô hình; test dành cho báo cáo cuối. Fingerprint đọc toàn bộ GPS; `reference_version` nhận diện seed và mapping của pipeline local. Khi ghép archive streaming vào batch, chỉ nguồn `LIVE` được nhận; archive thiếu trường nguồn bị từ chối.

```bash
cd backend && ./mvnw verify
cd frontend && npm run lint && npm test && npm run build
cd ml && python -m pytest -q
cd bigdata && python -m pytest -q
```
