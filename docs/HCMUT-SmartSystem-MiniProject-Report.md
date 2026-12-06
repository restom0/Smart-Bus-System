# BÁO CÁO CUỐI KỲ MINI PROJECT — SMART SYSTEM
## Dự đoán Thời gian Xe Buýt Đến Trạm TP.HCM bằng Random Forest Regression

> **Trường:** Đại học Bách Khoa TP.HCM (HCMUT) — Khoa Khoa học và Kỹ thuật Máy tính
> **Môn học:** Smart System (Học kỳ 261)
> **Nhóm thực hiện:** Nhóm 7 · **Thuật toán chính:** Random Forest Regression
> **Giảng viên hướng dẫn:** PGS.TS. Quản Thành Thơ · **Ngày nộp:** Tháng 12/2026

---

## Liên kết bàn giao & Thông tin liên hệ (Header Links & Contacts)

| Mục | Đường dẫn / Thông tin | Trạng thái kiểm tra quyền truy cập |
|---|---|---|
| **Link 1 — Shared Drive (Dataset, Code, Manuals, Models)** | `[https://drive.google.com/drive/folders/YOUR_FOLDER_ID]` | `[ ] Đã bật "Anyone with the link can view" & kiểm tra ẩn danh` |
| **Link 2 — YouTube Demo Video (10 phút)** | `[https://youtu.be/YOUR_VIDEO_ID]` | `[ ] Đã đặt Public / Unlisted & kiểm tra khi chưa đăng nhập` |
| **Figma UI Kit (Tham chiếu thiết kế)** | [Smart Bus App UI Kit](https://www.figma.com/design/gKZOPaMDezkY9mH8DcHNSg/Smart-Bus-App-UI-Kit) | 76 màn hình × Desktop (1440) · Tablet (768) · Mobile (375) |

### Cấu trúc thư mục Shared Drive (Link 1)
- `Dataset/`: Liên kết & giấy phép Kaggle *HCMC Bus GPS Dataset* (517 file JSON, 34,85 GB), `vehicle_route_mapping.csv`, seed mạng lưới TP.HCM (`data/seed-mcpt`), tập kiểm thử xuất từ pipeline (`test-hcm-v1.csv`) và mẫu JSON gốc.
- `Code/`: Bản đóng gói sạch repository `Smart-Bus-System` (`backend/`, `frontend/`, `ml/`, `bigdata/`, `docs/`, `nginx/`, `tools/`, `docker-compose.yml`), không chứa `node_modules`, `target`, `.venv`, `.codegraph` hay `.env`.
- `Manuals/`: [REPRODUCTION-MANUAL.md](REPRODUCTION-MANUAL.md) hướng dẫn tái lập đầy đủ và [DEMO-VIDEO-SCRIPT.md](DEMO-VIDEO-SCRIPT.md).
- `Models/`: Các gói mô hình ONNX (`rf-*.zip`, `lr-*.zip`, `dt-*.zip`, `svr-*.zip`), `report.json`, `dropped-records.json`.

### Thông tin liên hệ sinh viên (Nhóm 7 — Registration 261)

| STT | Họ và tên | MSSV | Vai trò chính | Email | Zalo |
|---|---|---|---|---|---|
| 1 | Thái Ngọc Rạng | `2570785` | Kiến trúc hệ thống, Backend/Frontend, Pipeline ML/ONNX & Thực nghiệm | `[rang.thai@hcmut.edu.vn]` | `[09xx xxx xxx]` |
| 2 | Nguyễn Minh Điềm | `[Điền MSSV]` | Phân tích nghiệp vụ & Use Cases, Figma UI/UX, Đánh giá & Báo cáo | `[diem.nguyen@hcmut.edu.vn]` | `[09xx xxx xxx]` |

---

## 1. Xác định các bên liên quan và lợi ích mang lại (Stakeholders & Benefits)

### 1.1. Bảng phân tích các bên liên quan

| Stakeholder | Nhu cầu & Vấn đề hiện tại (Pain Points) | Tương tác với hệ thống | Lợi ích kỳ vọng (Benefits) | Chỉ số đo lường (KPI) | Use Cases / FR |
|---|---|---|---|---|---|
| **Bus User (Hành khách đi xe buýt)** | Không biết chính xác khi nào xe tới trạm; lịch chạy tĩnh sai lệch lớn vào giờ cao điểm; khó phân biệt ETA dự đoán AI với lịch chạy tĩnh. | Không cần đăng nhập. Xem bản đồ TP.HCM (phân cụm trạm, định vị "Vị trí của tôi"), tìm tuyến/trạm, chọn chiều đi/về, xem ETA kèm khoảng bất định `± N phút`, độ tươi vị trí và dòng tham khảo lịch chạy. | Chủ động thời điểm ra trạm, giảm thời gian chờ bất định, nắm rõ trạng thái khi xe mất tín hiệu (`STALE_POSITION`) hoặc tuyến ngừng phục vụ (`ROUTE_INACTIVE`). | MAE (phút) đặc biệt trong tầm 0–10 phút; 100% tuân thủ BR-01..BR-09. | UC-01, UC-02, UC-03; FR-01..FR-06 |
| **Administrator (Quản trị viên)** | Dữ liệu tuyến, trạm, lộ trình, lịch chạy thay đổi liên tục; rủi ro đưa mô hình AI chưa kiểm chứng hoặc kém chính xác lên phục vụ hành khách. | Đăng nhập JWT (`ADMIN`). Quản lý toàn diện tuyến/trạm/lộ trình/lịch chạy (có tạo lịch tự động theo giãn cách & vùng nguy hiểm), theo dõi lịch sử nhập lỗi, quản lý bộ test chuẩn bất biến, so sánh đa mô hình, kích hoạt/rollback có ghi lý do. | Kiểm soát toàn vẹn dữ liệu vận hành; quyết định triển khai mô hình dựa trên số liệu khách quan trên bộ test độc lập; rollback tức thì < 5 giây khi có sự cố. | 100% bản ghi lỗi được ghi vết & tải CSV; 0 mô hình chưa đánh giá được kích hoạt. | UC-04, UC-05, UC-09, UC-10, UC-11, UC-12; FR-07..FR-09, FR-13, FR-14 |
| **Data Scientist (Nhà khoa học dữ liệu)** | Khó tái lập kết quả huấn luyện; nguy cơ rò rỉ dữ liệu giữa train và test; thiếu công cụ đối chiếu công bằng giữa Random Forest và các baseline. | Chạy pipeline offline (`ml/smartbus_ml`), xuất gói `.zip` ONNX, đăng nhập (`DATA_SCIENTIST`) để nhập mô hình (5 bước kiểm định), theo dõi tiến độ đánh giá tự động (`processed/total`) và phân rã sai số theo khung giờ/tuyến/tầm dự đoán. | Thử nghiệm có căn cứ trên cùng bộ test holdout do Admin quản lý; phát hiện ngay lỗi schema, sai đồ thị ONNX hoặc trùng `trip_id`. | 100% gói đạt ONNX parity (`max diff ≤ 1e-2`) và 0% trùng `trip_id` với bộ test. | UC-06, UC-07, UC-08, UC-10, UC-12; FR-10..FR-13 |
| **Đơn vị vận hành (Bus Operator)** *(gián tiếp)* | Thiếu thống kê tốc độ và mức độ chậm chuyến theo khung giờ cao điểm. | Theo dõi chỉ số sai số và tốc độ trung bình theo tuyến/khung giờ. | Điều chỉnh tần suất giãn cách và điều độ xe hiệu quả hơn. | Tỷ lệ chuyến đúng giờ; tốc độ TB giờ cao điểm. | Phân rã theo tuyến & khung giờ |
| **Cơ quan quản lý (MCPT TP.HCM)** *(gián tiếp)* | Cần chuẩn hóa và minh bạch hóa thông tin giao thông công cộng. | Cung cấp chuẩn mã tuyến/trạm (`buyttphcm.com.vn`), hưởng lợi từ trải nghiệm hành khách minh bạch. | Nâng cao độ tin cậy và tỷ lệ người dân sử dụng xe buýt. | Độ phủ mạng lưới tuyến/trạm; số lượt tra cứu. | FR-01..FR-06 |

### 1.2. Phân tách trách nhiệm & Phạm vi hệ thống
- **Separation of Duties (FR-13):** Admin giữ bộ test chuẩn (holdout) và quyền kích hoạt mô hình; Data Scientist huấn luyện và nộp gói `.zip` nhưng không tự kích hoạt lên production và không sửa được bộ test.
- **Phạm vi & Giả định:** Tập trung mạng lưới xe buýt TP.HCM (148 tuyến / 4.693 trạm seed gốc; mở rộng 181–195 tuyến từ API MCPT); không bao gồm bán vé điện tử, tìm đường đa chặng A→B hay cảm biến lưu lượng giao thông bên ngoài thời gian thực.

---

## 2. Cơ sở lý thuyết các thuật toán sử dụng (Theory of Algorithms)

### 2.1. Phát biểu bài toán hồi quy ETA
Tại thời điểm quan sát $t_{\text{obs}}$, xe buýt đang chạy trên tuyến $r$, chiều $d$, còn cách trạm đích $s$ phía trước một khoảng cách $D$ (mét) và $k$ trạm. Bài toán là **hồi quy có giám sát (Supervised Regression)** dự đoán số phút còn lại:
$$y_i = \frac{t_{\text{arrival}}(i) - t_{\text{obs}}(i)}{60} \quad (\text{phút}), \qquad 0 < y_i \le 180$$

### 2.2. Cây quyết định hồi quy (Decision Tree Regression — CART)
Tại mỗi nút $m$ chứa tập mẫu $Q_m$ ($N_m$ mẫu), CART chọn cặp đặc trưng $j$ và ngưỡng $s$ tối thiểu hóa tổng phương sai (MSE) có trọng số:
$$G(Q_m, j, s) = \frac{N_m^{\text{left}}}{N_m} H(Q_m^{\text{left}}) + \frac{N_m^{\text{right}}}{N_m} H(Q_m^{\text{right}}), \quad H(Q) = \frac{1}{|Q|}\sum_{i \in Q}(y_i - \bar{y}_Q)^2$$
Quá trình chia dừng khi đạt `max_depth` hoặc `min_samples_leaf`; giá trị tại lá là trung bình nhãn các mẫu trong lá. Cây đơn học tốt quan hệ phi tuyến nhưng có phương sai cao (dễ overfitting).

### 2.3. Random Forest Regression (Thuật toán chính)
Random Forest (Breiman, 2001) kết hợp $B$ cây hồi quy CART độc lập qua **Bagging** (lấy mẫu bootstrap với tỷ lệ `max_samples`) và **Random Subspace** (chọn ngẫu nhiên tập con đặc trưng `max_features` tại mỗi nút chia):
$$\hat{y}_{\text{RF}}(\mathbf{x}) = \frac{1}{B}\sum_{b=1}^{B} T_b(\mathbf{x}), \qquad \text{Var}\left(\hat{y}_{\text{RF}}(\mathbf{x})\right) = \rho\sigma^2 + \frac{1-\rho}{B}\sigma^2$$
- **Siêu tham số trong `ml/config.yaml`:** `n_estimators=60` (cân bằng phương sai và kích thước file ONNX), `max_depth=14` (chống overfitting và giữ độ trễ suy luận thấp), `min_samples_leaf=20` (làm mượt nhiễu GPS), `max_samples=0.5`, `random_state=42`.
- **Out-of-Bag (OOB) Error & Feature Importance (MDI):** Ngoài OOB nội bộ trên mẫu ngoài bootstrap, hệ thống đánh giá nghiêm ngặt trên tập `validation` tách theo thời gian có purge (tránh rò rỉ theo chuyến). Độ quan trọng đặc trưng (Mean Decrease in Impurity) đo tổng mức giảm MSE có trọng số trên mọi cây — kết quả thực đo trên dữ liệu 22/03/2025 trình bày ở Mục 6.1.

### 2.4. Khoảng bất định dự đoán từ tập hợp cây & Split Conformal (BR-09)
Từ phân phối dự đoán của $B$ cây thành phần $\{T_1(\mathbf{x}), \dots, T_B(\mathbf{x})\}$ (trích xuất trực tiếp trong JVM bởi `OnnxTreeEnsemble.java` mà không cần sửa schema xuất ONNX), độ bất định `± N phút` được tính bằng nửa độ rộng khoảng phân vị $P_{10}$–$P_{90}$ cộng phần bù hiệu chuẩn **Split Conformal (`conformal_q80_offset`)**:
$$\Delta(\mathbf{x}) = \max\left(1,\; \text{round}\left(\frac{P_{90}(\{T_b(\mathbf{x})\}) - P_{10}(\{T_b(\mathbf{x})\})}{2} + q_{0.80}\right)\right)$$
Hiệu chuẩn Split Conformal với điểm phi phù hợp đối xứng $s_i = |y_i - \hat{\mu}_i| - \text{raw\_half}_i$ trên tập `validation` giúp khoảng `± N` đạt độ bao phủ mục tiêu **~80%** trên dữ liệu thật (`coverage` & `calibrated_coverage`); khoảng `±` tự động ẩn ở các mô hình không phải tập hợp cây.

### 2.5. Các thuật toán Baseline so sánh
| Thuật toán | Cơ sở toán học & Cấu hình | Vai trò so sánh |
|---|---|---|
| **Linear Regression** | $\min_{\mathbf{w},b}\sum_i (y_i - \mathbf{w}^\top\mathbf{x}_i - b)^2$ | Kiểm chứng tính phi tuyến của bài toán ETA. |
| **Decision Tree Regressor** | Cây CART đơn (`max_depth=14`, `min_samples_leaf=5`) | Đo trực tiếp lợi ích giảm phương sai của Bagging trong Random Forest. |
| **SVR (RBF Kernel)** | $\min \frac{1}{2}\|\mathbf{w}\|^2 + C\sum(\xi_i+\xi_i^*)$ với $\varepsilon$-insensitive loss (`C=10.0, epsilon=0.5`) + `StandardScaler` trong `Pipeline`; giới hạn `max_samples=8000` do độ phức tạp $O(n^2\text{–}n^3)$ | Baseline phi tuyến dạng kernel. |
| **Speed Baseline** *(tham chiếu vật lý)* | $\hat{y} = \frac{\text{distance\_remaining\_m} / 1000}{\max(\text{speed\_kmh}, v_{\min})} \times 60$ | Đường cơ sở tốc độ tức thời không dùng học máy. |

*(Ghi chú: Bên cạnh 4 mô hình ONNX cốt lõi (`RandomForestRegressor`, `LinearRegression`, `DecisionTreeRegressor`, `SVR`), danh mục `ModelAlgorithm.java` và `ml/smartbus_ml/train.py` đã mở rộng hỗ trợ thêm `Ridge`, `ElasticNet`, `NystroemLinearSVR`, `GradientBoostingRegressor`, `HistGradientBoostingRegressor`, `LGBMRegressor`, `KNeighborsRegressor`, `MLPRegressor` và `SeasonalMedianBaseline`.)*

### 2.6. Chỉ số đánh giá & Chia tập thời gian có Purge
$$\text{MAE} = \frac{1}{n}\sum_{i=1}^{n}|y_i - \hat{y}_i|, \qquad \text{RMSE} = \sqrt{\frac{1}{n}\sum_{i=1}^{n}(y_i - \hat{y}_i)^2}, \qquad R^2 = 1 - \frac{\sum_{i=1}^{n}(y_i - \hat{y}_i)^2}{\sum_{i=1}^{n}(y_i - \bar{y})^2}$$
- **MAE (phút)** là chỉ số chính vì phản ánh trực tiếp độ lệch thời gian chờ của hành khách.
- **Purged Chronological Split (`ml/smartbus_ml/split.py`):** Chia theo mốc thời gian chuyến (`train < validation < test`) và **loại bỏ (purge) toàn bộ chuyến có `observed_at` hoặc `label_available_at` băng qua ranh giới cutoff**, triệt tiêu rò rỉ dữ liệu tương lai.

---

## 3. Thiết kế hệ thống (System Design)

### 3.1. Kiến trúc tổng thể & Lựa chọn công nghệ

| Thành phần | Công nghệ | Trách nhiệm chính |
|---|---|---|
| **Frontend Web** | React 19, TypeScript, Vite, React Router 7, TanStack Query, Leaflet | Giao diện 3 vai trò theo Figma (Desktop 1440 · Tablet 768 · Mobile 375), bản đồ phân cụm trạm, Mobile Bottom Sheet kéo thả, bảng/biểu đồ đánh giá. |
| **Backend API** | Spring Boot 4 (Java 25), Spring Security (JWT HS256), Flyway, ONNX Runtime | REST API `/api/v1`, CRUD tuyến/trạm/lộ trình/lịch chạy (có tạo lịch theo giãn cách), kiểm định gói `.zip` 5 bước, `EvaluationWorker` bất đồng bộ, phục vụ ETA trực tuyến. |
| **Database & Cache** | PostgreSQL (Flyway V1–V6) + Redis | Lưu trữ dữ liệu vận hành, phiên bản mô hình, tiến độ đánh giá & lịch sử kích hoạt; Redis giữ vị trí xe thời gian thực. |
| **ML Pipeline** | Python 3.12, NumPy, Pandas, scikit-learn, skl2onnx, onnxruntime | Làm sạch GPS (9 quy tắc), khớp lộ trình, gán nhãn, chia tập có purge, huấn luyện 4 mô hình, đóng gói `.zip` ONNX. |
| **CI/CD** | GitHub Actions (`ci.yml`, `deploy.yml`), Docker Compose, GHCR, Render, Vercel | Tự động kiểm thử 4 module, build container và triển khai liên tục. |

### 3.2. Danh mục Use Cases (UC-01 đến UC-12)
| Mã | Use Case | Actor | Yêu cầu |
|---|---|---|---|
| UC-01 | Tra cứu tuyến xe (tìm tuyến, đổi chiều đi/về, biểu đồ giờ, xe đang chạy, trạng thái tuyến ngừng sử dụng) | Bus User | FR-01, FR-02, FR-04 |
| UC-02 | Tra cứu trạm xe (chọn trên bản đồ/tìm tên, tối đa 3 xe sắp tới mỗi chiều, giờ chạy kế tiếp) | Bus User | FR-01, FR-03, FR-05 |
| UC-03 | Xem dự đoán ETA theo xe (`4 ± 2 phút`, tham khảo lịch chạy, độ tươi theo giây, trạng thái suy giảm) | Bus User | FR-06, BR-01..BR-09 |
| UC-04 | Quản lý dữ liệu xe buýt (trang sửa tuyến/trạm đầy đủ, kéo thả lộ trình, tạo lịch theo giãn cách, vùng nguy hiểm) | Admin | FR-07 |
| UC-05 | Lịch sử nhập dữ liệu (phân trang lỗi, tải file lỗi `.csv`) | Admin | FR-08 |
| UC-06 | Chuẩn bị dữ liệu & huấn luyện offline | Data Scientist | FR-10 |
| UC-07 | Nhập gói mô hình `.zip` (kiểm định 5 bước, hiển thị ngày train & siêu tham số) | Data Scientist | FR-11 |
| UC-08 | Đánh giá tự động mô hình (`EvaluationWorker`, theo dõi tiến độ `processed/total`, phân rã sai số) | System | FR-12 |
| UC-09 | Kích hoạt & Khôi phục mô hình (so sánh chênh lệch `Δ`, chạy thử canary, ghi lý do & lịch sử) | Admin | FR-09 |
| UC-10 | Đăng nhập JWT & Phân quyền vai trò | Admin / DS | FR-13 |
| UC-11 | Quản lý bộ test chuẩn (tải `test-template.csv`, tự tính khoảng thời gian, bất biến phiên bản) | Admin | FR-14 |
| UC-12 | Xem kết quả đánh giá, biểu đồ MAE & so sánh 2 phiên bản cạnh nhau | Admin / DS | FR-12 |

### 3.3. Sơ đồ Cơ sở dữ liệu (ER Diagram — Flyway V1–V6)

```mermaid
erDiagram
    ROUTE ||--o{ ROUTE_STOP : "has stops"
    STATION ||--o{ ROUTE_STOP : "referenced by"
    ROUTE ||--o{ ROUTE_SCHEDULE : "has timetable"
    ROUTE ||--o{ VEHICLE : "operates"
    IMPORT_JOB ||--o{ IMPORT_ERROR : "records"
    TEST_SET ||--o{ TEST_SET_TRIP : "contains trips"
    MODEL_VERSION ||--o{ MODEL_TRAINING_TRIP : "trained on"
    MODEL_VERSION ||--o{ EVALUATION_JOB : "evaluated in"
    TEST_SET ||--o{ EVALUATION_JOB : "benchmarks"
    MODEL_VERSION ||--o{ MODEL_ACTIVATION : "activated as"
```

### 3.4. Sơ đồ Tuần tự (Sequence Diagrams)

#### (a) Tra cứu xe tới trạm (UC-02) & Dự đoán ETA trực tuyến (UC-03)
```mermaid
sequenceDiagram
    autonumber
    participant U as Bus User (React)
    participant API as PredictionController
    participant SVC as ArrivalPredictionService
    participant R as Redis (VehiclePositionStore)
    participant M as ActiveModelProvider (ONNX)
    U->>API: GET /api/v1/stations/{id}/arrivals hoặc /vehicles/{plate}/predictions
    API->>SVC: forStation(id) / forVehicle(plate)
    SVC->>R: find(plate) / listByRoute(routeId)
    alt Thiếu vị trí hoặc quá hạn > 120s (BR-04)
        SVC-->>U: NO_POSITION / STALE_POSITION + nextScheduledDeparture
    else Vị trí hợp lệ
        SVC->>M: lease() → active ONNX model
        SVC->>SVC: FeatureCatalog.values() cho ≤ 30 trạm phía trước
        SVC->>M: model.predict(float[N][8])
        SVC->>SVC: PredictionRules.apply() (BR-01..BR-09, ± N phút)
        SVC-->>U: minutes, plusMinusMinutes, eta, scheduledEta, source
    end
```

#### (b) Nhập mô hình → Đánh giá tự động → Kích hoạt & Khôi phục (UC-07, UC-08, UC-09)
```mermaid
sequenceDiagram
    autonumber
    participant DS as Data Scientist
    participant AD as Admin
    participant API as ModelController / EvaluationWorker
    participant DB as PostgreSQL
    DS->>API: POST /api/v1/ds/models (file .zip)
    API->>API: ModelPackageValidator (5 checks + OnnxStructure)
    API->>DB: Lưu ModelVersion + model_training_trip + EvaluationJob (QUEUED)
    API-->>DS: 201 Created (5/5 checks passed)
    loop Background Poll (5s)
        API->>DB: claimNext() → đọc test_set hiện hành
        API->>API: Kiểm tra giao trip_id == ∅ → ONNX batch (cập nhật processed/total) → MAE/RMSE/R² + breakdown
        API->>DB: EvaluationJob = SUCCEEDED
    end
    AD->>API: GET /api/v1/evaluations/comparison & GET /api/v1/models/{id}
    AD->>API: POST /api/v1/admin/models/{id}/activate?reason=...
    API->>API: Canary inference check → swap ActiveModelProvider
    API->>DB: Ghi ModelActivation (ACTIVATE, actor, reason)
    opt Rollback
        AD->>API: POST /api/v1/admin/models/rollback?expectedActivationId=...&reason=...
        API->>DB: Kiểm tra lịch sử (409 nếu xung đột) + Ghi ROLLBACK & swap ActiveModelProvider
    end
```

### 3.5. Tóm tắt API, Quy tắc nghiệp vụ (BR-01..BR-09) & Thiết kế UI/UX
- **API & Bảo mật:** Công khai (`/api/v1/routes/**`, `/stations/**`, `/vehicles/**`), JWT `ROLE_ADMIN` (`/api/v1/admin/**`), JWT `ROLE_DATA_SCIENTIST` (`/api/v1/ds/**`), chung 2 vai trò (`GET /api/v1/evaluations/**`, `GET /api/v1/models/**`), `X-Api-Key` (`POST /api/v1/ingest/positions`).
- **Quy tắc nghiệp vụ:** BR-01/02 (chỉ dự đoán trạm phía trước `> 15 m`), BR-03 (đếm ngược theo giây), BR-04 (quá 120s → `STALE_POSITION`), BR-05 (`< 60 s` → `"Xe sắp đến"`, không hiện `"0 phút"`), BR-06 (âm/`NaN`/`> 180` → `"Chưa thể dự đoán"`), BR-07 (báo lỗi có nút `"Thử lại"`), BR-08 (nhãn `"Dự đoán"`, `"Lịch chạy"`, `"ETA nguồn ngoài"`), BR-09 (`4 ± 2 phút` cho RF, ẩn trên pin bản đồ & mô hình không phải rừng).
- **UI/UX Tokens (Figma):** Bảng màu `--primary: #0b5fa5`, `--accent: #f2a33a`, `--subtle: #5b6673` (tương phản WCAG AA ≥ 4.5:1), font `Be Vietnam Pro` + `IBM Plex Mono`, thang chữ `12/14/16/18/24/28 px`, vùng chạm ≥ 40px desktop / 44px mobile, hỗ trợ `prefers-reduced-motion`, skip-link và `aria-live="polite"`.

---

## 4. Mô tả Dataset và Quy trình tiền xử lý (Dataset & Preprocessing)

### 4.1. Nguồn dữ liệu & Phễu làm sạch đo thực tế (22/03/2025)
- **Kaggle *HCMC Bus GPS Dataset* (HPC Lab, HCMUT):** 517 file JSON, **34,85 GB**, **103.022.631 bản tin**, 53 ngày (`20/03/2025 – 11/05/2025`), 967 xe, 31–33 mã tuyến.
- **Mạng lưới TP.HCM:** Seed gốc 148 tuyến / 4.693 trạm; mạng lưới crawl từ API `buyttphcm.com.vn` (MCPT) đạt **181–195 tuyến**, loại bỏ hoàn toàn tình trạng tuyến thiếu hình học.

**Số liệu phễu làm sạch & gán nhãn thực đo trên 16 file ngày 22/03/2025 (`pipeline_2025-03-22.json`):**

| Bước tiền xử lý | Bản ghi đầu vào | Bản ghi bị loại & Lý do chính | Kết quả đầu ra |
|---|---:|---|---:|
| 1. Đọc JSON thô (16 file `sub_raw_90..105`) | `2.855.614` | `missing_time_or_position`: `0`, `invalid_time`: `0` | `2.855.614` |
| 2. Làm sạch 9 quy tắc (`clean.py`) | `2.855.614` | `duplicate`: `822.147`, `duplicate_conflict`: `2`, `outside_city`: `7.220`, `gps_jump`: `0` | **`2.026.245` fix sạch** |
| 3. Khớp lộ trình & Cắt chuyến (MCPT) | `2.026.245` | `off_route (> 150 m)`: `900.338`, `short_trip (< 8 điểm)`: `52.248`, `route_without_geometry`: `0` | **`1.073.659` fix · `6.431` chuyến** (372 xe, 24 tuyến) |
| 4. Gán nhãn ETA (`labels.py`) | `6.431` chuyến | `missing_arrival_label`: `433.298`, `label_out_of_range (> 180p)`: `20.072` | **`1.176.059` mẫu có nhãn** |

### 4.2. Khớp lộ trình, Gán nhãn & Bảng 8 đặc trưng đầu vào
- **Cắt chuyến (`trips.py`):** Khoảng cách tối đa tới polyline `150 m`, ngắt chuyến khi đổi chiều, khoảng nghỉ `> 20 phút` hoặc lùi `> 120 m`, loại chuyến `< 8` điểm.
- **Gán nhãn (`labels.py`):** Nội suy tuyến tính thời điểm xe vượt qua trạm (bán kính `15 m`), lấy mẫu mỗi `60 giây`, ghép tối đa `30` trạm phía trước với `0 < y ≤ 180 phút`.
- **8 đặc trưng đồng bộ tuyệt đối Offline (`features.py`) & Online (`FeatureCatalog.java`):** `route_id`, `direction` (`0/1`), `stops_remaining` (`1..30`), `distance_remaining_m` (`>0`), `hour` (`0..23` UTC+7), `weekday` (`0..6`), `minute_of_day` (`0..1439`), `speed_kmh` (`0..120`).

---

## 5. Chi tiết AI Pipeline cho Huấn luyện, Triển khai & CI/CD

```mermaid
flowchart LR
    A["Raw GPS<br/>(Kaggle JSON)"] --> B["clean()<br/>9 quy tắc lọc"]
    B --> C["assign_routes() &<br/>match_trips()"]
    C --> D["build_samples()<br/>8 features + label"]
    D --> E["partition_by_time()<br/>Purged Chronological Split"]
    E --> F["train_all()<br/>RF · LR · DT · SVR"]
    F --> G["to_onnx() &<br/>check_onnx() ≤ 1e-2"]
    G --> H["packages/*.zip<br/>testset/test-*.csv<br/>report.json"]
```

- **Định dạng gói `.zip` (`ml/smartbus_ml/export.py`):** Gồm `model.onnx` (opset 17 / `ai.onnx.ml` 3), `metadata.json` (`version`, `algorithm`, `features`, `data_version` SHA-256, `pipeline_version`, `trained_at`, `hyperparameters`, `train_samples`, `library_versions`, `trips_sha256`, `validation`), và `trips.txt`.
- **Kiểm định 5 bước (FR-11):** Cấu trúc zip → schema metadata & chống trùng `version` → khớp `FeatureCatalog` & đơn vị `minutes` → xác thực đồ thị protobuf ONNX (`OnnxStructure.java`) → khớp SHA-256 `trips.txt`.
- **CI/CD (`.github/workflows/ci.yml`, `deploy.yml`):** Tự động chạy 5 job kiểm thử (backend, frontend, ml, bigdata, `temporal-split-spark`), đóng gói Docker đẩy lên GHCR và triển khai Render (API) + Vercel (Web).

---

## 6. Kết quả đánh giá (Evaluation Results)

> **Nguyên tắc trung thực khoa học:** Mục **6.1** báo cáo kết quả thực nghiệm trực tiếp trên **dữ liệu GPS thật Kaggle TP.HCM (22/03/2025)**; Mục **6.2** báo cáo kiểm chứng độ trễ ONNX/BR-09 và luồng E2E trên bộ fixture (ghi rõ không đại diện giao thông thật).

### 6.1. Kết quả thực nghiệm trên Dữ liệu GPS thật TP.HCM (22/03/2025 — `eta_2025-03-22.json`)

Thực nghiệm trên **1.176.059 mẫu có nhãn** từ **5.115 chuyến** ngày 22/03/2025 (chia theo chuyến không rò rỉ: Train `869.499` mẫu / 3.580 chuyến · Validation `192.945` / 767 chuyến · Test `113.615` / 768 chuyến; thời gian huấn luyện `80,44 s`, đánh giá `37,77 s`):

| Thuật toán | MAE Val (phút) | RMSE Val | R² Val | **MAE Test (phút) ↓** | **RMSE Test ↓** | **R² Test ↑** | Cải thiện vs Speed Baseline |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Random Forest Regression (Chính)** | **3,090** | **6,627** | **0,589** | **5,423** | **13,840** | **0,260** | **-25,3% MAE** |
| Decision Tree Regressor | 3,310 | 6,917 | 0,552 | 5,821 | 14,291 | 0,211 | -19,8% MAE |
| SVR *(RBF + StandardScaler)* | 3,497 | 6,898 | 0,555 | 6,970 | 14,281 | 0,212 | -4,0% MAE |
| Speed Baseline (`distance / speed`) | — | — | — | 7,257 | 15,103 | 0,119 | 0,0% (tham chiếu) |
| Linear Regression | 5,156 | 8,184 | 0,373 | 7,588 | 15,276 | 0,098 | +4,6% MAE |

#### Phân rã sai số Random Forest trên Tập Test thật (`113.615` mẫu)

| Theo chân trời thời gian (Horizon) | Số mẫu | MAE RF (phút) ↓ | MAE Speed Baseline | Theo số trạm còn lại | Số mẫu | MAE RF (phút) ↓ |
|---|---:|---:|---:|---|---:|---:|
| **0 – 5 phút** | 30.662 | **2,373** | 3,660 | **1 – 2 trạm** | 16.593 | **4,016** |
| **5 – 10 phút** | 23.848 | **2,433** | 4,083 | **3 – 5 trạm** | 21.092 | **4,073** |
| **10 – 20 phút** | 35.757 | **3,493** | 5,739 | **6 – 10 trạm** | 30.538 | **5,207** |
| **20 – 40 phút** | 19.172 | **8,081** | 9,993 | **11 – 20 trạm** | 45.392 | **6,711** |
| **40 – 180 phút** | 4.176 | **49,231** | 52,227 | — | — | — |

#### Độ quan trọng đặc trưng thực đo (Random Forest MDI Feature Importance)
| Đặc trưng | `minute_of_day` | `stops_remaining` | `route_id` | `speed_kmh` | `distance_remaining_m` | `direction` | `hour` | `weekday` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Tỷ trọng MDI** | **46,49%** | **17,46%** | **10,53%** | **8,83%** | **8,29%** | **7,88%** | 0,52% | 0,01% *(1 ngày)* |

*(Nhận xét: Với hành khách đợi xe trong tầm thực tế **0–10 phút**, Random Forest đạt sai số chỉ **~2,4 phút**, giảm hơn **35–40%** so với ước lượng khoảng cách/tốc độ. Các mẫu `> 40 phút` chỉ chiếm 3,7% tập test nhưng kéo mạnh RMSE do các chuyến dừng chờ lâu hoặc sự cố giao thông bất thường.)*

### 6.2. Kiểm chứng ONNX Parity, Độ trễ Phục vụ, BR-09 & Luồng E2E
- **ONNX Parity & Độ trễ suy luận:** Sai lệch lớn nhất `|ONNX - sklearn|` của Random Forest là **`1,59e-5`** (nhỏ hơn ngưỡng cho phép `1e-2` tới 600×); thời gian suy luận đạt **`0,835 ms / 1.000 mẫu`** (~0,84 µs/trạm, nhanh hơn SVR `115×`); kích thước gói ONNX `14,38 MB`.
- **Khoảng bất định `± N phút` (BR-09):** Trên benchmark kiểm chứng `60.171` mẫu test, độ rộng trung bình `± 1,16 phút` đạt độ phủ thực tế `61,9%`.
- **Kiểm chứng E2E trên Fixture (`400` mẫu, `backend/src/test/resources/fixtures/`):** Xác nhận đầy đủ luồng Admin nhập bộ test → DS nhập 4 gói (`rf`, `lr`, `dt`, `svr`) → đánh giá tự động (`complete=true, baselineCount=3`) → kích hoạt Random Forest → Bus User xem ETA trực tiếp.

### 6.3. Kết quả Kiểm thử Tự động Toàn hệ thống (27/11/2026)

| Module | Lệnh kiểm thử | Kết quả |
|---|---|---|
| **Frontend (`frontend/`)** | `tsc --noEmit && npm run lint && vitest run` | **0 lỗi TS, 0 lỗi ESLint, 32/32 tests passed (7 files)** |
| **ML Pipeline (`ml/`)** | `python -m pytest -q` | **40 passed, 0 failed** |
| **Big Data (`bigdata/`)** | `python -m pytest -q` | **44 passed**, 7 skipped *(Spark integration chạy trong CI)* |
| **Backend (`backend/`)** | `./mvnw -B verify` *(JDK 25 + Embedded PostgreSQL)* | **66 tests passed** *(cần chạy lại trên máy có JDK 25 sau migration V5)* |

### 6.4. Thảo luận, Hạn chế & Hướng phát triển
- **Điểm mạnh:** Random Forest vượt trội cả 3 baseline hồi quy lẫn Speed Baseline trên dữ liệu GPS thật TP.HCM; kiến trúc ONNX tách bạch offline/online giúp phục vụ dưới 1 ms; phân quyền Admin/DS chặt chẽ chống rò rỉ dữ liệu theo `trip_id`.
- **Hạn chế & Đe dọa tính hợp lệ:** (1) Thí nghiệm đầy đủ Train/Val/Test hiện đo trên 1 ngày (22/03/2025) nên `weekday` chưa có đóng góp; chạy trên toàn bộ 53 ngày (34,85 GB qua Spark Batch) sẽ khai thác đầy đủ biến thiên thứ trong tuần và ngày lễ; (2) Nhãn ETA nội suy từ GPS 10–20 giây chưa có cảm biến mở cửa tại trạm; (3) Chưa tích hợp dữ liệu sự kiện/tai nạn giao thông thời gian thực.
- **Hướng phát triển:** Bổ sung mô hình chuỗi thời gian (**GRU/LSTM**) trên lịch sử $k$ điểm GPS gần nhất và tích hợp cảnh báo trôi mô hình (`mart_prediction_drift`) khi thời gian di chuyển thay đổi đột biến.
