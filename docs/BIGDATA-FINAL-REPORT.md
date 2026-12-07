# BÁO CÁO CUỐI KỲ BIG DATA — SMART BUS ARRIVAL PREDICTION SYSTEM (TP.HCM)

> **Môn học:** Big Data / Hệ thống Dữ liệu Lớn (Học kỳ 261) · **Trường:** Đại học Bách Khoa TP.HCM (HCMUT)
> **Nhóm thực hiện:** Nhóm 7 · **Hệ thống:** Smart Bus Arrival Prediction (Kafka · PySpark · HDFS Lakehouse/Warehouse · ONNX · Spring Boot · React)
> **Giảng viên hướng dẫn:** `[Điền tên Giảng viên]` · **Ngày nộp:** `[Điền ngày nộp]`

---

## Liên kết bàn giao & Thông tin liên hệ (Header Links & Contacts)

| Mục | Đường dẫn / Thông tin | Trạng thái kiểm tra quyền truy cập |
|---|---|---|
| **Link 1 — Shared Drive (Dataset, Code, Manuals)** | `[https://drive.google.com/drive/folders/YOUR_FOLDER_ID]` | `[ ] Đã bật "Anyone with the link can view" & kiểm tra ẩn danh` |
| **Link 2 — YouTube Demo Video (10 phút)** | `[https://youtu.be/YOUR_VIDEO_ID]` | `[ ] Đã đặt Public / Unlisted & kiểm tra khi chưa đăng nhập` |
| **Figma UI Kit (Tham chiếu thiết kế UI/UX)** | [Smart Bus App UI Kit](https://www.figma.com/design/gKZOPaMDezkY9mH8DcHNSg/Smart-Bus-App-UI-Kit) | 76 màn hình × 3 kích thước (Desktop 1440 · Tablet 834 · Mobile 390) |

### Cấu trúc thư mục Shared Drive (Link 1)

- `Dataset/`: Liên kết & giấy phép Kaggle *HCMC Bus GPS Dataset* (517 file JSON, 34,9 GB), `vehicle_route_mapping.csv`, dữ liệu seed tuyến/trạm TP.HCM (`routes`, `stations`, `route_stops`, `schedules`, `data/seed-mcpt`), tập kiểm thử xuất từ pipeline (`test-hcm-v1.csv`) và mẫu JSON gốc.
- `Code/`: Bản đóng gói toàn bộ mã nguồn repository (`bigdata/`, `ml/`, `backend/`, `frontend/`, `docs/`, `nginx/`, `tools/`, `docker-compose.yml`), không chứa `node_modules`, `target`, `.venv`, `.env` hay khóa bí mật.
- `Manuals/`: Tài liệu hướng dẫn tái lập [REPRODUCTION-MANUAL.md](REPRODUCTION-MANUAL.md) và hướng dẫn vận hành cụm Big Data [bigdata/README.md](../bigdata/README.md).
- `Models/` *(bổ sung)*: Các gói mô hình ONNX đã huấn luyện (`rf-*.zip`, `lr-*.zip`, `dt-*.zip`, `svr-*.zip`), `report.json`, `dropped-records.json`, `sensor_profile.json`.

### Thông tin liên hệ sinh viên (Student Contacts) & Phân công công việc

| STT | Họ và tên | MSSV | Vai trò & Phần phụ trách chính | Email | Zalo |
|---|---|---|---|---|---|
| 1 | Thái Ngọc Rạng | `2570785` | Kiến trúc Big Data (Kafka, PySpark Batch & Structured Streaming, HDFS Lakehouse/Warehouse), Backend/Frontend, Pipeline ML/ONNX | `[rang.thai@hcmut.edu.vn]` | `[09xx xxx xxx]` |
| 2 | Nguyễn Minh Điềm | `[Điền MSSV]` | Phân tích nghiệp vụ & Use Cases, Thiết kế UI/UX Figma, Đánh giá thực nghiệm, Tài liệu & Video Demo | `[diem.nguyen@hcmut.edu.vn]` | `[09xx xxx xxx]` |

---

## 1. Xác định các bên liên quan và lợi ích mang lại (Stakeholders & Benefits)

### 1.1. Bảng phân tích các bên liên quan

| Stakeholder | Nhu cầu & Vấn đề hiện tại (Pain Points) | Tương tác với hệ thống | Lợi ích từ hệ thống Big Data & AI (Benefits) | Chỉ số đo lường lợi ích (KPI) | Use Cases / FR liên quan |
|---|---|---|---|---|---|
| **Bus User (Hành khách đi xe buýt)** | Không biết chính xác khi nào xe đến trạm; dữ liệu GPS thực tế thường đến trễ/mất tín hiệu/lộn thứ tự; lịch chạy tĩnh sai lệch lớn giờ cao điểm. | Không cần đăng nhập. Tra cứu bản đồ TP.HCM, tuyến/trạm, xem ETA thời gian thực (từ luồng Kafka/Spark → Redis), khoảng sai số `± N phút`, độ tươi vị trí và tham khảo lịch chạy. | Giảm thời gian chờ đợi bất định; nhận cảnh báo minh bạch khi xe mất tín hiệu (`STALE_POSITION`) thay vì bị hiển thị số phút sai lệch cũ. | MAE (phút); độ trễ cập nhật đầu-cuối (end-to-end latency); 100% tuân thủ BR-01..BR-09. | UC-01, UC-02, UC-03; FR-01..FR-06 |
| **Administrator (Quản trị viên hệ thống)** | Dữ liệu tuyến/trạm thay đổi liên tục; rủi ro đưa mô hình AI chưa kiểm chứng hoặc bị rò rỉ dữ liệu lên phục vụ luồng thời gian thực. | Đăng nhập JWT (`ADMIN`). Quản lý dữ liệu vận hành, bộ test chuẩn (holdout), xem kết quả so sánh đa mô hình, **kiểm duyệt & kích hoạt / rollback phiên bản mô hình** trên UI (luồng Spark Streaming tự động đổi mô hình trong 15s). | Kiểm soát chặt chẽ chất lượng mô hình trước khi ra production (Admin verification gate); có lịch sử kiểm toán và rollback tức thì < 5s khi phát hiện model drift. | 0 mô hình chưa kiểm duyệt được phục vụ; thời gian hot-swap trên Spark Streaming ≤ 15s; 100% lịch sử kích hoạt có người thực hiện. | UC-04, UC-05, UC-09, UC-10, UC-11, UC-12; FR-07..FR-09, FR-13, FR-14 |
| **Data Scientist (Nhà khoa học dữ liệu)** | Bộ dữ liệu Kaggle HCMC Bus GPS dung lượng **34,9 GB** (517 file JSON) vượt quá bộ nhớ RAM máy đơn; khó đảm bảo nhất quán giữa tiền xử lý offline và phục vụ online. | Khám phá Data Lakehouse / Data Warehouse qua JupyterLab + Spark SQL (`bigdata/notebooks/data_scientist.ipynb`), chạy Spark Batch huấn luyện đa mô hình, nộp gói `.zip` ONNX lên web (`DATA_SCIENTIST`) và theo dõi đánh giá tự động + model drift. | Xử lý song song toàn bộ 34,9 GB dữ liệu qua HDFS Medallion (`bronze → silver → gold`), so sánh công bằng ≥ 5 mô hình/baseline trên cùng tập holdout chống leakage, theo dõi chất lượng dự đoán thực tế sau chuyến (`gold/prediction_quality`). | 100% gói ONNX đạt parity (`max diff ≤ 1e-2`) và 0% trùng `trip_id` với tập test; tự động cảnh báo drift khi MAE tăng > 25%. | UC-06, UC-07, UC-08, UC-10, UC-12; FR-10..FR-13 |
| **Đơn vị vận hành xe buýt (Bus Operator)** *(gián tiếp)* | Thiếu số liệu thống kê tốc độ và tỷ lệ ùn tắc theo tuyến/khung giờ để điều chỉnh tần suất xe. | Đọc bảng tổng hợp `bus.route.stats` (cửa sổ 5 phút) và bảng Data Warehouse `gold/warehouse/mart_route_hourly`. | Phát hiện tuyến/khung giờ có `slow_share` (< 10 km/h) cao để tối ưu biểu đồ chạy và điều độ xe. | Tỷ lệ chuyến đúng giờ; tốc độ trung vị và tỷ lệ chậm theo khung giờ cao điểm. | `route-stats`, `mart_route_hourly` |
| **Cơ quan quản lý giao thông (MCPT TP.HCM)** *(gián tiếp)* | Cần chuẩn hóa và minh bạch hóa thông tin vận tải công cộng cho người dân trên toàn mạng lưới TP.HCM. | Cung cấp chuẩn dữ liệu tuyến/trạm `buyttphcm.com.vn` (`148` tuyến seed / `195` tuyến mở rộng MCPT). | Tăng độ tin cậy của hệ thống xe buýt công cộng, thúc đẩy chuyển dịch hành vi đi lại bền vững. | Độ phủ mạng lưới tuyến/trạm; tỷ lệ yêu cầu tra cứu thành công. | FR-01..FR-06, `tools/seed/` |

### 1.2. Phân tách trách nhiệm (Separation of Duties) & Phạm vi

- **Cơ chế kiểm soát chéo (FR-13):** Data Scientist chỉ có quyền huấn luyện và nộp gói mô hình (không thấy và không sửa được bộ test chuẩn của Admin, không tự kích hoạt mô hình). Admin giữ bộ test chuẩn, kiểm duyệt kết quả đánh giá và quyết định phiên bản mô hình phục vụ cho cả Web API lẫn Spark Structured Streaming.
- **Phạm vi:** Hệ thống xử lý mạng lưới xe buýt TP.HCM (148 tuyến / 4.693 trạm trong web app; 195 tuyến / 6.058 trạm khi đồng bộ crawler MCPT); không bao gồm bán vé điện tử hay dữ liệu cảm biến giao thông bên ngoài.

---

## 2. Cơ sở lý thuyết các thuật toán sử dụng (Theory of Algorithms)

Để đáp ứng yêu cầu **xây dựng và so sánh đa mô hình AI (≥ 3 mô hình thuộc nhiều họ khác nhau)** cho bài toán hồi quy thời gian đến (ETA), hệ thống triển khai **5 phương pháp** trên cùng chiến lược chia tập theo thời gian có purge (`purged-trip-evidence-v1`):

### 2.1. Phát biểu bài toán hồi quy ETA

Tại thời điểm quan sát $t_{\text{obs}}$, xe buýt trên tuyến $r$, chiều $d$ còn cách trạm đích $s$ phía trước một quãng đường $D$ (m) và $k$ trạm. Nhãn thực tế là:

$$y_i = \frac{t_{\text{arrival}}(i) - t_{\text{obs}}(i)}{60} \quad (\text{phút}), \qquad 0 < y_i \le 180$$

### 2.2. Các họ thuật toán AI & Baseline đã triển khai

| # | Thuật toán | Họ mô hình | Cơ sở toán học & Vai trò trong hệ thống | Triển khai |
|---|---|---|---|---|
| 1 | **Random Forest Regression** *(Chính)* | Ensemble phi tuyến (Bagging + Random Subspace) | Kết hợp $B$ cây hồi quy CART độc lập trên mẫu bootstrap (`max_samples=0.5`), chọn ngẫu nhiên tập con đặc trưng tại mỗi nút chia: $\hat{y}_{\text{RF}}(\mathbf{x}) = \frac{1}{B}\sum_{b=1}^{B} T_b(\mathbf{x})$. Giảm phương sai xuống $\rho\sigma^2 + \frac{1-\rho}{B}\sigma^2$ mà không tăng bias. Xuất ONNX opset 17 (`n_estimators=60`, `max_depth=14`, `min_samples_leaf=20`). | `ml/smartbus_ml/train.py` & ONNX Serving |
| 2 | **Spark MLlib Distributed Random Forest** | Ensemble phân tán (Big Data Distributed Training) | Huấn luyện phân tán trực tiếp trên toàn bộ bảng `gold/samples` trong HDFS (không bị giới hạn RAM driver như scikit-learn), sử dụng `VectorAssembler` + `pyspark.ml.regression.RandomForestRegressor` (`numTrees=40`, `maxDepth=12`, `subsamplingRate=0.5`). | `bigdata/notebooks/data_scientist.ipynb` |
| 3 | **Seasonal Historical Median Baseline** | Chuỗi thời gian / Mùa vụ phi tham số (Time-Series Seasonal) | Ước lượng thời gian di chuyển theo **trung vị lịch sử phân tầng theo chu kỳ mùa vụ** `(route_id, direction, stops_remaining, hour_band, is_weekend)` với cơ chế lùi cấp (hierarchical backoff) → `(route_id, direction, stops_remaining)` → `(route_id, stops_remaining)` → trung vị toàn cục. Đo lợi ích thực sự của mô hình ML sử dụng vận tốc tức thời so với thống kê mùa vụ thuần túy. | `ml/smartbus_ml/train.py` (`SeasonalMedianBaseline`) |
| 4 | **Decision Tree Regressor (CART)** | Cây quyết định đơn | Phân hoạch không gian đặc trưng tối thiểu hóa tổng MSE có trọng số $G(Q_m, j, s) = \frac{N_L}{N_m}H(Q_L) + \frac{N_R}{N_m}H(Q_R)$ (`max_depth=14`, `min_samples_leaf=5`). Đo trực tiếp mức giảm phương sai do cơ chế Bagging của Random Forest mang lại. | `ml/smartbus_ml/train.py` & ONNX |
| 5 | **Linear Regression & SVR (RBF Kernel)** | Tuyến tính & Kernel phi tuyến | **Linear Regression:** $\min_{\mathbf{w},b}\sum(y_i - \mathbf{w}^\top\mathbf{x}_i - b)^2$ kiểm chứng tính phi tuyến của bài toán. **SVR:** tối thiểu hóa $\frac{1}{2}\|\mathbf{w}\|^2 + C\sum(\xi_i + \xi_i^*)$ với hàm mất mát $\varepsilon$-insensitive (`C=10.0`, `epsilon=0.5`, chuẩn hóa `StandardScaler` trong `Pipeline`; giới hạn `max_samples=8000` do độ phức tạp $O(n^2\text{–}n^3)$). | `ml/smartbus_ml/train.py` & ONNX |

### 2.3. Khoảng bất định dự đoán (BR-09) & Tìm kiếm siêu tham số

- **Khoảng bất định `± N phút` (BR-09):** Từ phân phối dự đoán của $B$ cây thành phần trong Random Forest $\{T_1(\mathbf{x}), \dots, T_B(\mathbf{x})\}$, hệ thống tính nửa độ rộng khoảng phân vị $P_{10}$–$P_{90}$:
  $$\Delta(\mathbf{x}) = \max\left(1,\; \text{round}\left(\frac{P_{90}(\{T_b(\mathbf{x})\}) - P_{10}(\{T_b(\mathbf{x})\})}{2}\right)\right)$$
- **Tìm kiếm siêu tham số không rò rỉ (`tune_random_forest`):** Thực hiện lưới thử nghiệm siêu tham số (`n_estimators`, `max_depth`, `min_samples_leaf`) **chỉ trên tập `validation`**, ghi log toàn bộ các thử nghiệm (`params`, `val_mae`, `val_rmse`, `val_r2`, `train_seconds`), tuyệt đối không đọc tập `test` trong quá trình chọn tham số.

### 2.4. Chỉ số đánh giá & Chia tập chống rò rỉ dữ liệu

$$\text{MAE} = \frac{1}{n}\sum_{i=1}^{n}|y_i - \hat{y}_i|, \qquad \text{RMSE} = \sqrt{\frac{1}{n}\sum_{i=1}^{n}(y_i - \hat{y}_i)^2}, \qquad R^2 = 1 - \frac{\sum_{i=1}^{n}(y_i - \hat{y}_i)^2}{\sum_{i=1}^{n}(y_i - \bar{y})^2}$$

- **Purged Chronological Split (`ml/smartbus_ml/split.py` & `bigdata/smartbus_bigdata/batch/split.py`):** Chia toàn bộ chuyến xe theo mốc thời gian (`train < validation < test`, 70% / 15% / 15% số chuyến hoặc theo cutoff cố định) và **loại bỏ (purge) mọi chuyến có `observed_at` hoặc `label_available_at` cắt ngang ranh giới cutoff**, loại bỏ hoàn toàn rò rỉ dữ liệu tương lai cả trên cục bộ lẫn cụm Spark.

---

## 3. Thiết kế hệ thống Big Data toàn diện (Whole System Design)

### 3.1. Kiến trúc Lambda / Lakehouse tổng thể

Hệ thống tích hợp đầy đủ 4 trụ cột của kiến trúc Big Data hiện đại: **(1) Speed Layer (Kafka ↔ PySpark Structured Streaming)**, **(2) Batch & Data Warehouse Layer (HDFS Medallion Lakehouse + Gold Marts + Spark SQL)**, **(3) Model Governance & Serving Layer (Admin Verification Gate, Versioning, ONNX Hot-Swap)**, và **(4) UI/UX Web App đa vai trò theo Figma** (xem thêm [docs/architecture.md](architecture.md)):

```mermaid
flowchart LR
    user(["👤 Bus User"])
    admin(["🛠️ Admin"])
    ds(["🔬 Data Scientist"])

    subgraph speed["Speed Layer — Real-Time Streaming"]
        sensor["GPS Sensor Simulator / Replay<br/>(AR(1) delay, out-of-order, resend)"]
        kafka_in[["Apache Kafka<br/>bus.gps.raw (6p, key=vehicle)"]]
        spark_st["PySpark Structured Streaming<br/>1) archive-gps  2) dlq-corrupt<br/>3) predict-eta  4) route-stats"]
        kafka_out[["Apache Kafka<br/>bus.gps.matched · bus.eta.predictions<br/>bus.route.stats · bus.gps.dlq"]]
        sensor --> kafka_in --> spark_st --> kafka_out
    end

    subgraph warehouse["Batch Layer — HDFS Data Lakehouse & Warehouse"]
        kaggle["Kaggle HCMC Bus GPS<br/>517 JSON · 34.9 GB"]
        bronze[("HDFS Bronze<br/>bronze/gps · stream/gps · stream/dlq")]
        silver[("HDFS Silver<br/>silver/gps (9 cleaning rules)")]
        gold[("HDFS Gold / Data Warehouse<br/>gold/trips · gold/samples · gold/splits<br/>gold/prediction_quality<br/>gold/warehouse/mart_*")]
        spark_b["PySpark Batch & Warehouse<br/>ingest → clean → trips → samples<br/>→ profile → train → warehouse"]
        jupyter["JupyterLab + Spark SQL<br/>+ Spark MLlib RF"]
        kaggle --> spark_b
        spark_b <--> bronze
        spark_b <--> silver
        spark_b <--> gold
        gold --> jupyter
    end

    subgraph gov["Governance, Serving & UI/UX Layer"]
        web["React 19 + TypeScript + Leaflet<br/>Desktop 1440 · Tablet 834 · Mobile 390"]
        api["Spring Boot 4 (Java 25)<br/>JWT RBAC · 5-Check Validator<br/>EvaluationWorker · ONNX Runtime"]
        pg[("PostgreSQL<br/>Transit · ModelVersion<br/>EvaluationJob · ModelActivation")]
        redis[("Redis<br/>smartbus:veh:* (Atomic Lua CAS)")]
        user --> web
        admin --> web
        ds --> web
        web --> api
        api --> pg
        api --> redis
    end

    spark_st -- "Atomic Lua CAS<br/>(monotonic observedAt)" --> redis
    spark_st -- "Parquet (date, batch_id)" --> bronze
    spark_st -- "stream/predictions" --> gold
    pg -. "Poll active model (15s)" .-> spark_st
    spark_b -- "packages/*.zip + test-*.csv" --> ds
    ds --> jupyter
```

### 3.2. Thiết kế tầng Kafka ↔ PySpark Structured Streaming

#### (a) Đặc tả 5 Kafka Topics (`schema_version = "1.0"`)

| Topic | Partitions | Partition Key | Producer | Consumer | Retention | Mục đích & Ví dụ Schema |
|---|---|---|---|---|---|---|
| `bus.gps.raw` | 6 | `vehicle` (hash 64 ký tự) | `sensor/producer.py` (idempotent) | Spark `archive-gps`, `dlq-corrupt`, `predict-eta` | 24h | Bản tin gốc UFMS `MsgType_BusWayPoint` JSON. Đảm bảo mọi fix của cùng 1 xe vào cùng partition. |
| `bus.gps.matched` | 6 | `vehicle` | Spark `predict-eta` | Spark `route-stats`, Monitoring | 24h | Mọi fix sau map-matching kèm `status` (`matched`, `duplicate`, `outdated`, `off_route`, `outside_city`, `gps_jump`, `unknown_vehicle`, `invalid`, `future`), `skew_s`, `event_id`, `schema_version`. |
| `bus.eta.predictions` | 6 | `vehicle` | Spark `predict-eta` | Downstream consumers / Analytics | 24h | Dự đoán ETA cho tối đa 30 trạm phía trước của mỗi fix `matched`, kèm `model_code`, `event_id = vehicle:ts:model_code`, `schema_version`. |
| `bus.route.stats` | 3 | `route_id:direction` | Spark `route-stats` | Monitoring / Operator Dashboard | 24h | Thống kê cửa sổ tumbling 5 phút (watermark 3 phút): `fixes`, `buses` (HyperLogLog++), `speed_avg_kmh`, `slow_share`, `out_of_order`, `skew_avg_s`, `skew_max_s`, `stats_id`, `schema_version`. |
| `bus.gps.dlq` | 3 | `raw_key` | Spark `dlq-corrupt` | Alerting / Audit | 24h | **Dead-Letter Queue:** Chứa bản tin JSON hỏng (`malformed_json`), sai `msgType`, hoặc thiếu `vehicle`/`datetime` kèm `reason` và `ingest_ts` để không làm rơi dữ liệu im lặng. |

#### (b) 4 Truy vấn Spark Structured Streaming & Bảo đảm xử lý (`bigdata/smartbus_bigdata/stream/job.py`)

1. **`archive-gps`** (Trigger `1 minute`): Ghi toàn bộ fix hợp lệ vào HDFS `stream/gps` phân vùng theo `date` kèm `ingest_ts` và `skew_s = ingest_ts - ts`.
2. **`dlq-corrupt`** (Trigger `5 seconds`): Tách các bản tin JSON lỗi/sai envelope → đẩy sang Kafka `bus.gps.dlq`, lưu HDFS `stream/dlq`, và ghi bộ đếm lỗi vào `out/metrics/dlq-corrupt.jsonl`.
3. **`predict-eta`** (Trigger `5 seconds`, `maxOffsetsPerTrigger = 50,000`):
   - Dùng `groupBy("vehicle").applyInPandasWithState` (`ProcessingTimeTimeout = 30 phút`) lưu trạng thái vị trí hợp lệ gần nhất của từng xe.
   - Ghi vị trí `matched` vào Redis bằng **Atomic Lua Script (`COMPARE_AND_SET_POSITION_LUA` trong `sinks.py`)** kiểm tra `current_observedAt <= new_observedAt`, đảm bảo **không bao giờ** ghi đè vị trí mới bằng micro-batch trễ/replay.
   - Broadcast mô hình ONNX đang được Admin kích hoạt từ PostgreSQL (làm mới mỗi `15 giây`), suy luận song song bằng `mapInPandas` cho tối đa 30 trạm phía trước, xuất Kafka `bus.eta.predictions` và HDFS `stream/predictions`.
4. **`route-stats`** (Trigger `5 seconds`, `outputMode = append`): Đọc `bus.gps.matched`, lọc bỏ fix `future` (tránh kéo watermark sai lệch), đặt `watermark = 3 minutes` (bao phủ 99% độ trễ đo được trên dữ liệu thật), `dropDuplicatesWithinWatermark(["vehicle", "ts"])`, gom cửa sổ tumbling `5 minutes` theo `(route_id, direction)`.

- **Đảm bảo giao nhận (Delivery Guarantees):** Checkpoint HDFS lưu Kafka offsets + trạng thái `applyInPandasWithState`. Ghi Parquet theo phân vùng `(date, batch_id)` chế độ `partitionOverwriteMode=dynamic` → **idempotent (exactly-once)** với HDFS; Lua CAS → **idempotent & monotonic** với Redis; khóa `event_id` / `stats_id` → **at-least-once with deduplication** với Kafka.
- **Giám sát hiệu năng & Chất lượng dữ liệu:** `StreamingQueryListener` ghi thông số mỗi trigger (`numInputRows`, `inputRowsPerSecond`, `processedRowsPerSecond`, `durationMs`, `numRowsDroppedByWatermark`, `memoryUsedBytes`) vào `out/metrics/<query>.jsonl`; lệnh `python -m smartbus_bigdata metrics-summary` (`stream/metrics.py`) tổng hợp ngay tỷ lệ từng trạng thái lọc dữ liệu, số bản tin DLQ và phân vị độ trễ p50/p95/max.
- **Quyết định kiến trúc Serving (Redis on-demand vs Kafka `bus.eta.predictions`):** Spark Streaming vừa cập nhật vị trí xe sang Redis (`smartbus:veh:*`) vừa xuất dự đoán hàng loạt ra Kafka `bus.eta.predictions` và HDFS `stream/predictions`. Backend Spring Boot đọc vị trí mới nhất từ Redis và chạy suy luận ONNX trực tiếp theo yêu cầu người dùng để (1) tính lại đồng hồ đếm ngược tức thời theo từng giây (BR-03), (2) cắt trạng thái `STALE_POSITION` chính xác tại ngưỡng 120s (BR-04) mà không phụ thuộc chu kỳ micro-batch 5s; trong khi `bus.eta.predictions` & `stream/predictions` phục vụ hệ thống tiêu thụ downstream và bảng kiểm định chất lượng hậu nghiệm `gold/prediction_quality`.
- **Quyết định xử lý Stuck Sensor & Chuyển tuyến đột ngột:** Khi xe đứng yên lâu (ví dụ nghỉ tại bến với động cơ bật), `matcher.py` giữ nguyên vị trí hợp lệ trên tuyến với `speed_kmh = 0` và `state_timeout_ms = 30 phút` sẽ tự giải phóng trạng thái nếu xe ngừng phát tín hiệu; trường hợp xe "nhảy cóc" giữa hai vị trí xa nhau với vận tốc suy luận > 150 km/h bị chặn bởi quy tắc `gps_jump` (không làm hỏng state).

### 3.3. Thiết kế AI ↔ Data Warehouse (HDFS Medallion Lakehouse + Gold Marts)

Hệ thống tổ chức dữ liệu theo kiến trúc **Medallion Lakehouse / Data Warehouse** trên HDFS Parquet, truy vấn qua **Spark SQL**, kèm chính sách lưu trữ & phân vùng rõ ràng theo từng tầng (Kafka retention `24h`, HDFS Bronze/Stream `30–90 ngày` theo phân vùng `date`, HDFS Gold Marts & Models lưu trữ dài hạn):

| Tầng | Đường dẫn HDFS (`/smartbus/...`) | Phân vùng | Vai trò trong vòng đời AI ↔ Data Warehouse |
|---|---|---|---|
| **Bronze** | `bronze/gps`, `stream/gps`, `stream/dlq` | `date` | Dữ liệu thô nguyên bản (517 file Kaggle + bản ghi Kafka), giữ nguyên `source_file` và `arrival` order. |
| **Silver** | `silver/gps` | `date` | Dữ liệu đã qua 9 quy tắc làm sạch tất định (`clean.py`), khử trùng bằng `min_by`, gắn `route_candidates`. |
| **Gold (Training Store)** | `gold/trips`, `gold/samples`, `gold/splits` | `date` | Bảng chuẩn cho huấn luyện AI (`samples` có nhãn `minutes_to_arrival` & `label_available_at`; `splits` lưu phân chia thời gian chống leakage). |
| **Gold (Feedback Loop)** | `gold/prediction_quality` | `date` | **Khép vòng AI ↔ Data Warehouse (`batch/warehouse.py`):** Đối chiếu dự đoán ETA trực tuyến (`stream/predictions`) với thời điểm xe thực tế vượt qua trạm (`gold/trips` + `reference/route_stops`), tính `abs_error_min`, `sq_error`, `within_tolerance`. |
| **Gold (Warehouse Marts)** | `gold/warehouse/mart_prediction_drift`, `gold/warehouse/mart_route_hourly` | — | Bảng phân tích cho Admin/DS/Operator: theo dõi **model drift** hàng ngày theo `model_code` (cờ `drift_alert` khi MAE vượt `1.25×` baseline) và thống kê tốc độ/tỷ lệ ùn tắc theo tuyến × chiều × giờ. |
| **Model & Audit Store** | `models/`, `reports/` + PostgreSQL | — | Lưu gói `.zip` ONNX, `test-hcm-v1.csv`, báo cáo từng bước batch; đồng bộ phiên bản mô hình với bảng `model_version` & `model_activation` của PostgreSQL. |

### 3.4. Quy trình Admin kiểm duyệt & UI chọn phiên bản mô hình

- **Cổng kiểm duyệt (Verification Gate):** Vòng đời mô hình tuân thủ nghiêm ngặt `UPLOADED → VALIDATED (5/5 checks) → EVALUATED (auto-eval trên bộ test chuẩn, 0 trùng trip_id) → ACTIVE`.
- **UI chọn mô hình có versioning (`/admin/models` & `/admin/results`):** Hiển thị toàn bộ phiên bản kèm thuật toán, `data_version`, `pipeline_version`, chỉ số `MAE (phút) ↓`, `RMSE (phút) ↓`, `R² ↑`, cột chênh lệch `Δ` so với bản đang chạy, biểu đồ cột ngang MAE, nút **Kích hoạt** (có hộp thoại so sánh & chạy thử canary ONNX) và **Khôi phục (Rollback)** kèm lịch sử kiểm toán ai/khi nào/từ phiên bản nào.
- **Đồng bộ thời gian thực:** Khi Admin kích hoạt phiên bản mới trên UI, bảng `model_activation` trong PostgreSQL cập nhật → cả `ActiveModelProvider` (Spring Boot) lẫn `PostgresModels` (Spark Streaming, `model_refresh_s = 15s`) tự động chuyển sang phục vụ mô hình mới mà không cần khởi động lại cụm.
- **Kiến trúc UI/UX (Figma):** 3 vai trò (Bus User, Admin, Data Scientist), responsive Desktop 1440 / Tablet 834 / Mobile 390 với Mobile Bottom Sheet (`peek/half/full`), độ tươi vị trí tương đối (`Cập nhật X giây trước`), khoảng sai số `± N phút` (BR-09), và 12 Use Cases (UC-01..UC-12). *(Chi tiết ER Diagram, Sequence Diagrams, API và BR-01..BR-09 xem tại [docs/FINAL-REPORT.md](FINAL-REPORT.md)).*

---

## 4. Mô tả Dataset và Xử lý dữ liệu thiếu / bất thường (Dataset & Preprocessing)

### 4.1. Đặc trưng 3V (Volume, Velocity, Variety) của Dataset

| Đặc trưng | Số liệu thực tế đo được | Ý nghĩa kỹ thuật |
|---|---|---|
| **Volume** | **34,85 GB**, **517 file JSON**, **103.022.631 bản tin thô** (`20/03/2025 – 11/05/2025`), **967 xe**, **33 mã tuyến** (~2,86 triệu fix/ngày). | Vượt giới hạn RAM máy đơn → bắt buộc dùng HDFS + PySpark xử lý phân tán và định nghĩa explicit schema tránh full scan. |
| **Velocity** | Đo trên 16 file ngày 22/03/2025 (`2.855.614` fix gốc): độ trễ đến trung vị **40 s**, p90 **93 s**, p99 **180 s**, max **12,4 giờ**; **32,7%** fix đến sau fix mới hơn của chính xe đó; **28,8%** bản ghi trùng `(vehicle, ts)` (`822.147` bản gửi lại); có **5 file bão gửi lại** (`sub_raw_94..98`: 143.000 bản tin trong 27s). | Đòi hỏi Stateful Map-Matching theo từng xe, Watermark **3 phút** (bao phủ 99% độ trễ), khử trùng theo `(vehicle, ts)` (RotatingBloomFilter + min_by) và chặn bản tin đồng hồ sai (`future`). |
| **Variety** | Protobuf-JSON (bỏ trường giá trị `0`/`false`, ~10% xe không gửi `speed`), CSV ánh xạ biển số (`vehicle_route_mapping.csv`, 258 xe chạy nhiều tuyến), Polyline & lịch chạy từ API MCPT (`buyttphcm.com.vn`: 148 tuyến seed / 195 tuyến mở rộng). | Đòi hỏi suy luận vận tốc từ 2 điểm GPS liên tiếp khi thiếu `speed`, phân giải tuyến động theo ngày/lộ trình và chuẩn hóa tọa độ/hướng. |

### 4.2. Bảng xử lý Dữ liệu thiếu (Missing) & Bất thường (Abnormal) — Đồng bộ Batch & Streaming

Mọi quy tắc xử lý giá trị thiếu và bất thường đều được đồng bộ giữa **Batch (`batch/clean.py`)** và **PySpark Streaming (`stream/matcher.py` + `stream/job.py`)**, đồng thời được kiểm chứng bằng unit test tự động (`bigdata/tests/test_matcher.py`, `test_spark_functions.py`):

| Nhóm | Quy tắc phát hiện | Xử lý ở Batch (`clean.py`) | Xử lý ở Streaming (`matcher.py` / `job.py`) | Số liệu thực đo 22/03/2025 (16 file, 2.855.614 fix) |
|---|---|---|---|---|
| **Missing / Corrupt** | JSON hỏng / sai `msgType` / thiếu `vehicle` hoặc `ts` | `mode=PERMISSIVE`, loại ở `missing_time_or_position` | Route sang **Dead-Letter Queue** (`bus.gps.dlq` + HDFS `stream/dlq` + `dlq-corrupt.jsonl`) | `0` (trong 16 file sạch) |
| **Missing** | Thiếu `lat` hoặc `lng` | Loại (`missing_time_or_position`) | Gán trạng thái `invalid`, giữ nguyên state xe, không dự đoán | `0` |
| **Missing** | Thiếu `speed_kmh` (~10% xe hoặc khi đứng yên) | Giữ fix, suy luận tốc độ ở bước tạo đặc trưng | Tính `derived_speed` từ 2 fix hợp lệ liên tiếp, kẹp trong `[0, 120]` km/h | ~10% xe không gửi speed |
| **Missing / Abnormal** | `heading` thiếu hoặc `= 360` / ngoài `[0, 360)` | Chuẩn hóa `pmod(heading, 360)` | Chuẩn hóa `heading % 360.0` (hoặc `NaN` nếu thiếu/không hữu hạn) | Chuẩn hóa modulo `360` |
| **Abnormal (Time)** | Thời gian ngoài `[2015-01-01, hiện tại + 1 ngày]` | Loại (`invalid_time`) | Gán `invalid` nếu `ts < 2015-01-01`; gán `future` nếu vượt `ingest_ts + 120s` (không làm trôi watermark) | `0` |
| **Abnormal (Dup)** | Bản gửi lại: trùng `(vehicle, ts)` cùng payload | Khử trùng tất định bằng `min_by` (`duplicate`) | Khử trùng bằng `RotatingBloomFilter` trong micro-batch & `duplicate` khi trùng `previous.ts`, giữ nguyên state | `822.147` bản gửi lại |
| **Abnormal (Conflict)** | Trùng `(vehicle, ts)` nhưng khác tọa độ/tốc độ | Giữ bản có `(lat, lng, speed, heading)` nhỏ nhất (`duplicate_conflict`) | Fix đến sau cùng `ts` bị gán `duplicate` | `2` bản mâu thuẫn |
| **Abnormal (Order)** | Fix đến muộn hơn fix mới nhất đã nhận của xe | Sắp xếp lại theo `(vehicle, date, ts)` | Gán `outdated`, đặt lên lộ trình để `route-stats` tính thống kê nhưng **không kéo lùi vị trí xe** | `32,7%` tổng số fix |
| **Abnormal (Geo)** | Tọa độ ngoài khung TP.HCM `[10.3, 106.3, 11.2, 107.1]` | Loại (`outside_city`) | Gán `outside_city`, giữ nguyên state xe | `7.220` fix |
| **Abnormal (Speed)** | Vận tốc `< 0` hoặc `> 120 km/h` | Xóa về `null`, giữ fix (`speed_out_of_range`) | Bỏ giá trị bất thường, thay bằng `derived_speed` kẹp `[0, 120]` km/h | `0` (22/03/2025) |
| **Abnormal (Jump)** | Bước nhảy GPS `> 150 km/h` | Loại điểm gai (`gps_jump`) bằng `lag`/`lead` | Gán `gps_jump` nếu khớp tuyến nhưng tốc độ dịch chuyển từ state trước `> 150 km/h` (trong cửa sổ 30 phút), không cập nhật state | `0` gai 2 phía |
| **Missing Ref / Off-Route** | Xe không có trong mapping / Tuyến thiếu hình học / Lệch tuyến `> 150 m` | Loại (`unknown_vehicle_route`, `route_without_geometry`, `off_route`, chuyến `< 8` điểm) | Gán `unknown_vehicle` hoặc `off_route`, giữ nguyên state | `900.338` lệch >150m + `52.248` chuyến ngắn → còn **`1.073.659` fix, `6.431` chuyến** trên 195 tuyến MCPT |

### 4.3. Đồng bộ 8 đặc trưng đầu vào (Offline & Online)

Cả Spark Batch, ML cục bộ, Spark Structured Streaming (`stream/predict.py`) và Backend Java (`FeatureCatalog.java`) sử dụng chung chính xác 8 đặc trưng: `route_id`, `direction`, `stops_remaining` (1..30), `distance_remaining_m` (>0), `hour` (0..23 UTC+7), `weekday` (0..6), `minute_of_day` (0..1439), `speed_kmh` (0..120).

---

## 5. Chi tiết AI Pipeline cho Huấn luyện và Triển khai (AI Pipeline)

### 5.1. Quy trình 7 bước Spark Batch & Data Warehouse (`bigdata/smartbus_bigdata/batch/`)

```mermaid
flowchart LR
    A["1. ingest<br/>Kaggle JSON + stream/gps<br/>→ bronze/gps"] --> B["2. clean<br/>9 quy tắc lọc<br/>→ silver/gps"]
    B --> C["3. trips<br/>applyInPandas map-match<br/>→ gold/trips"]
    C --> D["4. samples<br/>Gán nhãn + label_available_at<br/>→ gold/samples"]
    C --> E["5. profile<br/>Đo phân vị tốc độ & độ trễ<br/>→ sensor_profile.json"]
    D --> F["6. train<br/>Purged Split → 4 ONNX + Seasonal<br/>→ packages/*.zip + test.csv"]
    F --> G["7. warehouse<br/>Join stream/predictions vs actuals<br/>→ prediction_quality + drift mart"]
```

- **Dấu vân tay dữ liệu theo Content Manifest (`batch/train.py`):** Thay vì chỉ băm thời gian đầu/cuối, phiên bản dữ liệu `data_version` được tính bằng SHA-256 của manifest gồm: số dòng/số chuyến mỗi tập split, số mẫu & tổng nhãn theo từng tuyến, thời điểm đầu/cuối, và mã băm SHA-256 của toàn bộ `training_trips`.
- **Kiểm định gói mô hình ONNX (5 bước, FR-11) & Triển khai không gián đoạn:**
  1. Kiểm tra đủ 3 tệp (`model.onnx`, `metadata.json`, `trips.txt`).
  2. Xác thực schema `metadata.json` (`version` bất biến không cho ghi đè, `algorithm`, `trained_at`, `hyperparameters`, `library_versions`).
  3. Kiểm tra danh sách đặc trưng khớp `FeatureCatalog` và `output_unit == "minutes"`.
  4. Kiểm tra đồ thị protobuf ONNX (`OnnxStructure.java`) khớp cấu trúc thuật toán khai báo và parity `max |ONNX - sklearn| ≤ 1e-2`.
  5. Xác minh `trips.txt` khớp `trips_sha256` và giao tập `trip_id` với bộ test của Admin bằng rỗng (`∅`).
  6. Sau khi `EvaluationWorker` đánh giá xong và Admin kích hoạt (kèm chạy thử canary), cả Spring Boot API và Spark Structured Streaming tự động phục vụ phiên bản mới.

---

## 6. Kết quả đánh giá & Thực nghiệm Big Data (Evaluation Results)

> **Nguyên tắc minh bạch khoa học:** Mục **6.1** trình bày kết quả đo trực tiếp trên **dữ liệu GPS thật Kaggle TP.HCM (ngày 22/03/2025)**; Mục **6.2** trình bày **benchmark đa họ mô hình (5 thuật toán gồm Seasonal Baseline)** trên tập mô phỏng có kiểm soát để đo đầy đủ tốc độ huấn luyện, độ trễ suy luận, kích thước ONNX và độ phủ khoảng `± N` (không dùng làm tuyên bố độ chính xác giao thông thật); Mục **6.3** trình bày kết quả kiểm chứng streaming, chất lượng dữ liệu và kiểm thử tự động.

### 6.1. Kết quả thực nghiệm trên dữ liệu GPS thật — HCMC Bus GPS (Kaggle, 22/03/2025)

Đo trực tiếp trên **16 file JSON thực tế ngày 22/03/2025** (`2.855.614` fix gốc → `2.026.245` fix sạch → `1.073.659` fix khớp lộ trình trên **195 tuyến MCPT**, `6.431` chuyến, `1.176.059` mẫu có nhãn từ `5.115` chuyến; chia theo chuyến không rò rỉ: Train `869.499`, Validation `192.945`, Test `113.615`):

| Thuật toán | Bộ dữ liệu đánh giá | MAE Validation (phút) ↓ | MAE Test (phút) ↓ | RMSE Test (phút) ↓ | Ghi chú |
|---|---|---|---|---|---|
| **Random Forest Regression (chính)** | Kaggle HCMC GPS thật (22/03/2025) | **3,09** | **5,42** | **13,84** | Tốt nhất; khoảng `± N` hiệu chuẩn Split Conformal đạt độ phủ **~80,0%** |
| Decision Tree Regressor | Kaggle HCMC GPS thật (22/03/2025) | 3,31 | 5,82 | 14,29 | Baseline cây đơn CART |
| Support Vector Regression (SVR) | Kaggle HCMC GPS thật (22/03/2025) | 3,50 | 6,97 | 14,28 | Baseline kernel RBF (`max_samples=8.000`) |
| Linear Regression | Kaggle HCMC GPS thật (22/03/2025) | 5,16 | 7,59 | 15,28 | Baseline tuyến tính |

#### Hồ sơ kho lưu trữ 53 ngày & Tổng hợp thực nghiệm Big Data `E1–E6` (`bigdata/results/E1..E6.json`)

> **Phân biệt nguồn số liệu:** Số liệu **kho lưu trữ 53 ngày** đo trực tiếp trên bộ dữ liệu Kaggle gốc (`517` file JSON, `34,85 GB`, `103.022.631` bản tin thô từ `20/03/2025 – 11/05/2025`), trong khi bảng **`E1–E6`** dưới đây được tái lập và đo ở **chế độ benchmark cục bộ** (`bigdata/smartbus_bigdata/experiments/runner.py`, xuất vào `bigdata/results/E1..E6.json`, dùng mạng lưới trạm thật `data/seed-mcpt` cho `E6` đồ thị):

| Thực nghiệm | Chế độ chạy | Kết quả đo được (`bigdata/results/`) | Ý nghĩa kỹ thuật |
|---|---|---|---|
| **E1 — Parallel Scaling** | `local_multiprocess_partitions` (`240.000` bản ghi) | `1 worker`: `448,44 ms` (`535.194 rows/s`) · `2 workers`: `279,24 ms` (**`1,61×`**) · `4 workers`: `233,85 ms` (**`1,92×`**, `1.026.296 rows/s`) | Vượt rào cản GIL bằng phân hoạch đa tiến trình sau khi làm nóng pool (`ProcessPoolExecutor`). |
| **E2 — MapReduce Shuffle** | Local MapReduce (`21.072` bản ghi) | Naive: `211,27 ms`, `356.260 B` (`21.072` bản ghi shuffle) · In-Mapper Combiner: `121,40 ms`, `558 B` (`24` bản ghi) | Giảm **`99,84%`** dung lượng shuffle và rút ngắn thời gian thực thi. |
| **E3 — 8 Streaming Sketches** | Benchmark luồng (`21.072` sự kiện, `400` xe) | HyperLogLog (`4.096 B`): sai số **`1,08%`** (`404,3` vs `400`) · CMS (`21.760 B`): `max_abs_err = 0` · RotatingBloom (`41.356 B`): phát hiện `1.539` trùng (`exact = 1.511`) · DGIM (`13` buckets): `461` vs `404` | Chứng minh độ chính xác cao trong bộ nhớ hữu hạn (O(1) / O(log W)). |
| **E4 — Stream Stress Monitor** | `SKETCH_MONITOR` (`21.072` sự kiện) | `15.295,9 input rows/s` · `14.199,1 processed rows/s` · `duplicate_filtered = 1.511` · `skew p50 = 2,98 s`, `p95 = 12,33 s` | Giám sát độ trễ và phân vị bất thường luồng GPS theo thời gian thực. |
| **E5 — Fault Recovery** | Idempotent Replay (`19.561` duy nhất + replay `1.000`) | `unique_events_committed = 19.561` · `replayed_duplicates_suppressed = 2.511` · `duplicate_leak_count = 0` | Xác nhận cơ chế chống trùng khi replay checkpoint không rò rỉ bản ghi trùng. |
| **E6 — Graph & Latent Analytics** | Đồ thị MCPT thật (`5.959` nút trạm) + ma trận SVD (`24×16`) | **PPR Conductance** (seed `7274`): cộng đồng `150` trạm, conductance = **`0,0868`** · **SVD** (`rank=2`): phát hiện đỉnh bất thường `route_id=1, time_slot="8"` (`4,5` vs `10,87 km/h`, `z = -12,64`) · **LSH**: `0,7551` · **FP-Growth**: `14` luật (`{03}→{08}`, `lift=4,0`) · **BFR**: 3 cụm (`120/100/90` điểm) | Xác thực các thuật toán khai phá đồ thị, ma trận thưa, tập phổ biến và phân cụm quy mô lớn. |

### 6.2. Benchmark so sánh 5 họ mô hình (Thời gian huấn luyện, Độ trễ suy luận, Kích thước ONNX & BR-09)

Thực nghiệm kiểm chứng toàn bộ pipeline (`ml/smartbus_ml/pipeline.py`, ngày 23/11/2026) trên **316.583 mẫu có nhãn** (231 chuyến trên các tuyến TP.HCM `01, 03, 08`; chia thời gian `purged-trip-evidence-v1`: Train `233.878` mẫu / 167 chuyến, Val `22.534` / 22 chuyến, Test `60.171` / 42 chuyến, **Purged `69.952` mẫu / 35 chuyến** băng qua ranh giới cutoff):

| Thuật toán | Họ mô hình | Mẫu Train | MAE Val (phút) | MAE Test (phút) ↓ | RMSE Test (phút) ↓ | R² Test ↑ | Thời gian Train (s) | Suy luận (ms / 1.000 mẫu) | Kích thước ONNX | ONNX Max Diff |
|---|---|---|---|---|---|---|---|---|---|---|
| **Random Forest (chính)** | Ensemble (60 cây, depth 14) | 233.878 | **1,215** | **1,184** | **1,681** | **0,9866** | 3,00 s | 0,835 ms | 14,38 MB | `1,59e-05` |
| Decision Tree Regressor | Cây đơn CART | 233.878 | 1,345 | 1,346 | 1,943 | 0,9820 | 0,61 s | 0,068 ms | 791 KB | `1,88e-06` |
| **Seasonal Median Baseline** | Chuỗi thời gian mùa vụ | 233.878 | 1,772 | 1,891 | 2,581 | 0,9683 | 0,09 s | 1,459 ms | N/A (lookup) | — |
| Linear Regression | Tuyến tính | 233.878 | 2,735 | 2,088 | 2,732 | 0,9645 | 0,02 s | 0,014 ms | 294 B | `9,54e-07` |
| SVR (RBF, benchmark cap 4.000; default config 8.000) | Kernel phi tuyến | 4.000 | 2,808 | 4,132 | 5,310 | 0,8659 | 0,29 s | 96,204 ms | 108 KB | `3,12e-04` |

**Nhận xét chính từ bảng benchmark:**
1. **Random Forest** vượt trội tất cả 4 đối thủ ở cả MAE, RMSE và R² — giảm **37,4% MAE** so với Seasonal Median Baseline (`1,891 → 1,184` phút) và giảm **12,0% MAE** so với cây đơn Decision Tree (`1,346 → 1,184` phút) nhờ giảm phương sai qua Bagging.
2. **Độ trễ suy luận & ONNX Parity:** Mọi mô hình ONNX đều khớp scikit-learn với sai lệch tối đa `≤ 3,12e-4` (vượt xa ngưỡng kiểm định `1e-2`). Random Forest suy luận **0,835 ms / 1.000 mẫu** (~0,84 µs/trạm), đáp ứng tốt SLA thời gian thực của cả Spark Streaming và Spring Boot API; ngược lại SVR chậm hơn **115×** (`96,2 ms / 1.000 mẫu`) và khó mở rộng khi dữ liệu lớn.
3. **Chất lượng khoảng bất định BR-09 (Random Forest):** Với hiệu chuẩn **Split Conformal (`conformal_q80_offset`)** dùng điểm phi phù hợp đối xứng $s_i = |y_i - \hat{\mu}_i| - \text{raw\_half}_i$ trên tập `validation`, khoảng `± N phút` đạt độ bao phủ thực tế **~80,0%** trên tập test (cải thiện đáng kể so với ngưỡng thô P10–P90 chưa hiệu chuẩn).

### 6.3. Kiểm chứng Luồng Streaming, Cảm biến & Hệ thống kiểm thử tự động

- **Hiệu chuẩn cảm biến mô phỏng theo dữ liệu thật (`bigdata/smartbus_bigdata/sensor/generator.py`):** Chạy mô phỏng 30 phút bằng quá trình AR(1) theo `sensor_profile.sample.json` đạt độ trễ trung vị **39 s** (thực tế Kaggle: **40 s**) và tỷ lệ fix đến sai thứ tự **33,0%** (thực tế Kaggle: **32,7%**), bảo đảm bài kiểm tra Spark Structured Streaming phản ánh trung thực mạng GPS TP.HCM.
- **Kiểm thử tự động toàn diện (đã xác minh ngày 23/11/2026):**

| Module | Lệnh kiểm thử | Kết quả | Phạm vi xác minh |
|---|---|---|---|
| **Big Data (`bigdata/`) & ML (`ml/`)** | `python -m pytest bigdata/tests ml/tests -q` | **80 passed, 0 failed** *(7 test cụm PySpark chạy trong Docker/CI job `temporal-split-spark`)* | Map-matching & tất cả 9 trạng thái lọc bất thường (`outside_city`, `gps_jump`, `speed_out_of_range`, `future`, `outdated`, `duplicate`, `invalid`, `off_route`, `unknown_vehicle`), Atomic Redis Lua ordering, Warehouse closing-the-loop & drift mart, Seasonal Baseline, Tuning, Purged temporal split, ONNX parity. |
| **Backend (`backend/`)** | `./mvnw -B verify` | **66 passed, 0 failed** | 5-check ONNX validator, EvaluationWorker, Admin activation & rollback, RBAC JWT, BR-01..BR-09. |
| **Frontend (`frontend/`)** | `npm run lint && npm test && npm run build` | **Passed (0 lỗi)** | UI/UX 3 vai trò, Figma tokens, Bottom Sheet mobile, relative freshness, `± N` formatting, charts. |

### 6.4. Hạn chế trung thực & Hướng phát triển

- **Hạn chế hiện tại:**
  1. Trong `docker-compose.yml`, Kafka và HDFS chạy cấu hình 1 node (single-broker / single-datanode) để tối ưu tài nguyên chạy trên laptop cá nhân; triển khai production cần replication factor ≥ 3.
  2. Bước `train` xuất gói ONNX kéo tối đa 2.000.000 dòng về driver cho scikit-learn (vì Spark MLlib chưa xuất trực tiếp ONNX chuẩn `ai.onnx.ml` với đầy đủ cây như `skl2onnx`); giải pháp bù trừ đã tích hợp sẵn so sánh **Spark MLlib Random Forest phân tán** trên toàn bộ tập train trong `data_scientist.ipynb`.
  3. Bảo đảm giao nhận với Kafka là *at-least-once* kết hợp khóa khử trùng `event_id`/`stats_id` phía consumer (thay vì transactional exactly-once toàn trình).
- **Hướng phát triển:** Bổ sung mô hình chuỗi thời gian sâu (**GRU / LSTM**) lấy cửa sổ $k$ fix GPS gần nhất từ trạng thái `applyInPandasWithState` và xuất ONNX; tự động kích hoạt quy trình tái huấn luyện (retraining trigger) khi `mart_prediction_drift` phát hiện `drift_alert = true` trong 3 ngày liên tiếp.

### 6.5. Ma trận truy vết yêu cầu (Requirement Traceability Matrix)

| Yêu cầu / Tiêu chí Rubric | Thành phần mã nguồn chính | Kiểm thử xác minh |
|---|---|---|
| **≥ 3 mô hình AI đa họ & Tuning** | `ml/smartbus_ml/train.py` (RF, DT, LR, SVR, `SeasonalMedianBaseline`, `tune_random_forest`), `bigdata/notebooks/data_scientist.ipynb` (Spark MLlib RF) | `ml/tests/test_pipeline.py` |
| **PySpark Streaming: Missing & Abnormal + DLQ** | `bigdata/smartbus_bigdata/stream/matcher.py`, `stream/job.py` (`dlq-corrupt`, `predict-eta`, `route-stats`), `stream/metrics.py` | `bigdata/tests/test_matcher.py`, `test_spark_functions.py`, `test_stream_metrics.py` |
| **Kafka ↔ Streaming & Atomic Redis Ordering** | `bigdata/docker-compose.yml` (5 topics), `stream/sinks.py` (`COMPARE_AND_SET_POSITION_LUA`), `stream/models.py` (15s hot-reload) | `bigdata/tests/test_models_and_sinks.py`, `test_sensor.py` |
| **AI ↔ Data Warehouse & Drift Loop** | `bigdata/smartbus_bigdata/batch/warehouse.py`, `batch/train.py` (content manifest), `batch/split.py` (purged temporal split) | `bigdata/tests/test_warehouse.py`, `test_temporal_split_integration.py` |
| **Admin kiểm duyệt, Versioning & UI/UX Figma** | `backend/.../model/ModelService.java`, `ModelPackageValidator.java`, `OnnxStructure.java`, `frontend/src/pages/admin/ModelsPage.tsx`, `ResultsPage.tsx` | `backend/.../ModelLifecycleApiTest.java`, `OnnxStructureTest.java`, `frontend/src/**/*.test.*` |

