# Kiến trúc Smart Bus App

## Toàn hệ thống

```mermaid
flowchart LR
    user(["👤 Bus user"])
    admin(["🛠️ Admin"])
    scientist(["🔬 Data Scientist"])

    subgraph sources["Nguồn dữ liệu"]
        direction TB
        kaggle["<img src='https://cdn.simpleicons.org/kaggle' width='32' height='32'/><br/><b>Kaggle HCMC Bus GPS</b><br/><code>archive/part*/part*/*.json</code><br/><code>vehicle_route_mapping.csv</code>"]
        sensor["<img src='https://cdn.simpleicons.org/python' width='32' height='32'/><br/><b>GPS sensor simulator</b><br/><code>smartbus_bigdata.sensor</code><br/><code>generator · replay · producer</code>"]
        mcpt["<img src='https://cdn.simpleicons.org/python' width='32' height='32'/><br/><b>API buyttphcm.com.vn</b><br/><code>tools/seed/crawl_mcpt.py</code><br/><code>tools/seed/mcpt_seed.py</code>"]
        seed["<img src='https://cdn.simpleicons.org/python' width='32' height='32'/><br/><b>Seed tuyến, trạm, lịch</b><br/><code>tools/seed/generate_seed.py</code><br/><code>db/seed/*.csv.gz · data/seed-mcpt</code>"]
    end

    subgraph speed["Speed layer · streaming"]
        direction TB
        rawTopic[["<img src='https://cdn.simpleicons.org/apachekafka/231F20/FFFFFF' width='32' height='32'/><br/><b>Apache Kafka</b><br/><code>bus.gps.raw</code>"]]
        streamJob["<img src='https://cdn.simpleicons.org/apachespark' width='32' height='32'/><br/><b>Spark Structured Streaming</b><br/><code>stream/job.py</code><br/><code>archive-gps · dlq-corrupt · predict-eta · route-stats</code><br/><code>matcher.py · predict.py · sinks.py</code>"]
        etaTopic[["<img src='https://cdn.simpleicons.org/apachekafka/231F20/FFFFFF' width='32' height='32'/><br/><b>Apache Kafka</b><br/><code>bus.eta.predictions · bus.gps.dlq</code><br/><code>bus.gps.matched · bus.route.stats</code>"]]
    end

    subgraph lake["Batch layer · Data Lakehouse & Warehouse"]
        direction TB
        hdfs[("<img src='https://cdn.simpleicons.org/apachehadoop' width='32' height='32'/><br/><b>HDFS Lakehouse / Warehouse</b><br/><code>bronze/ silver/ gold/ reference/</code><br/><code>gold/prediction_quality · gold/warehouse/*</code>")]
        batchJobs["<img src='https://cdn.simpleicons.org/apachespark' width='32' height='32'/><br/><b>Spark batch & Warehouse</b><br/><code>batch/ingest → clean → trips</code><br/><code>→ samples → profile → train → warehouse</code>"]
        training["<img src='https://cdn.simpleicons.org/scikitlearn' width='32' height='32'/><br/><b>scikit-learn · Spark MLlib · Seasonal → ONNX</b><br/><code>smartbus_ml.train · export</code><br/>RF · LR · DT · SVR · Seasonal"]
        notebook["<img src='https://cdn.simpleicons.org/jupyter' width='32' height='32'/><br/><b>JupyterLab</b><br/><code>notebooks/data_scientist.ipynb</code>"]
    end

    subgraph app["Ứng dụng web"]
        direction TB
        web["<img src='https://cdn.simpleicons.org/react' width='32' height='32'/><br/><b>React + Vite</b><br/><code>frontend/src/pages</code><br/><code>public · admin · ds</code>"]
        proxy["<img src='https://cdn.simpleicons.org/nginx' width='32' height='32'/><br/><b>nginx</b><br/><code>nginx/default.conf.template</code>"]
        api["<img src='https://cdn.simpleicons.org/springboot' width='32' height='32'/><br/><b>Spring Boot API</b><br/><code>transit · vehicle · prediction</code><br/><code>model · evaluation · imports · auth</code>"]
        runtime["<img src='https://cdn.simpleicons.org/onnx/005CED/FFFFFF' width='32' height='32'/><br/><b>ONNX Runtime</b><br/><code>prediction/OnnxModel.java</code>"]
        postgres[("<img src='https://cdn.simpleicons.org/postgresql' width='32' height='32'/><br/><b>PostgreSQL</b><br/><code>route · station · route_stop</code><br/><code>model_version · model_activation</code>")]
        redis[("<img src='https://cdn.simpleicons.org/redis' width='32' height='32'/><br/><b>Redis</b><br/><code>smartbus:veh:*</code><br/><code>smartbus:route-veh:*</code>")]
    end

    subgraph delivery["CI/CD"]
        direction TB
        actions["<img src='https://cdn.simpleicons.org/githubactions' width='32' height='32'/><br/><b>GitHub Actions</b><br/><code>ci.yml · deploy.yml</code>"]
        registry["<img src='https://cdn.simpleicons.org/docker' width='32' height='32'/><br/><b>GHCR</b><br/><code>smart-bus-backend · smart-bus-web</code>"]
        render["<img src='https://cdn.simpleicons.org/render/000000/FFFFFF' width='32' height='32'/><br/><b>Render</b><br/><code>render.yaml</code>"]
        vercel["<img src='https://cdn.simpleicons.org/vercel/000000/FFFFFF' width='32' height='32'/><br/><b>Vercel</b><br/><code>frontend/vercel.json</code>"]
    end

    sensor -- "BusWayPoint JSON, key = xe" --> rawTopic
    rawTopic --> streamJob
    streamJob -- "vị trí đã khớp lộ trình" --> redis
    streamJob -- "ETA từng trạm phía trước,<br/>fix kèm trạng thái, thống kê tuyến theo cửa sổ" --> etaTopic
    etaTopic -- "bus.gps.matched" --> streamJob
    streamJob -- "fix + ETA, Parquet" --> hdfs
    postgres -. "mô hình đang kích hoạt" .-> streamJob

    kaggle -- "34,9 GB JSON" --> batchJobs
    batchJobs <--> hdfs
    batchJobs --> training
    batchJobs -. "sensor_profile.json" .-> sensor
    hdfs --> notebook
    training -- "rf/lr/dt/svr-*.zip<br/>test-hcm-v1.csv" --> scientist
    scientist --> notebook

    user --> web
    admin -- "dữ liệu, bộ test, kích hoạt mô hình" --> web
    scientist -- "nhập gói mô hình" --> web
    web --> proxy --> api
    api --> postgres
    api --> redis
    api --> runtime
    mcpt -- "tuyến, trạm, lộ trình, giờ chạy" --> seed
    seed --> postgres

    actions --> registry --> render
    actions --> vercel
    render -. "triển khai" .-> api
    vercel -. "triển khai" .-> web
```

## Luồng streaming: cảm biến → Kafka → dự đoán

```mermaid
sequenceDiagram
    autonumber
    participant S as sensor/generator.py
    participant K as Kafka bus.gps.raw
    participant J as stream/job.py
    participant M as stream/matcher.py
    participant P as stream/predict.py
    participant R as Redis
    participant E as Kafka bus.eta.predictions · bus.gps.matched · bus.route.stats
    participant H as HDFS stream/*
    participant B as Spring Boot API
    participant W as React web

    S->>K: BusWayPoint mỗi 10-20 s, key = mã xe; tới trễ ~40 s, 1/3 sai thứ tự theo xe, 1,35 % gửi lại
    K->>J: micro-batch 5 s (maxOffsetsPerTrigger)
    J->>H: archive-gps: mọi fix, Parquet theo ngày
    J->>M: applyInPandasWithState theo xe
    M-->>J: matched / duplicate / outdated / future / off_route / unknown_vehicle + vị trí mới làm state
    J->>R: HSET smartbus:veh:{plate}, SADD smartbus:route-veh:{route}:{direction}
    J->>P: mapInPandas với mô hình broadcast (đọc model_activation mỗi 15 s)
    P-->>J: số phút và ETA cho tối đa 30 trạm phía trước
    J->>E: một event cho mỗi fix (event_id), mọi fix kèm trạng thái sang bus.gps.matched
    J->>H: stream/predictions, phân vùng (date, batch_id) ghi đè khi chạy lại
    E->>J: route-stats đọc bus.gps.matched: watermark 3 phút, khử trùng, cửa sổ 5 phút
    J->>H: stream/route_stats, Kafka bus.route.stats
    W->>B: GET /api/v1/stations/{id}/arrivals
    B->>R: vị trí các xe trên tuyến
    B-->>W: số phút, giờ đến (BR-01 → BR-07)
```

## Luồng batch cho Data Scientist

```mermaid
flowchart LR
    json["<img src='https://cdn.simpleicons.org/kaggle' width='28' height='28'/><br/><b>517 file JSON</b><br/>20/03 → 11/05/2025"]
    mapping["<code>vehicle_route_mapping.csv</code><br/>967 xe · 33 mã tuyến"]
    archived[("<code>stream/gps</code><br/>fix từ Kafka")]

    subgraph spark["Spark batch · smartbus_bigdata.batch"]
        direction LR
        ingest["<b>ingest.py</b><br/>multiLine JSON, schema cố định,<br/>file nguồn + thứ tự đến"]
        clean["<b>clean.py</b><br/>thời gian, vị trí, gửi lại/mâu thuẫn,<br/>tốc độ, điểm nhảy, xe có tuyến"]
        trips["<b>trips.py</b><br/>applyInPandas theo (xe, ngày)<br/><code>smartbus_ml.trips</code>"]
        samples["<b>samples.py</b><br/>applyInPandas theo (xe, ngày)<br/><code>smartbus_ml.labels</code>"]
        profile["<b>profile.py</b><br/>phân vị tốc độ, nghỉ bến, số xe,<br/>độ trễ đến, gửi lại"]
        train["<b>train.py</b><br/>chia theo thời gian, mẫu → scikit-learn"]
    end

    subgraph hdfs["HDFS /smartbus · Parquet"]
        direction TB
        bronze[("bronze/gps")]
        silver[("silver/gps")]
        goldTrips[("gold/trips")]
        goldSamples[("gold/samples")]
        splits[("gold/splits")]
        models[("models/")]
    end

    json --> ingest
    archived -. "khi chạy với include-stream" .-> ingest
    ingest --> bronze --> clean
    bronze -. "thứ tự đến trong file" .-> profile
    mapping --> clean
    clean --> silver --> trips --> goldTrips
    goldTrips --> samples --> goldSamples
    goldTrips --> profile --> sensorProfile["<code>out/sensor_profile.json</code><br/>→ GPS sensor simulator"]
    goldSamples --> train
    train --> splits
    train --> packages["<img src='https://cdn.simpleicons.org/onnx/005CED/FFFFFF' width='28' height='28'/><br/><code>out/packages/*.zip</code><br/><code>out/testset/test-hcm-v1.csv</code>"]
    train --> models
    hdfs --> jupyter["<img src='https://cdn.simpleicons.org/jupyter' width='28' height='28'/><br/><b>JupyterLab</b><br/>PySpark · scikit-learn · MLlib"]
```

| Thành phần | Module | Vai trò |
|---|---|---|
| GPS sensor simulator | `bigdata/smartbus_bigdata/sensor` | Xe mô phỏng theo profile đo từ dữ liệu Kaggle hoặc phát lại fix thật, gửi `bus.gps.raw` |
| Kafka | `bigdata/docker-compose.yml` (`kafka`, `kafka-init`) | Hàng đợi `bus.gps.raw`, `bus.gps.matched`, `bus.eta.predictions`, `bus.route.stats` (KRaft, 1 broker) |
| Spark Structured Streaming | `bigdata/smartbus_bigdata/stream` | Khớp lộ trình theo trạng thái từng xe, dự đoán ETA bằng ONNX, thống kê tuyến theo cửa sổ thời gian sự kiện, ghi Redis, Kafka, HDFS |
| Crawler buyttphcm.com.vn | `tools/seed/crawl_mcpt.py`, `tools/seed/mcpt_seed.py` | Tải tuyến, trạm, lộ trình, giờ chạy từ API `apicms.ebms.vn/businfo`, gộp thành seed `data/seed-mcpt` |
| HDFS | `bigdata/docker-compose.yml` (`namenode`, `datanode`) | Data lake Parquet: bronze, silver, gold, reference, stream, models, reports |
| Spark batch | `bigdata/smartbus_bigdata/batch` | Xử lý 34,9 GB Kaggle thành bảng huấn luyện, profile cảm biến, gói mô hình |
| Pipeline ML | `ml/smartbus_ml` | Khớp lộ trình, gán nhãn, đặc trưng, huấn luyện và xuất ONNX; dùng chung cho chạy cục bộ và Spark |
| JupyterLab | `bigdata/notebooks` | Data Scientist khám phá data lake, thử mô hình |
| Spring Boot API | `backend/src/main/java/vn/hcmut/smartbus` | Tra cứu tuyến/trạm, dự đoán theo yêu cầu, quản lý mô hình và đánh giá |
| React | `frontend/src` | Màn hình Bus user, Admin, Data Scientist |
| PostgreSQL, Redis | `docker-compose.yml`, `render.yaml` | Dữ liệu vận hành và mô hình; vị trí xe trực tiếp |
