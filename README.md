# Smart Bus App

Tra cứu tuyến, trạm và thời gian xe buýt TP.HCM dự kiến đến (Bus user, không cần đăng nhập); Admin quản lý dữ liệu xe buýt, bộ test và phiên bản mô hình; Data Scientist nhập gói mô hình và xem kết quả đánh giá tự động.

| Thư mục | Nội dung |
|---|---|
| `frontend/` | React 19 + TypeScript (Vite), React Router, TanStack Query, Leaflet. Màn hình theo file Figma (Design system, Bus user, Admin & Data Scientist): desktop, tablet, điện thoại |
| `backend/` | Spring Boot 4 (Java 25): REST API `/api/v1`, đăng nhập JWT, Flyway (schema + seed 195 tuyến MCPT), PostgreSQL, Redis (cache, vị trí xe), ONNX Runtime chạy mô hình, hàng đợi đánh giá tự động |
| `ml/` | Pipeline Python: GPS Kaggle → khớp lộ trình → nhãn số phút → Random Forest + baseline → gói mô hình `.zip` và bộ test `.csv` |
| `nginx/` | nginx phục vụ web và chuyển `/api` tới backend (Docker) |
| `tools/seed/` | Script tạo seed tuyến, trạm, lộ trình, giờ chạy cho `backend/src/main/resources/db/seed/` |
| `docs/architecture.md` | Sơ đồ kiến trúc (Mermaid) |

```
Trình duyệt ──► web (nginx :8081 hoặc static host) ──/api──► Spring Boot API ──► PostgreSQL
                                                                            └─► Redis (tùy chọn)
ml/ ──► rf/lr/dt/svr-*.zip + test-*.csv ──► Data Scientist / Admin nhập qua web
```

Sơ đồ đầy đủ: [docs/architecture.md](docs/architecture.md) · Báo cáo: [docs/FINAL-REPORT.md](docs/FINAL-REPORT.md) · Hướng dẫn tái lập: [docs/REPRODUCTION-MANUAL.md](docs/REPRODUCTION-MANUAL.md) · Figma UI Kit: [Smart Bus App UI Kit](https://www.figma.com/design/gKZOPaMDezkY9mH8DcHNSg/Smart-Bus-App-UI-Kit).

> **Liên kết bàn giao (điền trước khi nộp):** Shared Drive: `[https://drive.google.com/drive/folders/YOUR_FOLDER_ID]` · Video Demo YouTube: `[https://youtu.be/YOUR_VIDEO_ID]`

## Tài khoản

| Vai trò | Tên đăng nhập | Mật khẩu | Trang mặc định |
|---|---|---|---|
| **Bus User** | *(không cần đăng nhập)* | — | `/` |
| **Administrator** | `APP_ADMIN_USERNAME` (mặc định `admin`) | `APP_ADMIN_PASSWORD` | `/admin/data` |
| **Data Scientist** | `APP_SCIENTIST_USERNAME` (mặc định `scientist`) | `APP_SCIENTIST_PASSWORD` | `/ds/import` |

Ở chế độ phát triển không Docker (`spring-boot:test-run`), hai tài khoản lấy từ `backend/src/test/resources/application-local.yml`.

## Triển khai

Có hai cách: **Docker** (một lệnh, đủ PostgreSQL, Redis, backend và web) hoặc **không Docker** (tự chạy từng thành phần).

| | Docker | Không Docker |
|---|---|---|
| Cần cài | Docker Desktop / Docker Engine + Compose | JDK 25, Node 24; PostgreSQL 16+ (Redis tùy chọn) khi chạy thật |
| Địa chỉ web | `http://localhost:8081` | `http://localhost:5173` (dev) hoặc host tĩnh tự chọn |
| Dữ liệu ban đầu | 195 tuyến MCPT, ~6.058 trạm, 4 gói mô hình mẫu, bộ test `test-hcm · v1`, xe mô phỏng | Như Docker (xe mô phỏng bật ở chế độ dev; khi chạy jar cần `APP_SIMULATOR_ENABLED=true`) |

### Cách 1: Docker Compose

```bash
cp .env.example .env
docker compose up -d --build
```

1. Trong `.env`, đặt `DB_PASSWORD`, `APP_JWT_SECRET` (tối thiểu 32 byte) và mật khẩu hai tài khoản `APP_ADMIN_PASSWORD`, `APP_SCIENTIST_PASSWORD` trước khi chạy.
2. Compose dựng 4 dịch vụ: `postgres`, `redis`, `backend` (cổng nội bộ 8080) và `web` (nginx, cổng **8081**; chuyển `/api` tới backend).
3. Mở `http://localhost:8081`. Lần chạy đầu Flyway tạo schema và nạp dữ liệu; `APP_SEED_MODELS=true` (mặc định) nạp sẵn 4 gói mô hình mẫu và bộ test, Random Forest được kích hoạt nên màn dự đoán có số phút ngay. `APP_SIMULATOR_ENABLED=true` (mặc định) cho xe mô phỏng chạy trên các tuyến 01, 03, 08, 19, 56, D4.

Lệnh thường dùng:

```bash
docker compose ps                     # trạng thái
docker compose logs -f backend        # log backend
docker compose down                   # dừng, giữ dữ liệu
docker compose down -v                # dừng và xóa dữ liệu (lần sau nạp lại từ đầu)
docker compose --profile ml run --rm ml train   # chạy pipeline huấn luyện trong Docker
```

**Lên cloud bằng image Docker (tùy chọn).** Workflow `deploy.yml` build `smart-bus-backend` và `smart-bus-web`, đẩy lên GitHub Container Registry rồi gọi Deploy Hook của Render:

1. Sửa `OWNER` trong `render.yaml` thành tên GitHub (chữ thường). Nếu package GHCR để private, thêm Registry Credential trên Render và bỏ chú thích `creds`.
2. Render → **New → Blueprint** → chọn repository. Render tạo `smart-bus-api`, `smart-bus-db`, `smart-bus-cache`; `APP_JWT_SECRET` được sinh tự động.
3. Nhập các biến `sync: false`: `APP_CORS_ALLOWED_ORIGINS` (địa chỉ web), mật khẩu Admin và Data Scientist, `APP_INGEST_API_KEY` nếu nối nguồn GPS thật.
4. Lấy **Settings → Deploy Hook** của `smart-bus-api`, lưu vào secret `RENDER_DEPLOY_HOOK_URL` của GitHub.

Gói free của Render tắt dịch vụ khi không có truy cập (lần gọi đầu chậm vài chục giây) và cơ sở dữ liệu free có thời hạn.

### Cách 2: Không dùng Docker

#### a. Chạy nhanh để phát triển (PostgreSQL nhúng)

```bash
cd backend
./mvnw spring-boot:test-run
```

API chạy ở `http://localhost:8080` với PostgreSQL nhúng (tạo mới mỗi lần chạy, đã nạp 195 tuyến MCPT qua Flyway), cache trong bộ nhớ và xe mô phỏng. Dừng bằng Ctrl+C để PostgreSQL nhúng tắt theo; nếu tiến trình Java bị buộc dừng, các tiến trình `postgres` trong `%TEMP%\embedded-pg` cần tắt thủ công.

```bash
cd frontend
npm install
npm run dev
```

Web chạy ở `http://localhost:5173`, gọi API qua proxy của Vite (đổi đích bằng `VITE_DEV_API`, mặc định `http://localhost:8080`).

Như Docker, `APP_SEED_MODELS` (mặc định `true`) nạp sẵn 4 gói mô hình mẫu và bộ test nên màn dự đoán có số phút ngay. Đặt `APP_SEED_MODELS=false` để tự thử luồng nhập: Admin nhập `backend/src/test/resources/fixtures/test-set.csv` ở **Dữ liệu đánh giá** và đặt làm hiện hành; Data Scientist nhập `rf.zip`, `lr.zip`, `dt.zip`, `svr.zip` ở **Nhập mô hình**; Admin kích hoạt Random Forest ở **Phiên bản mô hình**.

#### b. Chạy như môi trường thật

1. Chuẩn bị PostgreSQL (tạo database và user, ví dụ `smartbus`/`smartbus`). Redis tùy chọn: không có Redis thì đặt `CACHE_TYPE=simple` và `APP_POSITION_STORE=memory`.
2. Build và chạy backend:
   ```bash
   cd backend
   ./mvnw -DskipTests package
   java -jar target/smart-bus-backend-0.1.0.jar
   ```
   Truyền cấu hình qua biến môi trường (bảng bên dưới): tối thiểu `DB_*`, `APP_JWT_SECRET`, `APP_ADMIN_*`, `APP_SCIENTIST_*`, `APP_CORS_ALLOWED_ORIGINS`. Flyway tự tạo schema và nạp dữ liệu tuyến, trạm ở lần chạy đầu.
3. Build web:
   ```bash
   cd frontend
   npm ci
   npm run build
   ```
   Thư mục `frontend/dist/` là web tĩnh. Hai cách nối với API:
   - Cùng domain: phục vụ `dist/` bằng web server bất kỳ, chuyển `/api` tới backend và trả `index.html` cho mọi đường dẫn khác (xem `nginx/default.conf.template`).
   - Khác domain: build với `VITE_API_BASE_URL=https://<địa-chỉ-api>` và thêm địa chỉ web vào `APP_CORS_ALLOWED_ORIGINS` của backend.

**Web lên Vercel (tùy chọn).** Vercel → **Add New Project** → chọn repository, **Root Directory** = `frontend` (`vercel.json` đã khai báo build Vite và chuyển mọi đường dẫn về `index.html`); đặt `VITE_API_BASE_URL` = địa chỉ API. Để GitHub Actions deploy: lưu `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` (lấy từ `npx vercel link` trong `frontend/`) thành secret.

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
| `APP_SIMULATOR_ENABLED`, `APP_SIMULATOR_ROUTES` | `false`, `01,03,08,19,56,D4` | Xe mô phỏng khi chưa có GPS thật (Docker Compose bật mặc định) |
| `APP_SEED_MODELS` | `true` | Nạp sẵn gói mô hình mẫu và bộ test khi chưa có mô hình nào |
| `APP_ALLOW_NON_RF_ACTIVATION` | `false` | Cho phép kích hoạt mọi mô hình đã đánh giá thay vì chỉ Random Forest |
| `PORT` | `8080` | Cổng HTTP |

Tài liệu API: `http://localhost:8080/swagger-ui.html`.

## Dữ liệu GPS và huấn luyện mô hình

1. Tải bộ dữ liệu [HCMC BUS GPS DATASET](https://www.kaggle.com/datasets/8b1d299354235aa132cd794c75b6d5ff9c43a0a30877a9a2015ec6e7e2b50924/data) từ Kaggle và đưa vài file `sub_raw_*.json` cùng `vehicle_route_mapping.csv` vào `ml/data/raw` (pipeline giữ mọi fix trong bộ nhớ và dừng khi `raw_dir` quá 4 GB).
2. Cài môi trường và huấn luyện:
   ```bash
   cd ml
   pip install -r requirements.txt
   python -m smartbus_ml train
   ```
   Kết quả trong `ml/out/`: `packages/rf-*.zip`, `lr-*.zip`, `dt-*.zip`, `svr-*.zip` (mỗi gói gồm `model.onnx`, `metadata.json`, `trips.txt`), `testset/test-*.csv` (chuyến không dùng để train), `report.json` và `dropped-records.json` (bản ghi GPS bị loại kèm lý do).
3. Admin nhập `test-*.csv` ở **Dữ liệu đánh giá → Nhập bộ test** rồi đặt làm hiện hành; Data Scientist nhập các gói ở **Nhập mô hình**; Admin kích hoạt gói Random Forest ở **Phiên bản mô hình**.

Không có dữ liệu Kaggle thì `python -m smartbus_ml synth` sinh GPS mô phỏng từ lộ trình và biểu đồ giờ (chỉ để demo và CI). Tên cột GPS khác chuẩn thì khai báo trong `ml/config.yaml` (`gps.columns`).

Backend nhận gói khi `algorithm` trong `metadata.json` thuộc danh mục `ModelAlgorithm` (`RandomForestRegressor`, `LinearRegression`, `Ridge`, `ElasticNet`, `DecisionTreeRegressor`, `SVR`, `NystroemLinearSVR`, `GradientBoostingRegressor`, `HistGradientBoostingRegressor`, `LGBMRegressor`, `KNeighborsRegressor`, `MLPRegressor`, `SeasonalMedianBaseline`) và khớp cấu trúc đồ thị `model.onnx`. `trips.txt` bắt buộc, có ít nhất một chuyến và khớp `trips_sha256` khi metadata có trường này.

### Kết quả thực nghiệm (dữ liệu 22/03/2025, 2.855.614 fixes, seed 195 tuyến MCPT; chạy lại 08/12/2026)

Nguồn: `reports-and-slides/latex/smart-system/artifacts/report_2025-03-22.json` (`random_state=42`). Test set 275.495 mẫu / 694 chuyến; chia theo thời gian có purge 410 chuyến vắt qua mốc cắt.

| Mô hình | Validation MAE (phút) ↓ | Test MAE (phút) ↓ | Test R² | Ghi chú |
|---|---:|---:|---:|---|
| **Random Forest Regressor** | **2,58** | **3,08** | **0,825** | Mô hình chính; `± N phút` = P10–P90 giữa các cây + Conformal Q80 (coverage test 76,7%) |
| **Decision Tree Regressor** | 2,77 | 3,25 | 0,812 | Baseline cây đơn |
| **Baseline trung vị theo tuyến** | 2,91 | 3,85 | 0,722 | `SeasonalMedianBaseline` |
| **Linear Regression (OneHot)** | 3,38 | 4,75 | 0,765 | Baseline tuyến tính |
| **Bayesian Ridge (OneHot)** | 3,38 | 4,75 | 0,765 | Khác Linear Regression từ chữ số thập phân thứ 6 |
| **SVR (RBF, 8.000 mẫu)** | 3,21 | 6,05 | 0,631 | Baseline kernel |

## Kiểm thử

```bash
cd backend && ./mvnw verify
cd frontend && npm run lint && npm test && npm run build
cd ml && python -m pytest -q
```

Trên Windows có vòng kiểm tra lưu log: `powershell -File tools/review-loop.ps1` (dùng `-SkipBackend` khi chưa có JDK; kết quả đó không xác nhận backend). Workflow `ci.yml` chạy kiểm thử trên mỗi push và pull request.
