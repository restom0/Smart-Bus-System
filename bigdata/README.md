# Big data: Kafka, Spark, HDFS

Bộ HCMC BUS GPS DATASET (517 file JSON, 34,9 GB, 20/03 → 11/05/2025) quá lớn cho pipeline pandas trong `ml/`. Thư mục này chuyển dự án sang hai luồng:

- **Streaming (speed layer):** cảm biến GPS mô phỏng → Kafka `bus.gps.raw` → Spark Structured Streaming khớp lộ trình từng xe, dự đoán số phút tới mọi trạm phía trước và thống kê từng tuyến theo cửa sổ thời gian sự kiện → Redis (web app đọc), Kafka, HDFS.
- **Batch (data lake cho Data Scientist):** file Kaggle → HDFS bronze/silver/gold (Parquet) bằng Spark → bảng huấn luyện → gói mô hình ONNX cho web app, profile cho cảm biến mô phỏng, notebook JupyterLab.

Sơ đồ kiến trúc: [docs/architecture.md](../docs/architecture.md).

| Đường dẫn | Nội dung |
|---|---|
| `smartbus_bigdata/sensor/` | `generator.py` xe mô phỏng theo profile đo từ dữ liệu (cả độ trễ đến và bản tin gửi lại), `replay.py` phát lại bản tin thật theo thứ tự đến, `producer.py` gửi Kafka, `profile.py` đo profile |
| `smartbus_bigdata/stream/` | `job.py` ba truy vấn Spark Streaming, `matcher.py` khớp lộ trình (bản Python của `MapMatcher` + `PositionIngestService`), `predict.py` đặc trưng + ONNX (bản Python của `ArrivalPredictionService`), `models.py` mô hình đang kích hoạt, `sinks.py` khóa Redis của backend |
| `smartbus_bigdata/batch/` | `ingest`, `clean`, `trips`, `samples`, `profile`, `train`: các bước Spark batch |
| `smartbus_bigdata/local.py` | Các bước trên chạy trong một tiến trình, không cần Kafka/Spark (demo, kiểm thử) |
| `notebooks/data_scientist.ipynb` | Khám phá data lake, chất lượng dữ liệu, huấn luyện thử, Random Forest Spark MLlib |
| `docker-compose.yml` | HDFS, Kafka, Spark, JupyterLab, sensor, job streaming (profile `bigdata`, được `../docker-compose.yml` include) |
| `Dockerfile` | Một image cho mọi container Spark: Python 3.12, Java 17, PySpark 4.0.1, Kafka connector |
| `config.yaml` | Cấu hình; biến môi trường trong `smartbus_bigdata/config.py` (`ENV`) ghi đè khi chạy container |
| `sensor_profile.sample.json` | Profile đo trên ngày 22/03/2025 (15 file), dùng tới khi bước `profile` tạo `out/sensor_profile.json` |
| `../tools/seed/crawl_mcpt.py`, `mcpt_seed.py` | Crawl tuyến, trạm, lộ trình, giờ chạy từ buyttphcm.com.vn và chuyển sang định dạng seed |

Logic khớp lộ trình, làm sạch, gán nhãn, đặc trưng và xuất gói mô hình dùng chung code `smartbus_ml` với pipeline cục bộ; Spark chạy các hàm đó song song theo từng (xe, ngày) bằng `applyInPandas`. Backend và frontend không đổi.

## Dữ liệu Kaggle

Mỗi file là một mảng JSON các message `{"msgType": "MsgType_BusWayPoint", "msgBusWayPoint": {...}}`, mỗi file khoảng 2 giờ của mọi xe:

```json
{"msgType": "MsgType_BusWayPoint",
 "msgBusWayPoint": {"vehicle": "86fdfb9e…b4fe6303af", "speed": 12.0, "datetime": 1742615285,
                    "x": 106.62695833333333, "y": 10.811266666666667, "heading": 14.0, "ignition": true, "aircon": true}}
```

- `x` là kinh độ, `y` là vĩ độ, `datetime` là epoch giây UTC, `vehicle` là mã băm 64 ký tự.
- Message là protobuf JSON: tốc độ 0, hướng 0 và cờ `false` bị bỏ khỏi message. Khoảng 10 % xe trong `sub_raw_100.json` không gửi tốc độ lần nào; khi thiếu tốc độ, luồng streaming tính từ hai fix liên tiếp như backend.
- `vehicle_route_mapping.csv`: 967 xe, 33 mã tuyến; `route_id` trùng `external_id` của seed và `RouteId` của buyttphcm.com.vn. 258 xe có nhiều tuyến: mỗi ngày xe được gán tuyến mà nhiều fix nằm trên nhất. 10 mã (`156D`, `163V`, …) là tuyến nối metro mở năm 2025, không có trong seed của web app; seed crawl từ buyttphcm.com.vn có đủ.

### Thứ tự đến

Trong một file, bản tin nằm theo thứ tự server nhận, không theo thời gian. Lấy thời gian lớn nhất đã gặp trong file làm thời điểm đến, đo trên 15 file của ngày 22/03/2025:

| Đại lượng | Giá trị |
|---|---|
| Độ trễ đến (thời điểm đến − `datetime`) | trung vị 40 s, p90 93 s, p99 180 s, lớn nhất 12,4 giờ |
| Đến trễ hơn 3 phút | 1,0 % (hơn 10 phút: 0,6 %, là các lô dồn gửi sau hàng giờ) |
| Fix của một xe đến sau một fix mới hơn của chính xe đó | 32,7 % |
| Bản tin gửi lại (cùng xe, thời điểm, nội dung) | 1,35 % (trung vị theo file) |
| File gần như toàn bản sao (bão gửi lại lúc 09:05–09:16) | 5 (`sub_raw_94` → `98`): 143.000 bản tin cho 27 giây dữ liệu |

### Làm sạch

`smartbus_ml.gps.clean` (pipeline cục bộ) và bước `clean` của Spark áp cùng quy tắc, cùng thứ tự:

| Quy tắc | Xử lý | Ngày 22/03/2025 (15 file) |
|---|---|---|
| Thiếu xe, thời gian hoặc vị trí | bỏ | 0 |
| Thời gian ngoài [2015-01-01, hiện tại + 1 ngày] | bỏ | 0 |
| Bản gửi lại: cùng (xe, thời điểm), cùng vị trí/tốc độ/hướng | bỏ bản sau | 821.713 (1.327 trong số đó chỉ khác cờ ignition/cửa/aircon) |
| Bản trùng mâu thuẫn: cùng (xe, thời điểm), khác vị trí/tốc độ/hướng | giữ bản có (lat, lng, tốc độ, hướng) nhỏ nhất, nên pandas và Spark giữ cùng một dòng dù bản tin đến theo thứ tự nào | 2 |
| Ngoài khung TP.HCM | bỏ | 7.220 |
| Tốc độ ngoài 0–120 km/h | xóa tốc độ, giữ fix | 0 |
| Điểm nhảy: tới và rời fix nhanh hơn 150 km/h trong khi fix trước và sau gần nhau | bỏ | 0 (có 463 cú nhảy một phía, sau khi mất tín hiệu; bước cắt chuyến xử lý) |
| Hướng | đưa về [0, 360) | 184 giá trị 360 |
| Xe không có trong mapping; tuyến không có lộ trình; cách mọi lượt hơn 150 m; chuyến ít hơn 8 fix | bỏ (bước `trips`) | xem bảng dưới |

Đo trên ngày 22/03/2025 với seed của web app:

| Bước | Số fix |
|---|---|
| Đọc | 2.716.553 |
| Trùng (vehicle, thời điểm) | 821.715 |
| Ngoài TP.HCM | 7.220 |
| Xe thuộc tuyến không có lộ trình | 231.334 |
| Cách mọi lượt của tuyến hơn 150 m | 765.643 |
| Chuyến ít hơn 8 fix | 8.831 |
| **Khớp lộ trình** | **881.810 fix, 4.257 chuyến** |

Huấn luyện thử trên ngày này (validation, 170.166 mẫu): Random Forest MAE 2,71 phút; Decision Tree 2,97; SVR 3,29; Linear Regression 4,06.

## Luồng streaming

```
sensor ──bus.gps.raw──► predict-eta ──► Redis smartbus:veh:*          ──► Spring Boot ──► web
                          │ trạng thái    ├─► Kafka bus.eta.predictions
                          │ mỗi xe        ├─► Kafka bus.gps.matched ──► route-stats ──► Kafka bus.route.stats
                          │               └─► HDFS stream/predictions    (cửa sổ 5 phút,  └─► HDFS stream/route_stats
                          └─ archive-gps ──► HDFS stream/gps               watermark 3 phút)
```

1. **Cảm biến** (`sensor`), hai chế độ:
   - `synthetic`: mỗi xe giữ mã xe thật trong `vehicle_route_mapping.csv`, chạy dọc lộ trình thật, tốc độ lấy theo phân vị tốc độ tiến trên tuyến đo được theo từng tuyến và giờ (quá trình AR(1) nên tốc độ liên tiếp tương quan, có lúc dừng và kẹt xe), gửi theo khoảng cách gửi đo được, nghỉ ở bến theo thời gian nghỉ đo được rồi quay đầu. Mỗi bản tin tới Kafka sau độ trễ đo được (AR(1) theo từng xe, nhớ 60 s) và 1,35 % bản tin được gửi lại; mô phỏng 30 phút cho 33,0 % fix đến sau fix mới hơn (thật: 32,7 %), độ trễ trung vị 39 s (thật: 40 s). Số xe mỗi tuyến = số xe trung bình của giờ hiện tại × `sensor.scale`.
   - `replay`: phát lại bản tin trong file Kaggle theo thứ tự đến (`--order arrival`, mặc định): bản tin đến trễ 40 s thì được phát trễ 40 s, bản gửi lại được phát lại; `--order event` sắp theo thời gian như một mạng lý tưởng. Thời gian dời về hiện tại, chia cho `--speedup`.
2. **Kafka** `bus.gps.raw`: key = mã xe (mọi fix của một xe vào cùng partition, giữ thứ tự gửi của xe), value = message đúng định dạng Kaggle. Producer bật idempotence.
3. **Spark Structured Streaming** (`stream`), ba truy vấn:
   - `archive-gps` ghi mọi fix vào HDFS `stream/gps` mỗi phút, kèm `ingest_ts` (thời điểm tới Kafka) và `skew_s = ingest_ts − datetime`; `batch --include-stream` đưa các fix này vào bronze ở lần batch sau (chỉ dùng khi nguồn là GPS thật).
   - `predict-eta`: `groupBy(vehicle).applyInPandasWithState` giữ vị trí đã chấp nhận gần nhất của từng xe (hết hạn sau 30 phút im lặng). Fix mới hơn mới làm xe di chuyển (`matched`); fix cùng thời điểm là `duplicate`; fix cũ hơn (đến sau fix mới hơn) là `outdated`, vẫn được đặt lên lượt xe đang chạy để thống kê dùng nhưng không kéo xe lùi lại; fix có thời gian vượt thời điểm đến hơn 2 phút là `future` (đồng hồ thiết bị sai, nếu nhận sẽ giữ xe đứng tới giờ đó). Fix bị loại khi xe không có tuyến (`unknown_vehicle`) hoặc cách mọi lượt hơn 150 m (`off_route`). Mỗi micro-batch (5 giây): vị trí ghi Redis đúng khóa của `RedisVehiclePositionStore`; mọi fix kèm trạng thái sang `bus.gps.matched`; với mô hình đang kích hoạt, mỗi vị trí sinh đặc trưng cho tối đa 30 trạm phía trước, chạy ONNX, áp BR-03/BR-06 rồi ghi `bus.eta.predictions` và HDFS `stream/predictions`; số fix theo trạng thái và phân vị `skew_s` ghi vào `out/metrics/predict-eta-batches.jsonl`.
   - `route-stats`: đọc `bus.gps.matched`, giữ fix đã đặt lên tuyến (`matched`, `outdated`), bỏ fix `future` để chúng không đẩy watermark lên, watermark 3 phút theo `datetime`, khử trùng (xe, thời điểm) trong watermark, gom theo cửa sổ 5 phút × (tuyến, lượt): số fix, số xe (HyperLogLog++), tốc độ trung bình (tổng/số đếm), tỉ lệ fix chạy dưới 10 km/h, số fix đến muộn, độ lệch trung bình/lớn nhất. Một cửa sổ được ghi khi watermark vượt qua cuối cửa sổ, tức khoảng 8 phút sau đầu cửa sổ; 1 % fix trễ hơn 3 phút không vào thống kê trực tuyến, batch tính lại từ `stream/gps`.
   - Tiến độ mọi trigger (bản ghi vào, bản ghi/giây, thời lượng, watermark, số dòng trạng thái, số dòng bị bỏ vì trễ) ghi vào `out/metrics/<truy vấn>.jsonl`.
4. **Bảo đảm xử lý:** offset Kafka và trạng thái nằm trong checkpoint nên micro-batch lỗi được chạy lại. Parquet của mỗi micro-batch ghi vào phân vùng `(date, batch_id)` và chạy lại thì ghi đè đúng phân vùng đó; Redis giữ vị trí mới nhất; bản ghi Kafka mang `event_id` (`xe:thời điểm[:mô hình]`) hoặc `stats_id` (`tuyến:lượt:đầu cửa sổ`) để bên đọc bỏ bản lặp. Tức là đúng một lần với HDFS và Redis, ít nhất một lần kèm khóa khử trùng với Kafka.
5. **Mô hình:** đọc bảng `model_activation`/`model_artifact` của PostgreSQL mỗi 15 giây như `ActiveModelProvider`; Admin kích hoạt phiên bản khác trên web thì job đổi theo. Không có cơ sở dữ liệu thì dùng gói `.zip` ở `stream.model_package`.
6. **Web app:** ở chế độ `APP_STREAMING_ETA_ENABLED=true`, backend đọc vị trí và snapshot ETA từ Redis, không chạy lại ONNX cho API live. Tắt simulator Java (`APP_SIMULATOR_ENABLED=false`) để tránh hai nguồn ghi vị trí. Mã xe Kaggle hiển thị bằng 12 ký tự đầu.

Message trên `bus.eta.predictions`:

```json
{"vehicle": "01d7ce61cb92…", "plate": "01D7CE61CB92", "route_id": 128, "direction": 0, "ts": 1760180000,
 "model_code": "rf-202610111200", "event_id": "01d7ce61cb92…:1760180000:rf-202610111200",
 "stops": [{"seq": 37, "station_id": 2981, "station_name": "Đường số 8", "stops_remaining": 1,
            "distance_remaining_m": 68.5, "minutes": 0.65, "eta_ms": 1760180039000, "available": true},
           {"seq": 38, "station_id": 2984, "station_name": "Đình Bình Khánh", "stops_remaining": 2,
            "distance_remaining_m": 368.5, "minutes": 1.31, "eta_ms": 1760180078600, "available": true}]}
```

Message trên `bus.route.stats`:

```json
{"window_start": 1760180100, "window_end": 1760180400, "route_id": 128, "direction": 0, "fixes": 212, "buses": 7,
 "speed_avg_kmh": 17.42, "slow_share": 0.2871, "out_of_order": 61, "skew_avg_s": 41.3, "skew_max_s": 171.0,
 "stats_id": "128:0:1760180100"}
```

## Luồng batch

| Bước | Đọc | Ghi | Việc làm |
|---|---|---|---|
| `ingest` | `archive/part*/part*/*.json` (multiLine JSON, schema khai báo sẵn để khỏi quét 34,9 GB); thêm `stream/gps` khi có `--include-stream` | `bronze/gps` theo `date`, `reference/routes`, `route_stops`, `stations`, `vehicle_routes` | Giữ nguyên mọi BusWayPoint, thêm file nguồn và vị trí trong file (`arrival`, thứ tự server ghi) |
| `clean` | `bronze/gps`, `vehicle_route_mapping.csv` | `silver/gps` theo `date` | Các quy tắc làm sạch ở trên: `groupBy(xe, thời điểm)` + `min_by` giữ một dòng tất định, đếm bản gửi lại/mâu thuẫn; điểm nhảy bằng `lag`/`lead` theo (xe, ngày); thêm `route_candidates` |
| `trips` | `silver/gps` | `gold/trips` theo `date` | `applyInPandas` theo (xe, ngày): chọn tuyến, khớp lượt, cắt chuyến (`smartbus_ml.trips`) |
| `samples` | `gold/trips` | `gold/samples` theo `date` | Nhãn số phút tới trạm (`smartbus_ml.labels`), 1 quan sát/120 giây, tối đa 20 trạm phía trước |
| `profile` | `gold/trips`, `bronze/gps` | `out/sensor_profile.json` | Phân vị tốc độ tiến theo tuyến và giờ, khoảng gửi, thời gian nghỉ bến, số xe chạy mỗi giờ, tỉ lệ có speed/heading/ignition/aircon; khối `arrival` (độ trễ, bản gửi lại, fix đến sau fix mới hơn, file bão gửi lại) đo bằng window function trên từng file theo `arrival` |
| `train` | `gold/samples` | `gold/splits`, `out/packages/*.zip`, `out/testset/test-hcm-v1.csv`, `out/report.json`, HDFS `models/` | Chia theo thời gian bắt đầu chuyến (70/15/15 % số chuyến) trên toàn bảng, scikit-learn huấn luyện trên mẫu mỗi tập (`batch.train_rows`…), xuất gói như pipeline cục bộ |

Mỗi bước ghi báo cáo vào `out/reports/<bước>.json` và HDFS `reports/`. Data Scientist mở JupyterLab (`http://localhost:8888`, token `smartbus`) để đọc mọi bảng bằng PySpark, xem chất lượng dữ liệu, thử đặc trưng và so sánh Random Forest scikit-learn với Spark MLlib.

## Dữ liệu tuyến, trạm từ buyttphcm.com.vn

Trang buyttphcm.com.vn lấy dữ liệu từ API `apicms.ebms.vn/businfo` (`getallroute`, `getroutebyid`, `getvarsbyroute`, `getstopsbyvar`, `getpathsbyvar`, `gettimetablebyroute`, `gettripsbytimetable`).

```bash
python tools/seed/crawl_mcpt.py --out data/mcpt
```

Lưu từng phản hồi vào `data/mcpt/raw/<endpoint>/<tham số>.json`, nghỉ 0,3 giây giữa hai lần gọi, chạy lại thì dùng bản đã lưu. Lần crawl 11/10/2026: 181 tuyến, 338 lượt, 14.049 lượt-trạm, 130.232 điểm lộ trình, 20.179 chuyến theo lịch, 1.537 request, không lỗi.

```bash
python tools/seed/mcpt_seed.py --crawl data/mcpt --base backend/src/main/resources/db/seed --out data/seed-mcpt
```

Chuyển sang định dạng seed và gộp với seed của web app: lượt đi (`Outbound`) là lượt 0, mỗi trạm được chiếu lên lộ trình của lượt (tìm tiến về phía trước từ trạm trước) và `path` là đoạn đường giữa hai trạm; giờ chạy lấy từ thời gian biểu hiện hành. `RouteId`/`StopId` của API trùng mã tuyến/trạm của seed và `route_id` của Kaggle. Kết quả: 195 tuyến (181 từ API, 14 tuyến API không còn như `61-7`, `70-5` giữ từ seed cũ), 6.058 trạm, 14.386 lượt-trạm, 21.465 giờ xuất bến; `data/seed-mcpt/report.json` liệt kê 5 trạm cách lộ trình hơn 80 m và 19 trạm dời hơn 200 m so với seed cũ.

Đối chiếu với GPS ngày 22/03/2025 (xe chỉ có một tuyến, 1.063.515 fix): 49,5 % fix nằm trong 150 m của lộ trình seed cũ, 49,4 % với lộ trình API; trên các tuyến chung hai nguồn gần như trùng nhau. Phần được thêm là 10 tuyến nối metro.

Seed của web app (`backend/src/main/resources/db/seed`) chưa đổi: test backend cố định giá trị cũ (tuyến 01 chạy tới 20:15, API ghi 22:00) và cơ sở dữ liệu đã có chỉ nạp seed qua migration V2. Muốn đổi: chép `data/seed-mcpt/*.csv.gz` vào thư mục seed, sửa test theo giá trị mới, thêm migration nạp lại cho cơ sở dữ liệu cũ, rồi đặt `seed_dir: ../data/seed-mcpt` trong `config.yaml` và `../ml/config.yaml` để mô hình và backend dùng cùng lộ trình.

## Chạy bằng Docker (WSL)

Cần Docker Engine (trong WSL: thêm user vào group `docker` hoặc dùng `sudo`), khoảng 12 GB RAM cho Docker và vài chục GB trống cho Parquet trong HDFS. `archive/` được mount chỉ đọc, không chép vào HDFS.

```bash
cp .env.example .env
```

Đặt `DB_PASSWORD`, `APP_JWT_SECRET` và mật khẩu Admin/Data Scientist trong `.env`. Để web app đọc ETA do Spark ghi, đặt `APP_STREAMING_ETA_ENABLED=true` và `APP_SIMULATOR_ENABLED=false`.

```bash
docker compose --profile bigdata up -d --build
```

Khởi động web app, HDFS, Kafka, Spark, JupyterLab, cảm biến mô phỏng và job streaming. Lần build đầu tải các image và Kafka connector.

```bash
docker compose --profile bigdata-jobs run --rm spark-batch
```

Chạy cả bảy bước batch (gồm cả `warehouse`) trên toàn bộ dữ liệu Kaggle. Chạy lại một phần: `docker compose --profile bigdata-jobs run --rm spark-batch batch --steps trips,samples,profile,train`.

Sau bước `train`: Admin nhập `bigdata/out/testset/test-hcm-v1.csv` và đặt làm hiện hành, Data Scientist nhập bốn gói trong `bigdata/out/packages/`, Admin kích hoạt gói Random Forest. Job streaming phục vụ mô hình đó trong vòng 15 giây; `docker compose restart sensor` để cảm biến dùng `out/sensor_profile.json` mới.

| Địa chỉ | Dịch vụ |
|---|---|
| `http://localhost:8081` | Web app |
| `http://localhost:9870` | HDFS NameNode |
| `http://localhost:8090` | Spark master |
| `http://localhost:4040` | Job streaming (tab Structured Streaming) |
| `http://localhost:8085` | Kafka UI |
| `http://localhost:8888` | JupyterLab |
| `localhost:9094` | Kafka cho client ngoài Docker |

## Demo Người 2 và contract tích hợp

- Demo Python không cần Kaggle hay model mới. Từ thư mục này:

  ```bash
  python -m pip install -e ../ml -e .
  python -m smartbus_bigdata demo-local --model ../backend/src/test/resources/fixtures/rf.zip --routes 1 --minutes 5
  ```

  Simulator dùng profile mẫu và xe trong seed nếu chưa có mapping. Với replay Kaggle, đặt `KAGGLE_MAPPING` ở cả producer/stream nếu khác đường dẫn mặc định, kiểm tra `x/y` trên bản tin thật, rồi chạy `python -m smartbus_bigdata sensor --mode replay --order arrival --files PATH_TO_GPS_JSON`. Không dùng GPS `SIMULATED`/`REPLAY` làm nhãn train.
- Demo Kafka/HDFS/Redis không cần PostgreSQL/model do Admin kích hoạt: từ root của repo, cấu hình các biến Compose trong `.env`, chép gói fixture vào `bigdata/out/rf-demo.zip`, rồi chạy trong một project kiểm thử riêng chưa có checkpoint. Không chạy đồng thời với stack khác đang chiếm các cổng host.

  ```bash
  docker compose -p smartbus-demo --profile bigdata up -d --build redis kafka-init spark-worker
  docker compose -p smartbus-demo --profile bigdata run -d --name smartbus-demo-stream -e SMARTBUS_DB_DSN= -e MODEL_PACKAGE=/opt/smartbus/bigdata/out/rf-demo.zip stream
  docker logs --tail 50 smartbus-demo-stream
  # Đợi log offset ban đầu sources/0/0 của cả archive, predict-v2, route-stats trước khi phát fix.
  docker compose -p smartbus-demo exec namenode hdfs dfs -ls -R /smartbus/checkpoints
  docker compose -p smartbus-demo --profile bigdata run --rm spark-batch sensor --routes 1 --duration 600
  docker compose -p smartbus-demo exec redis redis-cli --scan --pattern 'smartbus:eta:v1:*'
  docker compose -p smartbus-demo exec namenode hdfs dfs -ls -R /smartbus/stream
  ```

  Dùng `redis-cli GET <key>` để kiểm tra snapshot `ready` và `observed_at_ms` của một xe. Snapshot có `activation_id: null` ở chế độ file; nó không phải model đã kích hoạt của API. Đối chiếu xe, thời điểm và trạm với bản tin `bus.eta.predictions`; kiểm tra các thư mục HDFS `gps`, `predictions` và `route_stats`. Thống kê chỉ phát khi event time vượt cuối cửa sổ 5 phút thêm ít nhất 3 phút watermark. Có thể đọc mỗi topic ngay trong container Kafka, ví dụ:

  ```bash
  docker compose -p smartbus-demo exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:9092 --topic bus.eta.predictions --from-beginning --max-messages 1 --timeout-ms 15000
  ```

  Với nghiệm thu tích hợp Admin, bật `APP_STREAMING_ETA_ENABLED=true`, tắt `APP_SIMULATOR_ENABLED`, chạy service `stream` thông thường, rồi dùng luồng nhập/đánh giá/kích hoạt model. Sau thay đổi model, cần GPS mới để có ETA cho activation mới. Với rollback A → B → A, đối chiếu `activation_id` trong snapshot Redis với từng lần kích hoạt và kiểm tra cả hai API; A lần hai phải có ID mới.
- Xem [payload Redis mẫu](../docs/streaming-eta-fixtures.json). Kafka dùng `ts` (giây UTC), Redis dùng `observed_at_ms` và `eta_ms` (mili giây UTC). Snapshot không thay vị trí mới hơn và không kéo dài TTL khi retry; API trả stale sau 120 giây tính từ observation. `stream/gps` là Parquet GPS đã parse theo ngày Việt Nam, có `source`, `ingest_ts` và `skew_s`; batch chỉ nên nhập fix `LIVE` nếu dùng archive này. `bus.route.stats` dùng event time; số xe là ước lượng.
- Recovery: khởi động lại cùng checkpoint để tiếp tục offsets và state. Nếu offset đã mất do Kafka retention, query báo lỗi thay vì bỏ qua im lặng. Bản này dùng `predict-v2` vì schema state bổ sung lịch sử tốc độ; checkpoint `predict` cũ không tương thích. Nếu nâng cấp luồng đang chạy, tạm dừng producer, để job cũ đọc hết backlog, rồi khởi động job mới trước khi bật producer. `predict-v2-models` nằm cùng gốc checkpoint và phải được giữ cùng nó để pin model khi retry; không thay file ONNX fixture khi còn batch cần xử lý lại. Kafka là at-least-once; consumer khử trùng prediction theo `event_id`, stats theo `stats_id`. Replay có chủ đích chạy trên một project Compose riêng (broker, HDFS, Redis và checkpoint riêng; không chạy cùng lúc nếu còn trùng cổng host).
- Nghiệm thu retry giữa các sink: trước hết chạy thành công demo và dừng riêng driver (`docker stop smartbus-demo-stream`), không dừng Kafka/HDFS/Redis. Chạy lại lệnh driver trong terminal riêng, thay `-d` bằng `--rm` để không tự restart khi lỗi, đổi tên container và thêm `-e REDIS_URL=redis://redis:1` **trước** `stream`. Phát GPS mới đủ để có dự đoán, đợi driver lỗi kết nối Redis rồi dừng producer nếu còn chạy. Ghi lại batch có `predict-v2/offsets/<batch>` và phân vùng `stream/predictions/date=.../batch_id=<batch>` nhưng chưa có `predict-v2/commits/<batch>`; lưu cả lựa chọn model tại `predict-v2-models/<batch>.json`. Khởi động driver với tên mới, URL Redis đúng và **giữ nguyên checkpoint**. Xác nhận batch đó được commit, vẫn dùng lựa chọn model cũ, không nhân đôi dòng dự đoán theo (xe, thời điểm, trạm) trong Parquet và các message Kafka gửi lại có cùng `event_id`. Đối chiếu snapshot trước/sau để xác nhận timestamp không lùi.
- Có thể chạy test Redis thật bằng `SMARTBUS_TEST_REDIS_URL=redis://localhost:6379 python -m pytest -q tests/test_models_and_sinks.py`, và test Spark cục bộ (đã có JVM/PySpark) bằng `SMARTBUS_TEST_SPARK=1 python -m pytest -q tests/test_stream_recovery.py`.

### Contract Kafka/HDFS

Các ví dụ dưới đây dùng chung một xe và thời điểm. Schema cột đầy đủ nằm trong [schema.py](smartbus_bigdata/schema.py) và phần [xuất sự kiện](smartbus_bigdata/stream/job.py).

| Topic | Key | Ví dụ logic (lược bỏ trường phụ) |
| --- | --- | --- |
| `bus.gps.raw` | Mã xe nguồn | `{"msgType":"MsgType_BusWayPoint","source":"SIMULATED","msgBusWayPoint":{"vehicle":"DEMO01","datetime":1742778000,"x":106.6,"y":10.7,"speed":24}}` |
| `bus.gps.matched` | Mã xe nguồn | `{"vehicle":"DEMO01","ts":1742778000,"status":"matched","route_id":1,"direction":0,"dist_along":500,"event_id":"DEMO01:1742778000"}` |
| `bus.eta.predictions` | Mã xe nguồn | `{"vehicle":"DEMO01","ts":1742778000,"route_id":1,"direction":0,"model_code":"rf-v1","activation_id":42,"stops":[{"seq":7,"station_id":101,"minutes":5,"eta_ms":1742778300000,"available":true}],"event_id":"DEMO01:1742778000:rf-v1:42"}` |
| `bus.route.stats` | `route_id:direction` | `{"route_id":1,"direction":0,"window_start":1742778000,"window_end":1742778300,"fixes":7,"buses":1,"speed_avg_kmh":24,"stats_id":"1:0:1742778000"}` |

- `bus.gps.matched`: `event_id` định danh GPS theo xe–thời điểm, không phải ID riêng của mỗi lần gửi. `duplicate` có thể mang cùng ID với `matched`; consumer cần giữ trạng thái gửi lại thì không nên bỏ mọi bản ghi cùng ID một cách mù quáng.
- `bus.eta.predictions`: event chỉ tồn tại khi có dòng dự đoán; nó không thay thế trạng thái `no_active_model`, `model_unavailable` hay `no_stop_ahead` trong snapshot Redis.
- `stream/gps` giữ fix đã parse, kể cả fix lệch tuyến hoặc đến muộn; không giữ nguyên văn mọi JSON lỗi. `stream/predictions` là một dòng theo xe–fix–trạm; `stream/route_stats` theo cửa sổ tuyến/chiều. Hai bảng sau ghi theo `date,batch_id` để ghi lại đúng phân vùng khi retry.

## Kiểm thử và chạy cục bộ

```bash
cd bigdata
pip install -r ../ml/requirements.txt pytest
python -m pytest -q
```

Kiểm thử bộ khớp lộ trình (kể cả fix trùng, fix đến muộn, đồng hồ sai), đặc trưng và quy tắc ETA, khóa Redis, cảm biến (độ trễ, sai thứ tự, gửi lại như dữ liệu thật), replay theo thứ tự đến, đo profile đến, cùng thân các hàm Spark chạy trên executor (`trip_matcher`, `labeller`, hàm trạng thái của `applyInPandasWithState`, `partition_predictor`) bằng pandas.

```bash
python -m smartbus_bigdata profile-local ../archive/part2/part2/sub_raw_91.json ../archive/part2/part2/sub_raw_92.json
```

Đo profile cảm biến (kể cả khối `arrival`) từ vài file bằng pandas, ghi `out/sensor_profile.json`.

```bash
python -m smartbus_bigdata demo-local --model ../ml/out/packages/rf-<phiên bản>.zip --minutes 10
```

Cảm biến → khớp lộ trình → ETA trong một tiến trình, đồng hồ mô phỏng không chờ thật; in ETA ba trạm tới của từng xe.

```bash
python -m smartbus_bigdata sensor --dry-run --duration 30
```

In message của cảm biến thay vì gửi Kafka.

## Cấu hình

| Khóa (`config.yaml`) | Biến môi trường | Mặc định |
|---|---|---|
| `seed_dir` | `SEED_DIR` | `../backend/src/main/resources/db/seed` (`../data/seed-mcpt`: mạng tuyến crawl từ buyttphcm.com.vn) |
| `kaggle.input`, `kaggle.mapping` | `KAGGLE_INPUT`, `KAGGLE_MAPPING` | `../archive/part*/part*/*.json`, `../archive/vehicle_route_mapping.csv` |
| `lake.root` | `LAKE_ROOT` | `hdfs://namenode:9000/smartbus` |
| `spark.master` | `SPARK_MASTER_URL` | `local[*]` (compose: `spark://spark-master:7077`) |
| `kafka.bootstrap` | `KAFKA_BOOTSTRAP` | `localhost:9094` (compose: `kafka:9092`) |
| `kafka.topics` | — | `bus.gps.raw`, `bus.gps.matched`, `bus.eta.predictions`, `bus.route.stats` |
| `redis.url` | `REDIS_URL` | `redis://localhost:6379` |
| `postgres.dsn` | `SMARTBUS_DB_DSN` | trống (compose: PostgreSQL của web app) |
| `stream.model_package` | `MODEL_PACKAGE` | trống |
| `stream.checkpoint` | `STREAM_CHECKPOINT` | `hdfs://namenode:9000/smartbus/checkpoints` |
| `stream.shuffle_partitions` | — | 4 trong cấu hình demo; bỏ hoặc đặt `null` để kế thừa `spark.shuffle_partitions` |
| `stream.window`, `stream.watermark` | — | `5 minutes`, `3 minutes` |
| `stream.slow_kmh`, `stream.future_tolerance_s` | — | 10, 120 |
| `stream.metrics_dir` | — | `out/metrics` |
| `sensor.profile` | `SENSOR_PROFILE` | `out/sensor_profile.json`, thiếu thì `sensor_profile.sample.json` |
| `sensor.replay_order` | — | `arrival` |
| `batch.labels` | — | `sample_interval_s: 120`, `max_stops_ahead: 20` (đè lên `ml/config.yaml`) |
| `batch.train_rows`, `validation_rows`, `test_rows` | — | 2.000.000, 300.000, 150.000 |

Các tham số khớp lộ trình, nhãn, mô hình và tỉ lệ chia tập lấy từ `ml/config.yaml`, chung với pipeline cục bộ. Số core và RAM của Spark worker: `SPARK_WORKER_CORES` (6), `SPARK_WORKER_MEMORY` (6g); job streaming giữ `spark.stream_cores` (2) core, batch dùng tối đa `spark.batch_cores` (4).

Giảm số phân vùng shuffle riêng cho stream để giảm overhead với các micro-batch GPS nhỏ; các job huấn luyện/batch vẫn dùng `spark.shuffle_partitions` (64). Spark lưu cách chia state trong checkpoint. Khi thử số phân vùng mới, dùng **checkpoint mới và đầu ra riêng**; không xóa checkpoint đang vận hành để áp dụng cấu hình. Đo độ trễ từ `observed_at_ms` tới lần đầu Redis trả snapshot đúng timestamp, không dùng riêng thời gian xử lý batch làm số đo ETA còn mới.
