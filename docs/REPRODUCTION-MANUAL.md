# Hướng dẫn cài đặt và tái lập hệ thống (Reproduction Manual)

Tài liệu này dành cho thư mục `Manuals/` trên Shared Drive, hướng dẫn tái lập toàn bộ ứng dụng web, pipeline huấn luyện AI (Random Forest + 3 baseline) và kịch bản kiểm chứng 3 vai trò (**Bus User**, **Admin**, **Data Scientist**).

---

## 1. Yêu cầu môi trường (Prerequisites)

### Cách 1: Chạy nhanh bằng Docker (Khuyến nghị)
- **Docker Desktop** (Docker Engine ≥ 24, Docker Compose v2)
- RAM tối thiểu **4 GB** (khuyến nghị **8 GB** nếu chạy thêm profile `bigdata` gồm Kafka, Spark, HDFS).

### Cách 2: Chạy trực tiếp cục bộ (Không cần Docker)
- **Java JDK 25** (cho Spring Boot 4 backend)
- **Node.js ≥ 24** & **npm ≥ 11** (cho React 19 + Vite frontend)
- **Python 3.12** (cho pipeline `ml/` và `bigdata/`)

---

## 2. Khởi chạy nhanh ứng dụng web

### 2.1. Chạy bằng Docker Compose

```bash
cp .env.example .env
# Mở .env và điền DB_PASSWORD, APP_JWT_SECRET (>= 32 ký tự), mật khẩu Admin và Data Scientist
docker compose up -d --build
```

Sau khi container khởi động xong:
- **Web App (Bus User / Admin / DS):** `http://localhost:8081`
- **API Swagger UI:** `http://localhost:8080/swagger-ui.html` (nếu mở cổng backend)

### 2.2. Chạy cục bộ không cần Docker (Kèm Embedded PostgreSQL & Xe mô phỏng)

**Terminal 1 — Backend:**
```bash
cd backend
./mvnw spring-boot:test-run
```
Backend khởi chạy tại `http://localhost:8080`, tự nạp 148 tuyến / 4.693 trạm TP.HCM và chạy xe mô phỏng trên các tuyến `01, 03, 08, 19, 56, D4`.
*(Tài khoản mẫu Admin & Data Scientist nằm trong `backend/src/test/resources/application-local.yml`.)*

**Terminal 2 — Frontend:**
```bash
cd frontend
npm install
npm run dev
```
Truy cập web tại `http://localhost:5173`.

---

## 3. Tái lập Pipeline Huấn luyện Mô hình AI

### 3.1. Cài đặt môi trường Python

```bash
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# Linux / macOS:
# source .venv/bin/activate

pip install -r ml/requirements.txt
```

### 3.2. Huấn luyện với dữ liệu thật (Kaggle HCMC Bus GPS)

1. Tải bộ dữ liệu [HCMC BUS GPS DATASET](https://www.kaggle.com/datasets/8b1d299354235aa132cd794c75b6d5ff9c43a0a30877a9a2015ec6e7e2b50924/data) từ Kaggle.
2. Đặt vài tệp `sub_raw_*.json` (tổng dung lượng ≤ 4 GB cho pipeline local) cùng `vehicle_route_mapping.csv` vào `ml/data/raw/`.
   *(Để chạy toàn bộ 34,9 GB, dùng Spark batch: `docker compose --profile bigdata-jobs run --rm spark-batch`, xem `bigdata/README.md`.)*
3. Mở `ml/config.yaml`, cố định mốc thời gian `train_before` và `test_from` (định dạng ISO-8601 có `+07:00`).
4. Chạy huấn luyện:
   ```bash
   cd ml
   python -m smartbus_ml train
   ```
5. Kiểm tra đầu ra tại `ml/out/` *(thời gian chạy tham khảo: ~2–5 phút cho tập 15 tệp / 1 ngày trên CPU 8 nhân; ~25–45 phút cho toàn bộ 34,9 GB trên cụm Spark Batch)*:
   - `packages/rf-*.zip`, `lr-*.zip`, `dt-*.zip`, `svr-*.zip` (mỗi gói gồm `model.onnx`, `metadata.json`, `trips.txt`).
   - `testset/test-hcm-v1.csv` (bộ test độc lập, không trùng `trip_id` với train/validation).
   - `report.json` (chỉ số MAE/RMSE/R² validation & test, phân rã theo khung giờ/tuyến/horizon, độ phủ BR-09, phiên bản thư viện).
   - `dropped-records.json` (thống kê số bản ghi GPS bị loại theo từng quy tắc).

### 3.3. Chạy thử nhanh không cần tải Kaggle (Dữ liệu mô phỏng — chỉ để kiểm chứng cơ chế)

```bash
cd ml
python -m smartbus_ml synth
python -m smartbus_ml train
```

---

## 4. Kịch bản Demo 3 vai trò (End-to-End Walkthrough)

Có thể dùng gói mô hình từ Bước 3 hoặc bộ fixture sẵn có tại `backend/src/test/resources/fixtures/` (`test-set.csv`, `rf.zip`, `lr.zip`, `dt.zip`, `svr.zip`):

1. **Admin — Nhập bộ test chuẩn (UC-11):**
   - Mở `http://localhost:5173/login`, đăng nhập tài khoản **Admin**.
   - Vào **Dữ liệu đánh giá → Nhập bộ test**, tải lên `test-hcm-v1.csv` (hoặc `test-set.csv`), lưu phiên bản rồi bấm **Đặt làm bộ hiện hành**.
2. **Data Scientist — Nhập 4 gói mô hình (UC-07, UC-08, UC-12):**
   - Đăng xuất, đăng nhập tài khoản **Data Scientist**.
   - Vào **Nhập mô hình**, lần lượt tải lên 4 gói `rf`, `lr`, `dt`, `svr` (`.zip`). Xác nhận cả 5 tiêu chí kiểm định đều đạt.
   - Chuyển sang **Kết quả đánh giá** để xem tác vụ tự động chạy xong, bảng so sánh MAE/RMSE/R² và biểu đồ cột ngang MAE.
3. **Admin — So sánh, Kích hoạt & Khôi phục mô hình (UC-09):**
   - Đăng nhập lại **Admin**, vào **Kết quả đánh giá** (đối chiếu) và **Phiên bản mô hình**.
   - Bấm **Kích hoạt** trên phiên bản Random Forest tốt nhất (xác nhận hộp thoại so sánh trước khi chuyển).
4. **Bus User — Tra cứu & Xem ETA dự đoán (UC-01, UC-02, UC-03):**
   - Mở trang chủ `/` (không cần đăng nhập).
   - Tìm tuyến `01` → đổi chiều đi/về → bấm **Xem giờ đến** trên một xe đang chạy → kiểm tra số phút chờ, giờ đến dự kiến, nhãn **Dự đoán**, độ tươi dữ liệu (`Cập nhật X giây trước`) và dòng **Tham khảo từ nhà xe: Lịch chạy**.

---

## 5. Kiểm thử tự động (Automated Verification)

```bash
# 1. ML Pipeline
cd ml && python -m pytest -q

# 2. Big Data (phần Python)
cd bigdata && python -m pytest -q

# 3. Frontend (Lint + Unit Test + Production Build)
cd frontend && npm run lint && npm test && npm run build

# 4. Backend (JDK 25 + Embedded PostgreSQL)
cd backend && ./mvnw -B verify
```

Hoặc chạy gộp trên Windows kèm lưu log bằng chứng:
```powershell
powershell -NoProfile -File tools/review-loop.ps1
```

---

## 6. Xử lý sự cố thường gặp (Troubleshooting)

- **Cổng `8080` hoặc `5173` đang bị chiếm:** Đổi biến `PORT` cho backend hoặc thêm `--port 5174` cho Vite.
- **Thiếu bộ nhớ (OOM) khi chạy Docker / Spark / ML:** Cấp tối thiểu **8 GB RAM** cho Docker Desktop (khuyến nghị 16 GB khi bật `--profile bigdata`); với pipeline `ml/` local, không đặt quá 4 GB file JSON vào `ml/data/raw/` (dùng Spark Batch cho tập 34,9 GB).
- **Lỗi `JAVA_HOME` hoặc sai phiên bản JDK:** Backend yêu cầu **JDK 25**. Trên Windows PowerShell, đặt `$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-25..."` hoặc truyền `-JavaHome <path>` cho `tools/review-loop.ps1`.
- **Lỗi `ZoneInfoNotFoundError` trên Windows khi chạy Python:** Hệ thống đã tích hợp fallback cố định UTC+7 (`Asia/Ho_Chi_Minh`) trong `ml/smartbus_ml/features.py`; không cần cài thêm `tzdata`.
- **Backend bị dừng đột ngột khi dùng `spring-boot:test-run`:** Kiểm tra Task Manager để đóng các tiến trình `postgres` con nằm trong `%TEMP%\embedded-pg` trước khi chạy lại.
