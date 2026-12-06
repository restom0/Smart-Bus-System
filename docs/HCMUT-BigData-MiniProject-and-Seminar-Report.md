# BÁO CÁO TỔNG HỢP BIG DATA — SEMINAR & MINI-PROJECT
## Nền tảng Dữ liệu Luồng và Dữ liệu Lớn cho Hệ thống Xe Buýt TP.HCM

> **Trường:** Đại học Bách Khoa TP.HCM (HCMUT) — Khoa Khoa học và Kỹ thuật Máy tính
> **Học phần:** Big Data / Hệ thống Dữ liệu Lớn (HK1 2026–2027)
> **Đề tài số 4:** *Problems of Data Streaming & Big Data Platform for Transportation: Bus Systems*
> **Giảng viên hướng dẫn:** PGS.TS. Thoại Nam
> **Nhóm thực hiện:** Nhóm 7 · **Ngày hoàn thiện:** Tháng 12/2026

---

## Thông tin bàn giao & Nhóm thực hiện

| Mục | Đường dẫn / Thông tin | Trạng thái |
|---|---|---|
| **Link 1 — Shared Drive (Dataset, Code, Manuals, Models)** | `[https://drive.google.com/drive/folders/YOUR_FOLDER_ID]` | `[ ] Kiểm tra quyền Anyone with the link (ẩn danh)` |
| **Link 2 — YouTube Demo Video (10 phút)** | `[https://youtu.be/YOUR_VIDEO_ID]` | `[ ] Kiểm tra Public / Unlisted khi chưa đăng nhập` |
| **Figma UI Kit (Tham chiếu UI/UX)** | [Smart Bus App UI Kit](https://www.figma.com/design/gKZOPaMDezkY9mH8DcHNSg/Smart-Bus-App-UI-Kit) | 76 màn hình × Desktop (1440) · Tablet (768) · Mobile (375) |
| **Mã nguồn & Tài liệu tái lập** | Repository `Smart-Bus-System` ([README.md](../README.md), [bigdata/README.md](../bigdata/README.md), [REPRODUCTION-MANUAL.md](REPRODUCTION-MANUAL.md)) | Đã kiểm thử tự động toàn bộ 4 module |

| STT | Họ và tên | MSSV | Vai trò & Phần phụ trách | Email | Zalo |
|---|---|---|---|---|---|
| 1 | Thái Ngọc Rạng | `2570785` | Kiến trúc Big Data (Kafka, PySpark Batch & Structured Streaming, HDFS Lakehouse/Warehouse, MapReduce & Sketches), Backend/Frontend, Pipeline ML/ONNX | `[rang.thai@hcmut.edu.vn]` | `[09xx xxx xxx]` |
| 2 | Nguyễn Minh Điềm | `[Điền MSSV]` | Phân tích nghiệp vụ & Use Cases, Thiết kế UI/UX Figma, Đánh giá thực nghiệm, Báo cáo & Video Demo | `[diem.nguyen@hcmut.edu.vn]` | `[09xx xxx xxx]` |

---

## Tóm tắt điều hành (Executive Summary)

Báo cáo này kết hợp hai phần bắt buộc của học phần Big Data: **(Phần I — Seminar)** hệ thống hóa **10 bài toán cốt lõi** mà dữ liệu luồng GPS giao thông công cộng đặt ra cho nền tảng dữ liệu lớn cùng phân tích điều kiện chọn hướng giải quyết; và **(Phần II — Mini-Project)** trình bày thiết kế, cài đặt đầy đủ và **số đo thực nghiệm trên dữ liệu GPS thật TP.HCM** (*HCMC Bus GPS Dataset*, HPC Lab — HCMUT: **34,85 GB**, **517 file JSON**, **103.022.631 bản tin**, 53 ngày từ 20/03 đến 11/05/2025).

Dữ liệu thực tế phá vỡ hoàn toàn giả định "luồng sạch": **32,98%** bản tin của cùng một xe đến sau một bản tin mới hơn của chính xe đó; độ trễ đến trung vị **40 giây**, phân vị p99 **187 giây**, tối đa **12,4 giờ**; ngày 22/03/2025 có **822.147 bản sao (28,8%)** do bão gửi lại lúc 09:05–09:16 (`sub_raw_94..98`); **53,24%** bản tin khuyết hoặc bằng `0` ở trường `speed` (Protobuf-JSON).

**Các kết quả đo đạc nổi bật trên dữ liệu thật (22/03/2025 — 16 file, 2.855.614 bản tin, 461 xe):**
- **Tích hợp mạng tuyến MCPT (`buyttphcm.com.vn`):** Tăng **+18,4%** số fix khớp lộ trình (`906.436 → 1.073.659`) và **+49,1%** số chuyến (`4.314 → 6.431`) so với seed tuyến cũ (vốn thiếu hình học 10/31 tuyến).
- **Lưu trữ Parquet Snappy vs JSON:** Dung lượng một ngày giảm **28,4×** (`926,8 MB → 32,6 MB`), tốc độ đọc 3 cột nhanh hơn **62×** (`6,87s → 0,11s`).
- **MapReduce Combiner & Bẫy trung bình:** Combiner giảm dữ liệu shuffle từ **45,69 MB xuống 1,21 KB** (giảm 99,997%); dùng trung bình làm combiner gây sai số tối đa **7,059 km/h** (tuyến `112`, giờ 20), trong khi cặp `(tổng, số đếm)` khớp chính xác tuyệt đối.
- **Watermark 3 phút (cửa sổ tumbling 5 phút):** Giữ trọn **80,6%** cửa sổ hoàn chỉnh, tỷ lệ fix thiếu trung bình chỉ **1,03%**, sai số tốc độ trung bình **0,016 km/h**, trạng thái khử trùng chỉ **2.843 khóa** (so với 29.595 khóa ở watermark 30 phút).
- **Thuật toán luồng (Sketches):** HyperLogLog (`p=14`, **16 KB**) ước lượng số fix duy nhất với sai số chuẩn **0,50%**; Bloom Filter (`2,44 MB`, 7 hàm băm) bắt **100%** bản sao với tỷ lệ dương tính giả **1,002%** (lý thuyết 0,996%); Count-Min Sketch (`108,8 KB`, $\varepsilon=0,001$) trùng **10/10** ô dừng xe nhiều nhất — thay thế tập chính xác tốn tối thiểu **67,1 MB**.
- **Hiệu chuẩn bộ mô phỏng GPS AR(1):** Tái tạo sát thực tế với tỷ lệ đến sai thứ tự **33,71%** (thật: **32,98%**) và độ trễ trung vị **41 s** (thật: **40 s**).
- **Dự đoán ETA đa mô hình (1.176.059 mẫu, 5.115 chuyến):** Random Forest đạt **MAE Test = 5,42 phút** (giảm **25,3%** so với Speed Baseline `7,26` phút và **28,5%** so với Linear Regression `7,59` phút); với trạm trong 10 phút tới, sai số chỉ **~2,4 phút**.
- **Câu hỏi nghiên cứu (Diễu hành 30/04):** Ngày 29/04/2025 (chuẩn bị diễu hành), thời gian chạy cao điểm chiều dài hơn **+20,2%** so với thứ Ba ngày thường 15/04/2025.

---

# PHẦN I — SEMINAR: 10 BÀI TOÁN DỮ LIỆU LUỒNG & NỀN TẢNG BIG DATA CHO XE BUÝT

## 1. Bối cảnh và Sáu tầng kiến trúc hệ xử lý luồng

Mỗi xe buýt TP.HCM phát một bản tin GPS (`MsgType_BusWayPoint`) khoảng 10 giây/lần về trung tâm quản lý giao thông công cộng (MCPT). Cùng một luồng bản tin phải phục vụ đồng thời **4 bài toán có SLA độ trễ hoàn toàn khác nhau**:
1. **Vị trí xe trực tiếp trên bản đồ:** độ trễ vài giây.
2. **Dự đoán thời gian xe đến trạm (ETA):** độ trễ dưới 1 phút, cập nhật liên tục, loại bỏ dự đoán khi dữ liệu cũ quá 120 giây.
3. **Thống kê vận hành theo tuyến & khung giờ:** chấp nhận trễ 3–5 phút để gom đủ bản tin đến muộn.
4. **Phân tích lịch sử & huấn luyện AI:** chạy theo lô (batch) trên hàng chục GB dữ liệu nhiều tuần/tháng.

Áp dụng mô hình **6 tầng hệ thống xử lý luồng** (bài giảng *Data Streaming*) kết hợp tầng lưu trữ dài hạn:

| Tầng | Vai trò trong hệ thống xe buýt | Công nghệ triển khai |
|---|---|---|
| 1. Thu thập (Ingestion) | Thiết bị GPS trên xe / bộ phát lại & mô phỏng | `sensor/producer.py` (AR(1) delay & replay) |
| 2. Hàng đợi thông điệp (Broker) | Đệm luồng, phân vùng theo xe, cho phép nhiều consumer & phát lại | Apache Kafka (5 topics, key = `vehicle`) |
| 3. Phân tích luồng (Stream Processing) | Khớp lộ trình có trạng thái, tính ETA ONNX, thống kê cửa sổ 5 phút | PySpark Structured Streaming |
| 4. Kho trong bộ nhớ (In-Memory Store) | Giữ vị trí mới nhất của từng xe với cập nhật đơn điệu | Redis + Atomic Lua CAS Script |
| 5. Truy cập dữ liệu (Serving API) | API công khai, xác thực JWT, kiểm duyệt & kích hoạt mô hình | Spring Boot 4 (Java 25) + PostgreSQL + ONNX Runtime |
| 6. Ứng dụng (Presentation) | Giao diện đa vai trò Bus User, Admin, Data Scientist | React 19 + TypeScript + Leaflet (Figma UI Kit) |
| 7. Lưu trữ dài hạn (Lakehouse / Warehouse) | Lưu bản tin gốc, dữ liệu sạch, bảng đặc trưng, marts & kiểm định drift | HDFS Medallion (`bronze/silver/gold/warehouse`) + Spark SQL |

**Lựa chọn Lambda / Lakehouse thay vì Kappa thuần:** Nhánh luồng (Speed Layer) trả lời nhanh trong vài giây với dữ liệu gần đúng (chấp nhận watermark 3 phút); nhánh lô (Batch Layer) xử lý lại toàn bộ 34,85 GB với đầy đủ thứ tự thời gian để cắt chuyến, gán nhãn và huấn luyện mô hình AI không rò rỉ dữ liệu.

## 2. Hệ thống hóa 10 bài toán lớn và Ma trận quyết định kỹ thuật

| # | Bài toán Big Data / Streaming | Bằng chứng trên dữ liệu thật HCMC | Các hướng giải quyết | Hướng chọn & Điều kiện áp dụng |
|---|---|---|---|---|
| **1** | **Khối lượng (Volume) vượt quá 1 máy** | 34,85 GB, 517 file JSON, 103M bản tin; đọc tuần tự mất ~16,5 phút chỉ để đếm. | Một máy; RDBMS; HDFS+MapReduce; HDFS+Spark | **HDFS Parquet (phân vùng theo `date`) + Spark:** Parquet nhỏ hơn JSON **28,4×**, đọc 3 cột nhanh **62×**; tránh shuffle thừa bằng phân vùng theo `(vehicle, date)`. |
| **2** | **Chất lượng dữ liệu (Veracity)** | 28,8% bản sao ngày 22/03; 7.220 fix ngoài TP.HCM (vĩ độ tới 22,59°); 184 hướng = 360°; 53,2% thiếu `speed`. | Bỏ qua lỗi; lọc cục bộ; chuẩn hóa 2 nhánh + DLQ | **9 quy tắc lọc đồng bộ Batch & Streaming + Dead-Letter Queue (`bus.gps.dlq`):** Không làm rơi dữ liệu im lặng; suy luận `speed` từ 2 fix liên tiếp khi thiếu. |
| **3** | **Tích hợp đa nguồn (Variety)** | Seed tuyến cũ thiếu hình học 10/31 tuyến (mất 248.723 fix); 258/967 xe chạy từ 2–8 tuyến. | Giữ seed cũ; gắn cứng 1 xe–1 tuyến; crawl MCPT + phân giải động | **Crawl API `buyttphcm.com.vn` (181/195 tuyến) + chọn tuyến theo điểm gần nhất:** Tăng **+18,4%** fix khớp và **+49,1%** số chuyến. |
| **4** | **Phép gộp phân tán & Bẫy trung bình** | Dùng `mean` làm combiner sai tới **7,059 km/h** khi các split có số lượng bản ghi lệch nhau. | Không dùng combiner; combiner trung bình (sai); combiner `(sum, count)` | **Combiner đại số `(sum, count)`:** Giảm shuffle từ **45,69 MB → 1,21 KB**, giữ kết quả chính xác 100%. |
| **5** | **Độ trễ & Thứ tự đến (Out-of-Order)** | **32,98%** fix đến sau fix mới hơn; độ trễ p50 = 40 s, p99 = 187 s, max = 12,4 giờ. | Processing time; Event time không watermark; Event time + Watermark | **Event time + Watermark 3 phút + Redis Lua CAS:** Không kéo lùi vị trí xe khi fix cũ đến muộn; cân bằng hoàn hảo giữa độ đầy đủ (80,6% cửa sổ trọn vẹn, sai số 0,016 km/h) và bộ nhớ state (2.843 khóa). |
| **6** | **Bão gửi lại (Burst / Duplicate Storm)** | `sub_raw_94..98`: >143.000 bản tin/file, 94–99,9% là bản sao trong vài chục giây; đỉnh 249,8 msg/s. | Đọc không giới hạn; `maxOffsetsPerTrigger` + khử trùng | **`maxOffsetsPerTrigger = 50.000` + `dropDuplicatesWithinWatermark(["vehicle", "ts"])`:** Ngăn OOM executor và chống nhiễu thống kê. |
| **7** | **Giới hạn bộ nhớ trên luồng (Sketches)** | Tập chính xác giữ 2,03 triệu khóa `(vehicle, ts)` tốn ≥ **67,1 MB** RAM mỗi ngày. | HashSet chính xác; Bloom / HLL / Count-Min / Reservoir | **Sketches khi chấp nhận sai số có cận trên:** HLL 16 KB (sai 0,5%), Bloom 2,44 MB (FPR 1,002%), Count-Min 108,8 KB (10/10 top-10 ô kẹt xe). |
| **8** | **Khớp lộ trình có trạng thái (Stateful Stream)** | Cần biết chiều đi (`0/1`), trạm vừa qua và vận tốc suy luận từ fix trước của cùng xe. | Stateless mỗi fix; `applyInPandasWithState` theo key `vehicle` | **Partition Kafka theo `vehicle` + `applyInPandasWithState` (timeout 30 phút):** Tối đa hóa cục bộ dữ liệu và tự giải phóng state khi xe tắt máy. |
| **9** | **AI trên luồng & Quản trị mô hình** | Cần dự đoán ETA dưới 1 phút, không rò rỉ dữ liệu train/test, đổi mô hình không downtime. | Train lại trên luồng; phục vụ ONNX tách biệt + kiểm duyệt Admin | **Huấn luyện offline (Purged Temporal Split) → ONNX opset 17 → Admin duyệt → Hot-reload 15s:** Suy luận 0,835 ms/1.000 mẫu; cập nhật đồng bộ cả Web API lẫn Spark Streaming. |
| **10** | **Trôi mô hình & Khép vòng Data Warehouse** | Giao thông thay đổi theo lễ/diễu hành (+20,2% thời gian chạy ngày 29/04) làm suy giảm mô hình. | Đánh giá 1 lần lúc triển khai; đối chiếu dự đoán vs thực tế hậu nghiệm | **`gold/prediction_quality` + `mart_prediction_drift`:** Tự động đối chiếu `stream/predictions` với giờ đến thực tế và bật `drift_alert` khi MAE vượt `1,25×` baseline. |

---

# PHẦN II — MINI-PROJECT: KIẾN TRÚC, CÀI ĐẶT VÀ THỰC NGHIỆM HỆ THỐNG

## 3. Thiết kế Kiến trúc Tổng thể (Whole Big Data Architecture)

Hệ thống được triển khai thành 4 khối liên kết chặt chẽ (xem chi tiết tại [docs/architecture.md](architecture.md)):

```mermaid
flowchart LR
    user(["👤 Bus User"])
    admin(["🛠️ Admin"])
    ds(["🔬 Data Scientist"])

    subgraph speed["Speed Layer — Kafka ↔ PySpark Structured Streaming"]
        sensor["GPS Sensor Simulator / Replay<br/>(AR(1) delay, out-of-order, resend)"]
        kafka_in[["Kafka: bus.gps.raw (6p, key=vehicle)"]]
        spark_st["PySpark Structured Streaming<br/>1) archive-gps  2) dlq-corrupt<br/>3) predict-eta  4) route-stats"]
        kafka_out[["Kafka: bus.gps.matched · bus.eta.predictions<br/>bus.route.stats · bus.gps.dlq"]]
        sensor --> kafka_in --> spark_st --> kafka_out
    end

    subgraph warehouse["Batch & Data Warehouse Layer — HDFS Medallion Lakehouse"]
        kaggle["Kaggle HCMC Bus GPS<br/>517 JSON · 34.85 GB · 103M msg"]
        bronze[("HDFS Bronze<br/>bronze/gps · stream/gps · stream/dlq")]
        silver[("HDFS Silver<br/>silver/gps (9 cleaning rules)")]
        gold[("HDFS Gold / Data Warehouse<br/>gold/trips · gold/samples · gold/splits<br/>gold/prediction_quality<br/>gold/warehouse/mart_*")]
        spark_b["PySpark Batch & Warehouse<br/>ingest → clean → trips → samples<br/>→ profile → train → warehouse"]
        jupyter["JupyterLab + Spark SQL<br/>+ Spark MLlib Distributed RF"]
        kaggle --> spark_b
        spark_b <--> bronze
        spark_b <--> silver
        spark_b <--> gold
        gold --> jupyter
    end

    subgraph gov["Governance, Serving & UI/UX Layer"]
        web["React 19 + TypeScript + Leaflet<br/>Desktop 1440 · Tablet 768 · Mobile 375"]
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

    spark_st -- "Atomic Lua CAS (monotonic observedAt)" --> redis
    spark_st -- "Parquet (date, batch_id)" --> bronze
    spark_st -- "stream/predictions" --> gold
    pg -. "Poll active model (15s)" .-> spark_st
    spark_b -- "packages/*.zip + test-*.csv" --> ds
    ds --> jupyter
```

### 3.1. Thiết kế Kafka ↔ PySpark Structured Streaming (`bigdata/smartbus_bigdata/stream/`)

#### 5 Kafka Topics (`schema_version = "1.0"`)
| Topic | Partitions | Partition Key | Producer | Consumer | Retention | Vai trò |
|---|---:|---|---|---|---|---|
| `bus.gps.raw` | 6 | `vehicle` | `sensor/producer.py` | `archive-gps`, `dlq-corrupt`, `predict-eta` | 24h | Dữ liệu thô UFMS JSON; giữ cùng xe vào 1 partition |
| `bus.gps.matched` | 6 | `vehicle` | `predict-eta` | `route-stats`, Monitoring | 24h | Fix sau map-matching kèm `status`, `skew_s`, `event_id` |
| `bus.eta.predictions` | 6 | `vehicle` | `predict-eta` | Downstream consumers / Analytics | 24h | Dự đoán ETA cho ≤ 30 trạm phía trước kèm `model_code` |
| `bus.route.stats` | 3 | `route_id:direction` | `route-stats` | Operator / Monitoring | 24h | Thống kê cửa sổ tumbling 5 phút (`buses`, `speed_avg_kmh`, `slow_share`) |
| `bus.gps.dlq` | 3 | `raw_key` | `dlq-corrupt` | Audit / Alerting | 24h | Dead-Letter Queue chứa JSON hỏng / thiếu khóa bắt buộc |

#### 4 Truy vấn Structured Streaming & Đảm bảo giao nhận
1. **`archive-gps`** (Trigger `1 min`): Lưu fix hợp lệ vào HDFS `stream/gps` theo `(date, batch_id)` ở chế độ `partitionOverwriteMode=dynamic` (idempotent / exactly-once với HDFS).
2. **`dlq-corrupt`** (Trigger `5 s`): Định tuyến bản tin lỗi sang `bus.gps.dlq`, HDFS `stream/dlq`, và `out/metrics/dlq-corrupt.jsonl`.
3. **`predict-eta`** (Trigger `5 s`, `maxOffsetsPerTrigger = 50.000`): Chạy `applyInPandasWithState` (timeout 30 phút), ghi Redis bằng **Atomic Lua Script** (`COMPARE_AND_SET_POSITION_LUA` trong `sinks.py`) kiểm tra `current_observedAt <= new_observedAt`, tải lại mô hình ONNX đang kích hoạt từ PostgreSQL mỗi `15 s` (`stream/models.py`), suy luận song song `mapInPandas` và ghi `bus.eta.predictions` + `stream/predictions`.
4. **`route-stats`** (Trigger `5 s`, `outputMode = append`): Lọc bỏ `future`, đặt `watermark = 3 minutes`, `dropDuplicatesWithinWatermark(["vehicle", "ts"])`, gom cửa sổ tumbling `5 minutes`.

- **Lý do kiến trúc Serving hai kênh:** Web API đọc vị trí mới nhất từ Redis và suy luận ONNX theo yêu cầu để đếm ngược tức thời từng giây (BR-03) và ngắt `STALE_POSITION` chính xác tại 120 s (BR-04); song song đó `bus.eta.predictions` và `stream/predictions` phục vụ phân tích hậu nghiệm trong Data Warehouse.

### 3.2. Thiết kế AI ↔ Data Warehouse (`bigdata/smartbus_bigdata/batch/warehouse.py`)

| Tầng Lakehouse | Đường dẫn HDFS (`/smartbus/...`) | Phân vùng | Vai trò |
|---|---|---|---|
| **Bronze** | `bronze/gps`, `stream/gps`, `stream/dlq` | `date` | Dữ liệu thô bất biến từ Kaggle & Kafka |
| **Silver** | `silver/gps` | `date` | Dữ liệu sạch sau 9 quy tắc lọc & khử trùng `min_by` |
| **Gold (Training Store)** | `gold/trips`, `gold/samples`, `gold/splits` | `date` | Tập huấn luyện có nhãn `minutes_to_arrival` & `label_available_at`, chia thời gian có purge |
| **Gold (Feedback Loop)** | `gold/prediction_quality` | `date` | Đối chiếu `stream/predictions` với thời điểm đến thực tế (`abs_error_min`, `sq_error`, `within_tolerance`) |
| **Gold (Data Marts)** | `gold/warehouse/mart_prediction_drift`, `mart_route_hourly` | — | Giám sát model drift (`drift_alert` khi MAE > `1,25×` baseline) & ùn tắc theo tuyến × giờ |

### 3.3. Admin kiểm duyệt mô hình, Versioning & UI/UX Figma
- **Cổng kiểm duyệt (Verification Gate):** `UPLOADED → VALIDATED (5 checks + OnnxStructure) → EVALUATED (auto-eval, 0 trùng trip_id, theo dõi tiến độ processed/total) → ACTIVE`.
- **Chính sách kích hoạt cấu hình được (`APP_ALLOW_NON_RF_ACTIVATION`):** Mặc định `false` (chỉ kích hoạt Random Forest cho môn Smart System); đặt `true` cho phép Admin chọn kích hoạt bất kỳ mô hình đã đánh giá nào trên UI `/admin/models` (môn Big Data).
- **UI/UX hoàn chỉnh theo Figma:** Đầy đủ 3 vai trò (Bus User không đăng nhập, Admin 5 mục sidebar gồm **Kết quả đánh giá** & **Phiên bản mô hình**, Data Scientist); hỗ trợ so sánh 2 phiên bản cạnh nhau, lý do kích hoạt/rollback, biểu đồ MAE tổng & phân rã theo khung giờ/tuyến/tầm dự đoán, Mobile Bottom Sheet kéo thả, phân cụm trạm trên bản đồ, và định vị "Vị trí của tôi".

---

## 4. Xử lý Dữ liệu thiếu & Bất thường (Đồng bộ Batch & Streaming)

Bảng số liệu đo trực tiếp trên **16 file ngày 22/03/2025** (`pipeline_2025-03-22.json`, `quality_2025-03-22.json` — **2.855.614 bản tin gốc**, 461 xe):

| Nhóm | Quy tắc phát hiện | Xử lý Batch (`clean.py`) | Xử lý Streaming (`matcher.py` / `job.py`) | Số đo thực tế 22/03/2025 |
|---|---|---|---|---:|
| **Missing / Corrupt** | JSON hỏng / thiếu `vehicle` hoặc `ts` | `PERMISSIVE`, loại `missing_time_or_position` | Route sang DLQ (`bus.gps.dlq` + `stream/dlq`) | `0` |
| **Missing** | Thiếu hoặc `speed = 0` (Protobuf-JSON) | Giữ fix, suy luận tốc độ khi tạo đặc trưng | Suy luận `derived_speed` từ 2 fix liên tiếp, kẹp `[0, 120]` km/h | `53,24%` bản tin |
| **Abnormal (Heading)** | `heading = 360` hoặc thiếu | `pmod(heading, 360)` | `heading % 360.0` (hoặc `NaN`) | `184` fix `= 360` |
| **Abnormal (Dup)** | Trùng `(vehicle, ts)` cùng payload | Khử trùng tất định bằng `min_by` | Gán `duplicate`, giữ nguyên state xe | `822.147` bản sao (`28,8%`) |
| **Abnormal (Conflict)** | Trùng `(vehicle, ts)` khác tọa độ/tốc độ | Chọn bản nhỏ nhất theo thứ tự từ điển | Bản đến sau gán `duplicate` | `2` bản mâu thuẫn |
| **Abnormal (Geo)** | Ngoài khung TP.HCM `[10.3, 106.3, 11.2, 107.1]` | Loại `outside_city` | Gán `outside_city`, giữ nguyên state | `7.220` fix (lat tới `22,59°`) |
| **Abnormal (Order)** | Fix đến sau fix mới hơn của chính xe đó | Sắp xếp lại theo `(vehicle, date, ts)` | Gán `outdated`, không kéo lùi vị trí xe | `32,98%` tổng fix |
| **Abnormal (Jump)** | Bước nhảy GPS `> 150 km/h` | Loại điểm gai 2 phía (`gps_jump`) | Gán `gps_jump`, không ghi đè state | `0` gai 2 phía |
| **Off-Route / Short Trip** | Lệch polyline `> 150 m` hoặc chuyến `< 8` điểm | Loại `off_route` / `short_trip` | Gán `off_route` / `unknown_vehicle` | MCPT: `900.338` lệch + `52.248` ngắn → còn **1.073.659 fix, 6.431 chuyến** |

---

## 5. Kết quả Thực nghiệm Toàn diện (Measured Results)

### 5.1. So sánh Định dạng Lưu trữ & Tích hợp Mạng tuyến (22/03/2025)

| Định dạng (22/03/2025) | Dung lượng | Thời gian đọc toàn bộ | Thời gian đọc 3 cột | Tỷ lệ nén vs JSON |
|---|---:|---:|---:|---:|
| JSON Array gốc (16 file) | `926,8 MB` | `6,87 s` | `6,87 s` | `1,0×` |
| JSON Lines (`.jsonl`) | `602,2 MB` | `8,62 s` | `8,62 s` | `1,5×` |
| **Parquet (Snappy)** | **`32,6 MB`** | **`0,65 s`** | **`0,11 s`** | **`28,4×`** |

| Nguồn mạng tuyến | Số tuyến seed | Thiếu hình học (`route_without_geometry`) | Fix khớp lộ trình | Số chuyến | Số mẫu có nhãn |
|---|---:|---:|---:|---:|---:|
| Seed cũ (`legacy`) | 148 | `248.723` | `906.436` | `4.314` | `1.035.185` |
| **MCPT (`buyttphcm.com.vn`)** | **195** | **`0`** | **`1.073.659` (+18,4%)** | **`6.431` (+49,1%)** | **`1.176.059` (+13,6%)** |

### 5.2. Thực nghiệm MapReduce: Combiner & Bẫy Trung bình (`mapreduce_2025-03-22.json`)

| Bài toán MapReduce (16 splits, 4 reducers) | Map Output | Shuffle (Không Combiner) | Shuffle (Có Combiner) | Mức giảm Shuffle | Sai số tối đa |
|---|---:|---:|---:|---:|---:|
| Đếm fix theo giờ (`fixes_per_hour`) | `2.855.614` dòng (`45,69 MB`) | `45,69 MB` (skew `1,81`) | **`1,21 KB`** (62 dòng, skew `1,48`) | **-99,997%** | `0` |
| Tốc độ TB theo tuyến × giờ (đúng: `sum, count`) | `759.657` dòng (`9,89 MB`) | `9,89 MB` (skew `1,39`) | **`8,53 KB`** (476 dòng, skew `1,03`) | **-99,91%** | **`0,000 km/h`** |
| Tốc độ TB dùng `mean` làm combiner (sai) | `759.657` dòng | `8,37 MB` | `11,25 KB` | -99,87% | **`7,059 km/h`** (tuyến `112\|20`) |

### 5.3. Thực nghiệm Watermark trên Luồng GPS Thật (`watermark_2025-03-22.json`)

| Watermark (giây) | Fix chấp nhận | Tỷ lệ đến muộn bị loại | Cửa sổ 5 phút đầy đủ | Fix thiếu TB/cửa sổ | Sai số tốc độ TB (km/h) | Độ trễ p95 (s) | Số khóa khử trùng tối đa |
|---:|---:|---:|---:|---:|---:|---:|---:|
| `0 s` | 122.515 | 92,45% | 0,33% | 87,60% | 4,088 | 8 s | 21 |
| `60 s` | 847.288 | 28,01% | 7,54% | 29,64% | 0,659 | 69 s | 911 |
| `120 s` | 1.113.201 | 10,94% | 43,15% | 5,11% | 0,109 | 132 s | 1.883 |
| **`180 s` (Chọn)** | **1.146.706** | **7,82%** | **80,60%** | **1,03%** | **0,016** | **191 s** | **2.843** |
| `300 s` | 1.151.872 | 5,42% | 92,34% | 0,41% | 0,004 | 308 s | 4.838 |
| `1.800 s` | 1.155.796 | 0,47% | 94,79% | 0,25% | 0,001 | 1.808 s | 29.595 |

### 5.4. Thực nghiệm Thuật toán Luồng (Sketches — `sketches_2025-03-22.json`)

| Bài toán | Cấu trúc chính xác | Sketch triển khai | Bộ nhớ Sketch | Kết quả đo thực tế |
|---|---|---|---:|---|
| Đếm số fix duy nhất (`2.033.465`) | HashSet (`67,1 MB`) | **HyperLogLog (`p=14`)** | **16 KB** | Sai số chuẩn **0,50%**, sai số tối đa 1,03% (5 lần chạy) |
| Lọc bản sao (`822.149` bản sao) | HashSet (`67,1 MB`) | **Bloom Filter (`target=1%`, 7 hash)** | **2,44 MB** | Bắt **100%** bản sao; FPR đo **1,002%** (lý thuyết 0,996%) |
| Lọc bản sao cửa sổ trượt | HashSet | **Rotating Bloom 5 phút** | **550 KB** | Bắt **99,98%** (`821.999 / 822.149`) bản sao |
| Top-10 ô dừng xe nhiều nhất (`2.417` ô) | Bảng băm đếm | **Count-Min Sketch ($\varepsilon=0,001, d=5$)** | **108,8 KB** | Trùng **10/10** top-10, không bao giờ đếm thiếu, vượt đếm TB `0,87` |
| Lấy mẫu phân phối tốc độ (`1.335.402` fix) | Toàn bộ mảng | **Reservoir Sampling ($k=1.000$)** | **~8 KB** | Phân vị `[6, 20, 37]` km/h vs thật `[6, 19, 35]`; KS = `0,0254` |

### 5.5. Đánh giá Đa mô hình AI trên Dữ liệu GPS Thật (`eta_2025-03-22.json`)

Tập dữ liệu ngày 22/03/2025 (mạng tuyến MCPT): **1.176.059 mẫu có nhãn** từ **5.115 chuyến** (Train: `869.499` mẫu / 3.580 chuyến · Validation: `192.945` / 767 chuyến · Test: `113.615` / 768 chuyến — chia theo chuyến, không rò rỉ):

| Mô hình AI / Baseline | MAE Val (phút) | RMSE Val | R² Val | **MAE Test (phút) ↓** | **RMSE Test ↓** | **R² Test ↑** | So với Speed Baseline |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Random Forest Regression (Chính)** | **3,090** | **6,627** | **0,589** | **5,423** | **13,840** | **0,260** | **-25,3% MAE** |
| Decision Tree Regressor | 3,310 | 6,917 | 0,552 | 5,821 | 14,291 | 0,211 | -19,8% MAE |
| SVR (RBF + StandardScaler) | 3,497 | 6,898 | 0,555 | 6,970 | 14,281 | 0,212 | -4,0% MAE |
| Speed Baseline (`distance / speed`) | — | — | — | 7,257 | 15,103 | 0,119 | 0,0% (đường cơ sở) |
| Linear Regression | 5,156 | 8,184 | 0,373 | 7,588 | 15,276 | 0,098 | +4,6% MAE |

*Phân rã MAE Test của Random Forest theo chân trời dự đoán:* **0–5 phút** (`30.662` mẫu): **2,373 phút** · **5–10 phút** (`23.848`): **2,433 phút** · **10–20 phút** (`35.757`): **3,493 phút** · **20–40 phút** (`19.172`): **8,081 phút** · **40–180 phút** (`4.176`): **49,231 phút**.

*Benchmark bổ sung (đo tốc độ ONNX, Seasonal Baseline & BR-09 trên tập kiểm chứng có kiểm soát 316.583 mẫu, 60.171 test):* Random Forest suy luận **0,835 ms / 1.000 mẫu** (ONNX max diff `1,59e-5`, nhanh hơn SVR **115×**), vượt trội Seasonal Median Baseline **-37,4% MAE**, khoảng `± N` (BR-09) có độ rộng trung bình **1,16 phút** với độ phủ **61,9%**. Đồng thời, notebook `bigdata/notebooks/data_scientist.ipynb` cung cấp huấn luyện phân tán **Spark MLlib RandomForestRegressor** trên toàn bộ bảng `gold/samples`.

### 5.6. Kết quả Kiểm thử Tự động Toàn hệ thống (Cập nhật 27/11/2026)

| Module | Lệnh kiểm thử | Kết quả |
|---|---|---|
| **Big Data (`bigdata/`)** | `python -m pytest -q` | **44 passed**, 7 skipped *(7 test Spark integration chạy trong CI `temporal-split-spark`)* |
| **ML Pipeline (`ml/`)** | `python -m pytest -q` | **40 passed, 0 failed** |
| **Frontend (`frontend/`)** | `tsc --noEmit && npm run lint && vitest run` | **0 lỗi TS, 0 lỗi ESLint, 32/32 tests passed (7 files)** |
| **Backend (`backend/`)** | `./mvnw -B verify` *(JDK 25 + Embedded PostgreSQL)* | **66 tests passed** *(ghi nhận trong `review-evidence-20261027-060443`; cần chạy lại sau V5 migration trên máy có JDK 25)* |

---

## 6. Hạn chế trung thực & Hướng phát triển

1. **Hạ tầng cụm Docker:** `docker-compose.yml` cấu hình Kafka và HDFS 1 node (single-broker / single-datanode) phù hợp laptop; môi trường production cần replication factor ≥ 3 và thực nghiệm scale 1 vs 2 Spark workers trên toàn bộ 34,85 GB.
2. **Huấn luyện ONNX trên driver:** `batch/train.py` kéo tối đa 2 triệu mẫu về driver cho `skl2onnx` (đã đối chiếu với Spark MLlib phân tán trong `data_scientist.ipynb`).
3. **Hướng phát triển:** Bổ sung mô hình chuỗi thời gian sâu (**GRU / LSTM**) đọc cửa sổ $k$ fix GPS gần nhất từ state `applyInPandasWithState`; tự động kích hoạt tái huấn luyện khi `mart_prediction_drift` báo `drift_alert = true` 3 ngày liên tiếp.
