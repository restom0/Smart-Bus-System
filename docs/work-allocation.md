# Phân công công việc cho nhóm 3 người

Tài liệu này chia phạm vi triển khai theo kiến trúc trong [architecture.md](architecture.md), đồng thời xác định các hợp đồng giao tiếp cần chốt để ba người có thể làm song song. Tên “Người 1/2/3” là vai trò tạm; nhóm có thể thay bằng tên thành viên.

## Mục tiêu phân chia

- Mỗi người sở hữu một ranh giới chính: batch/ML, streaming, ứng dụng.
- Không chờ thành phần hoàn chỉnh của người khác mới bắt đầu: dùng fixture và mock theo các hợp đồng bên dưới.
- Tách rõ dữ liệu huấn luyện có nhãn, dự đoán trực tuyến, cache phục vụ API và event lưu lịch sử.
- Hợp nhất cuối cùng qua các schema và kiểm thử tích hợp, không dựa vào giả định ngầm.

## Phạm vi từng người

### Người 1 — Batch data và ML

**Phạm vi sở hữu**

- Đọc dữ liệu Kaggle và reference data; triển khai các bước batch `ingest`, `clean`, `trips`, `samples`, `profile`, `train`.
- Tạo trip, route matching, nhãn thời gian đến thực tế, đặc trưng, chia tập train/validation/test.
- Huấn luyện Random Forest và các baseline theo yêu cầu dự án; xuất ONNX và gói mô hình.
- Xuất bộ test ứng viên và tài liệu mô tả nguồn, phạm vi, schema, trip/dữ liệu bị loại.
- Cung cấp fixture và kiểm thử tái lập cho feature/model input.

**Không sở hữu**

- Xử lý GPS trực tuyến, Kafka, Redis serving, API/UI hoặc quy trình Admin nhập/kích hoạt mô hình.
- Thay đổi schema API/Redis mà không thỏa thuận với Người 2 và Người 3.

**Bàn giao**

- Các bảng Bronze/Silver/Gold cùng báo cáo chất lượng và cách chạy lại.
- Gói `.zip` có `model.onnx`, `metadata.json` và các artifact bắt buộc.
- Bộ test `.csv` có metadata về phiên bản, nguồn, schema và cách tách khỏi train/validation.
- Feature/model contract và bộ fixture feature đầu vào/đầu ra.

### Người 2 — GPS streaming và simulator

**Phạm vi sở hữu**

- GPS simulator/replay và producer; Kafka topics.
- Spark Structured Streaming: archive GPS, xử lý trạng thái/matching từng xe, dự đoán ETA, thống kê tuyến theo cửa sổ.
- Tương thích logic route matching và feature inference với pipeline batch.
- Ghi dữ liệu stream vào HDFS, phát event Kafka, cập nhật Redis theo serving contract đã thống nhất.
- Checkpoint/replay, xử lý duplicate/out-of-order/late/future, freshness và metrics của các query.

**Không sở hữu**

- Sinh nhãn lịch sử, chia tập, huấn luyện model hoặc định nghĩa độc lập feature vector khác Người 1.
- API/UI hay nghiệp vụ quản lý tài khoản, bộ test và kích hoạt model.

**Bàn giao**

- Ví dụ schema và message của GPS đầu vào, matched/status event, prediction event và route statistics.
- Redis key/value, TTL/freshness semantics và hành vi khi không có ETA hợp lệ.
- Kết quả kiểm thử online feature parity với fixture của Người 1.
- Hướng dẫn chạy replay/simulator và bằng chứng phục hồi từ checkpoint/idempotent sink.

### Người 3 — Ứng dụng và tích hợp

**Phạm vi sở hữu**

- Spring Boot API, PostgreSQL, Redis client/store, auth/authorization và React UI.
- Tra cứu tuyến/trạm/arrival cho Bus user; màn hình Admin/Data Scientist.
- Nhập test set/model package, validation, auto-evaluation, comparison, activation/rollback.
- Kết nối API arrivals tới nguồn dự đoán trực tiếp đã thống nhất với Người 2.
- End-to-end tests, kiểm tra trạng thái stale/missing/error và tài liệu chạy toàn hệ thống.

**Không sở hữu**

- Tự tạo một pipeline feature/model khác batch hoặc stream.
- Tự chạy inference live lần thứ hai trong API nếu streaming đã là nguồn prediction chính; ONNX Runtime trong API chỉ dùng cho kiểm tra/evaluation/activation nếu đó là quyết định được nhóm chốt.

**Bàn giao**

- API, schema DB và UI hoạt động theo các contract đã thống nhất.
- Tích hợp được với gói model và test CSV từ Người 1.
- Arrivals endpoint dùng đúng serving data từ Người 2, có hành vi rõ khi dữ liệu cũ/mất.
- Kịch bản E2E từ GPS event tới hiển thị ETA.

## Phụ thuộc và cách gỡ chặn

| Hạng mục phụ thuộc | Chủ trì contract | Người cần contract | Quy tắc để không chặn việc bắt đầu |
|---|---|---|---|
| ID route/stop/direction, thứ tự stop, CRS/lat-lng | Dữ liệu seed hiện có là nguồn chuẩn; Người 1 và 2 xác nhận mapping | Người 1, 2, 3 | Dùng seed/repository hiện có làm nguồn ban đầu; không chờ Người 3 viết UI hay API. Mọi ID nguồn khác phải map tường minh sang ID chuẩn. |
| Feature vector và model input | Người 1 | Người 2, 3 | Người 1 công bố metadata + fixture trước khi Người 2 chốt inference. Người 2 có thể làm ingestion, Kafka, matcher và state trước; dùng model giả trong lúc chờ. |
| GPS event và matched state | Người 2 | Người 1, 3 | Người 2 công bố JSON mẫu sớm. Người 1 viết adapter đọc lịch sử theo cùng ngữ nghĩa; Người 3 mock payload để làm API/UI. |
| Model package/metadata/output unit | Người 1 | Người 2, 3 | Chốt ONNX package và đơn vị output trước khi kiểm thử inference tích hợp. Người 2/3 phát triển với artifact fixture trước. |
| Active model lookup/refresh | Người 3 sở hữu DB và trạng thái activation; Người 2 sở hữu cache/refresh trong stream | Người 2, 3 | Chốt shape của activation record và đường dẫn artifact; Người 2 bắt đầu với provider giả, Người 3 dùng model fixture. |
| Latest ETA serving path | Người 2 đề xuất event và Redis payload; Người 3 chốt API-facing contract | Người 2, 3 | Chốt một nguồn phục vụ API: Redis giữ trạng thái mới nhất; Kafka/HDFS giữ event/history. Không để API đọc một payload Redis chưa được stream ghi. |
| Evaluation test set | Người 1 xuất ứng viên; Người 3 sở hữu import và chọn bộ test hiện hành | Người 1, 3 | Tách validation dùng chọn model khỏi test set Admin dùng đánh giá. Người 3 làm import từ fixture trước; Người 1 không dùng evaluation test để fit/tune. |
| Feature parity batch/stream | Người 1 định nghĩa feature; Người 2 triển khai tính online | Người 1, 2 | So sánh vector trên cùng fixture và tolerance trước khi kết nối model thật. Stateless transform có thể dùng chung; rolling feature dùng adapter theo batch/stream nhưng cùng định nghĩa. |

### Hướng phụ thuộc

```text
Người 1: feature/model package ───────────────> Người 2: online inference
             └───────────────────────────────> Người 3: upload/evaluation

Người 2: Redis latest ETA + event contract ──> Người 3: arrivals API/UI
Người 3: active-model contract ──────────────> Người 2: model refresh

Người 1 <──── feature parity + ID mapping ───> Người 2
Người 1: test CSV ───────────────────────────> Người 3: Admin import
```

Người 1 và Người 2 **không cần chờ Người 3 để bắt đầu**. Họ dùng seed/reference hiện có, contract đầu vào và mock activation. Người 3 cũng bắt đầu độc lập bằng mock model package, Redis fixture và API contract. Phụ thuộc thực sự giữa Người 1 và Người 2 là feature/model contract; phần đó cần được chốt sớm, nhưng không chặn ingestion, cleaning, Kafka, simulator hoặc route matching.

## Các contract phải công bố trước khi tích hợp

Mỗi contract cần có file/schema mẫu, ít nhất một ví dụ thành công, một trường hợp lỗi, chủ sở hữu và version. Có thể đặt trong `docs/contracts/` hoặc ngay trong module tương ứng; tài liệu này không bắt buộc thêm cấu trúc thư mục mới.

### Contract A — Canonical reference IDs

**Người xác nhận:** Người 1 và Người 2 dựa trên seed hiện có; Người 3 xác nhận tương thích DB/API.

- `route_id`, `station_id`, `vehicle_id` ổn định và kiểu dữ liệu.
- `direction` encoding và thứ tự stop theo từng route/direction.
- `x` là longitude, `y` là latitude theo dữ liệu Kaggle hiện tại; khai báo CRS dùng cho phép đo mét.
- Quy tắc mapping route/vehicle nguồn ngoài sang canonical IDs; xử lý route không có geometry.

### Contract B — Training row và inference feature vector

**Người đề xuất:** Người 1. **Người kiểm tra online parity:** Người 2.

- Một mẫu tương ứng một GPS observation và một target stop; khóa định danh sample và thời điểm observation.
- Tên, thứ tự, dtype, đơn vị, encoding, null/default của từng feature đúng như `metadata.json`.
- Định nghĩa cửa sổ rolling, quy tắc late/missing fix và target stop eligibility.
- `target_travel_time` là label chỉ có trong batch, không phải feature inference.
- Ví dụ input/output fixture; tolerance để so sánh batch với stream.

### Contract C — Model package

**Người sở hữu:** Người 1. **Người tiêu thụ:** Người 2 và Người 3.

- Cấu trúc `.zip`, phiên bản schema metadata, tên thuật toán và model version.
- `model.onnx`, exact feature order/types, preprocessing thuộc model hay caller.
- Output definition/unit và conversion rule.
- Sample input/output ONNX; runtime compatibility; checksum/version dữ liệu cần thiết.

**Đơn vị mặc định theo repository hiện tại:** model label/output và prediction event dùng **phút**; `eta_ms` là thời điểm đến tuyệt đối theo milliseconds. Giữ thống nhất đơn vị này trong metadata, Kafka, Redis và API; chỉ chuyển sang giờ `HH:mm` ở lớp hiển thị. Nếu yêu cầu nghiệp vụ nguồn bắt buộc dùng giây, cả nhóm phải ghi nhận quyết định đổi contract trước khi triển khai, không đổi ngầm ở từng component.

### Contract D — GPS và prediction events

**Người sở hữu:** Người 2. **Người review:** Người 1 và Người 3.

- Raw GPS: vehicle, event time, ingest time, coordinates, speed/heading nếu có, source/event ID.
- Matched status: `matched`, `duplicate`, `outdated`, `future`, `off_route`, `unknown_vehicle`; quy tắc ảnh hưởng state.
- Prediction: vehicle/route/direction, model version, observation time, từng stop, `minutes` (remaining duration), `eta_ms` (absolute ETA), availability/status, event ID.
- Route statistics: window boundaries, route/direction, metric definitions, deduplication key.

### Contract E — Redis serving và API response

**Người sở hữu:** Người 3 chốt shape API/backend-store hiện có; Người 2 triển khai writer tương thích.

- Redis keys và payload chính xác, TTL/freshness, xóa hoặc đánh dấu dữ liệu hết hạn.
- Cách API lấy xe theo tuyến/chiều và dự đoán theo station; không yêu cầu frontend đọc Redis trực tiếp.
- API response cho hợp lệ, stale, không có prediction, vehicle không xác định và lỗi nguồn.
- Quy tắc một prediction gắn với một xe + một stop; không trộn ETA của các xe.

### Contract F — Model activation và evaluation dataset

**Người sở hữu:** Người 3; Người 1 cung cấp artifacts.

- DB record active model: version, artifact location/checksum, algorithm, trạng thái và thời điểm hiệu lực.
- Stream refresh cadence, load failure behavior, rollback behavior.
- CSV test schema/version/source; Admin import/activate dataset; evaluation result gắn với đúng test version.
- Train/validation/evaluation test tách biệt; upload hoặc evaluation không tự kích hoạt model.

## Thứ tự triển khai và mốc kiểm tra

| Mốc | Công việc song song | Đầu ra cần xem xét |
|---|---|---|
| **M0 — Chốt contract tối thiểu** | Người 1: feature/model draft. Người 2: event/Redis draft. Người 3: DB/API expectations và test import flow. | Canonical IDs, units, model input/output, serving source, test-set ownership. |
| **M1 — Có thể chạy độc lập** | Người 1: batch ingestion/cleaning/trips. Người 2: simulator/Kafka/archive/matcher với mock model. Người 3: UI/API/DB với fixtures. | Mỗi người chạy/test được module của mình không cần service chưa hoàn tất. |
| **M2 — Tích hợp ML-stream** | Người 1 xuất fixture và ONNX package. Người 2 tính feature online và dự đoán. | Feature parity test; event prediction đúng schema và unit. |
| **M3 — Tích hợp stream-app** | Người 2 ghi latest ETA vào Redis theo contract. Người 3 đọc qua API. | E2E: GPS fix → matched → prediction → Redis → arrivals API/UI. |
| **M4 — Nghiệm thu lifecycle** | Người 1 bàn giao test/package; Người 3 import, evaluate, activate; Người 2 nhận model active. | E2E upload → auto-evaluation → activation → stream refresh; stale/error/rollback tests. |

## Tiêu chí hoàn thành theo người

- **Người 1:** chạy lại được batch; có báo cáo dữ liệu bị loại; train/validation/test không lẫn; ONNX package đúng contract; có fixture và test.
- **Người 2:** replay xử lý đúng out-of-order/duplicate; state không lùi theo fix cũ; có checkpoint; prediction ghi đúng Kafka/HDFS/Redis; có parity test.
- **Người 3:** API/UI dùng đúng schema; phân quyền đúng; model/test import và evaluation có version; arrivals stale được biểu diễn an toàn; có E2E bằng dữ liệu fixture.
- **Cả nhóm:** một lệnh/kịch bản chạy demo xuyên suốt, hướng dẫn cấu hình, test tích hợp và log lỗi đủ để truy nguyên event từ GPS tới màn hình.

## Cân bằng khối lượng và phối hợp

Phân chia theo ba khối tương đương về trách nhiệm: Người 1 sở hữu batch và thí nghiệm ML; Người 2 sở hữu simulator, ba truy vấn stream và độ tin cậy; Người 3 sở hữu API, workflow quản trị và giao diện. Không chuyển cả phần “tích hợp” thành việc riêng của Người 3: mỗi người phải cung cấp contract, fixture, test và hỗ trợ tích hợp phần mình sở hữu.

Nếu một khối vượt tải, chuyển các hạng mục ít phụ thuộc theo thời điểm:

- Profile cảm biến và replay tooling có thể chuyển giữa Người 1/2, nhưng Người 2 vẫn sở hữu producer/Kafka.
- UI/visual polish có thể chuyển khỏi Người 3 sau khi API contract đã ổn định.
- Không tách định nghĩa feature khỏi Người 1 và implementation online parity khỏi Người 2; đây là một handoff cần kiểm thử cùng nhau.
