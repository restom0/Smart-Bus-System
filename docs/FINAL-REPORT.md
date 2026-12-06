# BÁO CÁO CUỐI KỲ MINI PROJECT — SMART BUS ARRIVAL PREDICTION

> **Môn học:** Smart System (Học kỳ 261) · **Trường:** Đại học Bách Khoa TP.HCM (HCMUT)
> **Nhóm thực hiện:** Nhóm 7 · **Thuật toán chính:** Random Forest Regression
> **Giảng viên hướng dẫn:** PGS.TS. Quản Thành Thơ & PGS.TS. Thoại Nam · **Ngày nộp:** Tháng 12/2026

---

## Liên kết bàn giao & Thông tin liên hệ (Header Links & Contacts)

| Mục | Đường dẫn / Thông tin | Trạng thái kiểm tra quyền truy cập |
|---|---|---|
| **Link 1 — Shared Drive (Dataset, Code, Manuals)** | `[https://drive.google.com/drive/folders/YOUR_FOLDER_ID]` | `[ ] Đã bật "Anyone with the link can view" & kiểm tra ẩn danh` |
| **Link 2 — YouTube Demo Video (10 phút)** | `[https://youtu.be/YOUR_VIDEO_ID]` | `[ ] Đã đặt Public / Unlisted & kiểm tra khi chưa đăng nhập` |
| **Figma UI Kit (Tham chiếu thiết kế)** | [Smart Bus App UI Kit](https://www.figma.com/design/gKZOPaMDezkY9mH8DcHNSg/Smart-Bus-App-UI-Kit) | 76 màn hình × 3 kích thước (Desktop 1440 · Tablet 834 · Mobile 390) |

### Cấu trúc thư mục Shared Drive (Link 1)

- `Dataset/`: Liên kết & giấy phép Kaggle *HCMC Bus GPS Dataset*, `vehicle_route_mapping.csv`, dữ liệu seed tuyến/trạm TP.HCM (`routes`, `stations`, `route_stops`, `schedules`), tập kiểm thử xuất từ pipeline (`test-hcm-v1.csv`) và mẫu JSON gốc.
- `Code/`: Bản đóng gói toàn bộ mã nguồn repository (`backend/`, `frontend/`, `ml/`, `bigdata/`, `docs/`, `nginx/`, `tools/`, `docker-compose.yml`), không chứa `node_modules`, `target`, `.venv`, `.env` hay khóa bí mật.
- `Manuals/`: Tài liệu hướng dẫn tái lập `REPRODUCTION-MANUAL.md` (PDF/Markdown) đã kiểm chứng chạy trên môi trường sạch.
- `Models/` *(bổ sung)*: Các gói mô hình đã huấn luyện (`rf-*.zip`, `lr-*.zip`, `dt-*.zip`, `svr-*.zip`), `report.json`, `dropped-records.json`.

### Thông tin liên hệ sinh viên (Student Contacts)

| STT | Họ và tên | MSSV | Vai trò chính | Email | Zalo |
|---|---|---|---|---|---|
| 1 | Thái Ngọc Rạng | `2570785` | Kiến trúc hệ thống, Backend/Frontend, Pipeline ML/Big Data | `[rang.thai@hcmut.edu.vn]` | `[09xx xxx xxx]` |
| 2 | Nguyễn Minh Điềm | `[Điền MSSV]` | Phân tích nghiệp vụ, Figma UI/UX, Đánh giá & Báo cáo | `[diem.nguyen@hcmut.edu.vn]` | `[09xx xxx xxx]` |

---

## 1. Xác định các bên liên quan và lợi ích mang lại (Stakeholders & Benefits)

### 1.1. Bảng phân tích các bên liên quan

| Stakeholder | Nhu cầu & Vấn đề hiện tại (Pain Points) | Tương tác với hệ thống | Lợi ích kỳ vọng (Benefits) | Chỉ số đo lường lợi ích (KPI) | Use Cases / FR liên quan |
|---|---|---|---|---|---|
| **Bus User (Hành khách đi xe buýt)** | Không biết chính xác khi nào xe tới trạm; lịch chạy tĩnh thường lệch thực tế do ùn tắc; khó phân biệt dữ liệu dự đoán AI với lịch chạy tĩnh. | Không cần đăng nhập. Xem bản đồ TP.HCM, tìm tuyến/trạm, chọn chiều đi/về, xem ETA dự đoán kèm khoảng sai số (`± N phút`) và độ tươi vị trí xe. | Chủ động thời điểm ra trạm, giảm thời gian chờ đợi bất định, nắm rõ trạng thái khi xe mất tín hiệu hoặc quá cũ. | Thời gian chờ giảm; độ chính xác ETA (MAE tính bằng phút); tỷ lệ hiển thị đúng trạng thái suy giảm (BR-04..BR-06). | UC-01, UC-02, UC-03; FR-01..FR-06 |
| **Administrator (Quản trị viên hệ thống)** | Dữ liệu tuyến, trạm, lịch chạy thay đổi thường xuyên; rủi ro đưa mô hình AI chưa kiểm chứng hoặc kém chính xác lên phục vụ người dùng. | Đăng nhập JWT (vai trò `ADMIN`). Quản lý tuyến/trạm/lộ trình/lịch chạy; xem lịch sử nhập lỗi; quản lý bộ test chuẩn; so sánh & kích hoạt/khôi phục phiên bản mô hình. | Kiểm soát toàn vẹn dữ liệu vận hành; có quy trình kiểm duyệt mô hình dựa trên số liệu khách quan trên bộ test độc lập; khôi phục (rollback) tức thì khi có sự cố. | 100% lỗi nhập liệu được ghi vết; 0 mô hình chưa đánh giá được kích hoạt; thời gian rollback < 5 giây. | UC-04, UC-05, UC-09, UC-10, UC-11, UC-12; FR-07..FR-09, FR-13, FR-14 |
| **Data Scientist (Nhà khoa học dữ liệu)** | Khó tái lập kết quả huấn luyện; nguy cơ rò rỉ dữ liệu giữa train và test; thiếu công cụ so sánh nhất quán giữa Random Forest và các baseline. | Chạy pipeline offline (Python/Spark), xuất gói `.zip` chuẩn ONNX, đăng nhập (vai trò `DATA_SCIENTIST`) để nhập mô hình và xem kết quả đánh giá tự động. | Đánh giá công bằng nhiều thuật toán trên cùng bộ test chuẩn do Admin giữ; phát hiện ngay lỗi schema/trùng chuyến trước khi triển khai. | 100% gói mô hình kiểm tra parity ONNX (`max diff ≤ 1e-2`) và không trùng `trip_id` với tập test. | UC-06, UC-07, UC-08, UC-10, UC-12; FR-10..FR-13 |
| **Đơn vị vận hành xe buýt (Bus Operator)** *(bên liên quan gián tiếp)* | Khó theo dõi độ đúng giờ theo tuyến và khung giờ cao điểm. | Sử dụng số liệu phân tích độ trễ và thống kê tốc độ theo tuyến từ hệ thống. | Cải thiện điều độ, phân bổ tần suất xe vào giờ cao điểm. | Tỷ lệ chuyến đúng giờ; tốc độ trung bình theo khung giờ. | Thống kê tuyến (`bus.route.stats`) |
| **Cơ quan quản lý giao thông (MCPT TP.HCM)** *(bên liên quan gián tiếp)* | Cần nâng cao chất lượng dịch vụ vận tải công cộng để khuyến khích người dân sử dụng xe buýt. | Cung cấp chuẩn mã tuyến/trạm (`buyttphcm.com.vn`), hưởng lợi từ hệ thống minh bạch hóa thông tin hành khách. | Tăng mức độ tin cậy và tỷ lệ người dân chuyển sang giao thông công cộng. | Mức độ hài lòng hành khách; số lượt tra cứu thành công. | FR-01..FR-06 |

### 1.2. Phân tách trách nhiệm và phạm vi hệ thống

- **Tách biệt quyền hạn (FR-13):** Admin quản lý dữ liệu vận hành, bộ test chuẩn (holdout) và quyền kích hoạt mô hình; Data Scientist huấn luyện và nộp gói mô hình nhưng không tự ý kích hoạt lên production. Cơ chế kiểm tra chéo (separation of duties) ngăn chặn việc gian lận đánh giá hoặc đưa mô hình lỗi phục vụ hành khách.
- **Phạm vi và giả định:** Hệ thống tập trung vào mạng lưới xe buýt TP.HCM (148 tuyến, 4.693 trạm); không bao gồm bán vé điện tử, định tuyến đa chặng A→B hay cảm biến lưu lượng giao thông bên ngoài thời gian thực.

---

## 2. Cơ sở lý thuyết các thuật toán sử dụng (Theory of Algorithms)

### 2.1. Phát biểu bài toán hồi quy ETA

Tại thời điểm quan sát $t_{\text{obs}}$, một xe buýt đang di chuyển trên tuyến $r$, chiều $d$, còn cách trạm đích $s$ phía trước một quãng đường $D$ (mét) và $k$ trạm. Bài toán dự đoán thời gian xe đến (ETA — Estimated Time of Arrival) được phát biểu là **bài toán hồi quy có giám sát (Supervised Regression)**:

$$y_i = \frac{t_{\text{arrival}}(i) - t_{\text{obs}}(i)}{60} \quad (\text{đơn vị: phút})$$

Mục tiêu là học hàm ánh xạ $f: \mathbb{R}^p \rightarrow \mathbb{R}_{\ge 0}$ dự đoán $\hat{y}_i = f(\mathbf{x}_i)$ sao cho sai số giữa $\hat{y}_i$ và $y_i$ nhỏ nhất trên các chuyến xe tương lai chưa từng thấy trong tập huấn luyện.

### 2.2. Cây quyết định hồi quy (Decision Tree Regression — CART)

Một cây hồi quy phân hoạch không gian đặc trưng thành các vùng rời nhau $R_1, R_2, \dots, R_M$. Tại mỗi nút $m$ chứa tập mẫu $Q_m$ ($N_m$ mẫu), thuật toán tìm cặp đặc trưng $j$ và ngưỡng $s$ tối thiểu hóa tổng phương sai (Mean Squared Error — MSE) có trọng số của hai nút con $Q_m^{\text{left}}(j,s)$ và $Q_m^{\text{right}}(j,s)$:

$$G(Q_m, j, s) = \frac{N_m^{\text{left}}}{N_m} H(Q_m^{\text{left}}) + \frac{N_m^{\text{right}}}{N_m} H(Q_m^{\text{right}}), \quad H(Q) = \frac{1}{|Q|} \sum_{i \in Q} (y_i - \bar{y}_Q)^2$$

Quá trình chia dừng khi đạt độ sâu tối đa (`max_depth`) hoặc số mẫu tối thiểu tại lá (`min_samples_leaf`). Giá trị dự đoán tại lá $R_m$ là trung bình nhãn các mẫu huấn luyện trong lá: $\hat{y}_{R_m} = \frac{1}{|Q_m|}\sum_{i \in Q_m} y_i$. Cây đơn dễ học quan hệ phi tuyến nhưng có **phương sai cao (high variance / overfitting)**.

### 2.3. Random Forest Regression (Thuật toán chính)

**Random Forest Regression** (Breiman, 2001) kết hợp $B$ cây hồi quy độc lập thông qua **Bagging (Bootstrap Aggregating)** và **chọn ngẫu nhiên tập con đặc trưng (Random Subspace)**:

1. Với mỗi cây $b = 1, \dots, B$: rút một mẫu bootstrap $\mathcal{D}_b$ có hoàn lại từ tập huấn luyện (với tỷ lệ `max_samples` để kiểm soát bộ nhớ và đa dạng hóa cây).
2. Khi chia nút trên cây $b$, chỉ xét một tập con ngẫu nhiên các đặc trưng (kiểm soát bởi `max_features`), làm giảm tương quan $\rho$ giữa các cây.
3. Dự đoán cuối cùng là trung bình cộng của toàn bộ $B$ cây:

$$\hat{y}_{\text{RF}}(\mathbf{x}) = \frac{1}{B} \sum_{b=1}^{B} T_b(\mathbf{x})$$

**Phân tích Bias–Variance:** Nếu mỗi cây có phương sai $\sigma^2$ và hệ số tương quan đôi giữa các cây là $\rho$, phương sai của tổ hợp giảm xuống còn:

$$\text{Var}\left(\hat{y}_{\text{RF}}(\mathbf{x})\right) = \rho \sigma^2 + \frac{1 - \rho}{B} \sigma^2$$

Khi tăng $B$ (`n_estimators`), thành phần thứ hai tiến về 0 trong khi độ lệch (bias) hầu như không tăng, giúp Random Forest ổn định hơn nhiều so với cây đơn khi xử lý quan hệ phi tuyến giữa khoảng cách còn lại, khung giờ cao điểm và vận tốc thực tế.

**Vai trò các siêu tham số chính trong `ml/config.yaml`:**
- `n_estimators` (60): Số lượng cây — cân bằng giữa độ ổn định dự đoán và kích thước tệp ONNX phục vụ trực tuyến.
- `max_depth` (14): Giới hạn độ sâu mỗi cây để chống overfitting và giữ độ trễ suy luận thấp.
- `min_samples_leaf` (20): Số mẫu tối thiểu mỗi lá, làm mượt nhiễu GPS.
- `max_samples` (0.5): Tỷ lệ lấy mẫu bootstrap cho từng cây, giảm tương quan giữa các cây và tăng tốc huấn luyện.

**Out-of-Bag (OOB) Error & Feature Importance:**
- *Out-of-Bag (OOB) Error:* Vì mỗi cây $T_b$ được huấn luyện trên mẫu bootstrap $\mathcal{D}_b$ (bỏ lại khoảng $36{,}8\%$ mẫu khi lấy mẫu đầy đủ hoặc $1 - \text{max\_samples}$), mỗi quan sát $\mathbf{x}_i$ có thể được đánh giá nội bộ bằng trung bình các cây không chứa nó. Trong hệ thống này, ngoài OOB nội bộ của cây, ta đánh giá trực tiếp trên tập `validation` tách theo thời gian có purge (tránh rò rỉ theo chuyến mà OOB ngẫu nhiên theo dòng không loại bỏ được).
- *Feature Importance (MDI — Mean Decrease in Impurity):* Độ quan trọng của đặc trưng $j$ được tính bằng tổng mức giảm phương sai (MSE) có trọng số tại mọi nút chia sử dụng đặc trưng $j$, lấy trung bình trên toàn bộ $B$ cây. Trong bài toán ETA, hai đặc trưng chi phối mạnh nhất là `distance_remaining_m` và `stops_remaining`, tiếp theo là `speed_kmh` và nhóm đặc trưng thời gian (`hour`, `minute_of_day`, `weekday`).

### 2.4. Khoảng bất định dự đoán từ tập hợp cây (BR-09)

Khác với các mô hình chỉ trả một giá trị điểm, Random Forest cung cấp phân phối dự đoán $\{T_1(\mathbf{x}), \dots, T_B(\mathbf{x})\}$ từ các cây thành phần. Theo quy tắc nghiệp vụ **BR-09**, độ bất định `± N phút` được xác định từ nửa độ rộng khoảng phân vị $P_{10}$–$P_{90}$:

$$\Delta(\mathbf{x}) = \max\left(1,\; \text{round}\left(\frac{P_{90}(\{T_b(\mathbf{x})\}) - P_{10}(\{T_b(\mathbf{x})\})}{2}\right)\right)$$

Giá trị này được đánh giá định lượng qua **tỷ lệ bao phủ (coverage)** — phần trăm mẫu thực tế rơi vào khoảng $[\hat{y} - \Delta, \hat{y} + \Delta]$ — và độ rộng trung bình `avg_plus_minus_min`.

### 2.5. Các thuật toán Baseline so sánh

Để chứng minh hiệu quả của Random Forest một cách khách quan (FR-12), hệ thống huấn luyện và đánh giá 3 baseline hồi quy trên cùng tập đặc trưng và cùng bộ test:

| Thuật toán | Mô tả lý thuyết | Tiền xử lý riêng | Vai trò so sánh |
|---|---|---|---|
| **Linear Regression** | Tối thiểu hóa tổng bình phương sai số $\min_{\mathbf{w}, b} \sum_i (y_i - \mathbf{w}^\top \mathbf{x}_i - b)^2$ | Không bắt buộc | Baseline tuyến tính; kiểm tra xem quan hệ ETA có thực sự phi tuyến hay không. |
| **Decision Tree Regressor** | Một cây CART đơn (`max_depth=14`, `min_samples_leaf=5`) | Không cần chuẩn hóa | Baseline một cây; đo trực tiếp lợi ích giảm phương sai của Random Forest. |
| **Support Vector Regression (SVR)** | Tìm hàm $f(\mathbf{x})$ tối thiểu hóa $\frac{1}{2}\|\mathbf{w}\|^2 + C\sum_i (\xi_i + \xi_i^*)$ với hàm mất mát $\varepsilon$-insensitive (`C=10.0`, `epsilon=0.5`, kernel RBF) | `StandardScaler` fit trên train trong `Pipeline` | Baseline phi tuyến dựa trên kernel. Do độ phức tạp $O(n^2\text{–}n^3)$, SVR được giới hạn `max_samples=8000` (công bố minh bạch trong báo cáo). |

*(Ghi chú: Văn bản đặc tả ban đầu có đề cập ý tưởng BayesianRidge, tuy nhiên hợp đồng hệ thống cuối cùng theo Word `Nhóm-7-Stakeholders-Requirements-Use-cases.docx` và backend `ModelAlgorithm.java` chốt 4 thuật toán hồi quy: `RandomForestRegressor`, `LinearRegression`, `DecisionTreeRegressor`, `SVR` — đảm bảo đủ 1 mô hình chính + 3 baseline độc lập).*

### 2.6. Chỉ số đánh giá và chiến lược chia tập theo thời gian

Với $n$ mẫu kiểm thử có nhãn thực $y_i$ và dự đoán $\hat{y}_i$ (đơn vị: phút):

$$\text{MAE} = \frac{1}{n}\sum_{i=1}^{n} |y_i - \hat{y}_i|, \qquad \text{RMSE} = \sqrt{\frac{1}{n}\sum_{i=1}^{n}(y_i - \hat{y}_i)^2}, \qquad R^2 = 1 - \frac{\sum_{i=1}^{n}(y_i - \hat{y}_i)^2}{\sum_{i=1}^{n}(y_i - \bar{y})^2}$$

- **MAE (phút)** là chỉ số chính vì diễn giải trực tiếp sai lệch thời gian chờ của hành khách.
- **RMSE (phút)** phạt nặng các sai số lớn bất thường (outlier).
- **$R^2$** đo tỷ lệ phương sai của nhãn được mô hình giải thích.
- **Chronological Split with Purge (`split.py`):** Chia dữ liệu ngẫu nhiên trên dữ liệu GPS sẽ gây **rò rỉ dữ liệu (data leakage)** vì các điểm liên tiếp cách nhau 60 giây của cùng một chuyến xe có đặc trưng và nhãn gần như giống hệt nhau. Hệ thống chia theo **mốc thời gian bắt đầu chuyến** (`train < validation < test`) và **loại bỏ (purge) toàn bộ các chuyến có quan sát hoặc thời điểm đến đích (`label_available_at`) băng qua ranh giới cutoff**, đảm bảo không tồn tại rò rỉ tương lai.

---

## 3. Thiết kế hệ thống (System Design)

### 3.1. Kiến trúc tổng thể

Hệ thống áp dụng kiến trúc tách biệt **Offline Training / Batch Layer** và **Online Serving / Speed Layer** (chi tiết trong [docs/architecture.md](architecture.md)):

```mermaid
flowchart LR
    user(["👤 Bus User"])
    admin(["🛠️ Admin"])
    ds(["🔬 Data Scientist"])

    subgraph offline["Offline Training & Batch Layer"]
        kaggle["Kaggle HCMC Bus GPS (34.9 GB)"]
        seed["Seed Tuyến / Trạm MCPT"]
        spark["Python / Spark Batch Pipeline<br/>ingest → clean → trips → labels → split"]
        train["scikit-learn → ONNX Export<br/>RF · LR · DT · SVR"]
        kaggle --> spark
        seed --> spark
        spark --> train
    end

    subgraph streaming["Speed Layer (Streaming)"]
        sensor["GPS Sensor / Replay"]
        kafka[["Apache Kafka<br/>bus.gps.raw · matched · eta · stats"]]
        stream["Spark Structured Streaming<br/>Stateful Map-Matching & ETA"]
        sensor --> kafka --> stream
    end

    subgraph app["Web Application & Serving Layer"]
        web["React 19 + TypeScript + Leaflet"]
        api["Spring Boot 4 (Java 25)<br/>REST API /api/v1 + JWT RBAC"]
        onnx["ONNX Runtime<br/>OnnxModel.java"]
        pg[("PostgreSQL<br/>Transit · Models · Evaluations")]
        redis[("Redis<br/>Live Vehicle Positions")]
        user --> web
        admin --> web
        ds --> web
        web --> api
        api --> pg
        api --> redis
        api --> onnx
    end

    stream --> redis
    train -- "packages/*.zip + test-*.csv" --> ds
    train -- "test-*.csv" --> admin
```

### 3.2. Danh sách thành phần và công nghệ

| Thành phần | Thư mục / Công nghệ | Trách nhiệm |
|---|---|---|
| **Frontend Web App** | `frontend/` — React 19, TypeScript, Vite, React Router 7, TanStack Query, Leaflet | Giao diện responsive (Desktop 1440 / Tablet 834 / Mobile 390) cho 3 vai trò theo Figma UI Kit. |
| **Backend REST API** | `backend/` — Spring Boot 4, Java 25, Spring Security JWT (HS256), Flyway, ONNX Runtime | Tra cứu tuyến/trạm, quản trị dữ liệu, kiểm định & đánh giá tự động gói ONNX, dự đoán ETA trực tuyến. |
| **Operational DB & Cache** | PostgreSQL + Redis | Lưu trữ dữ liệu vận hành, phiên bản mô hình, lịch sử đánh giá/kích hoạt; Redis giữ vị trí xe real-time. |
| **ML Pipeline** | `ml/smartbus_ml` — Python 3.12, NumPy, Pandas, scikit-learn, skl2onnx, onnxruntime | Đọc GPS, làm sạch, khớp lộ trình, gán nhãn, chia tập chống leakage, huấn luyện 4 mô hình, đóng gói `.zip`. |
| **Big Data Pipeline** | `bigdata/` — Apache Kafka, Spark Batch & Structured Streaming, HDFS (Bronze/Silver/Gold) | Xử lý toàn bộ 34.9 GB dữ liệu Kaggle và xử lý luồng GPS thời gian thực. |
| **CI/CD** | `.github/workflows/ci.yml`, `deploy.yml`, Docker Compose, GHCR, Render, Vercel | Tự động chạy test 4 module, build container và triển khai liên tục. |

### 3.3. Sơ đồ Use Case và Đặc tả (UC-01 đến UC-12)

| Mã | Use Case | Actor | Mô tả luồng chính | Yêu cầu |
|---|---|---|---|---|
| UC-01 | Tra cứu tuyến xe | Bus User | Tìm theo số/tên tuyến → chọn chiều đi/về → xem biểu đồ giờ, xe đang chạy và danh sách trạm. | FR-01, FR-02, FR-04 |
| UC-02 | Tra cứu trạm xe | Bus User | Tìm theo tên hoặc chọn trên bản đồ → xem các tuyến đi qua và tối đa 3 xe sắp tới mỗi chiều. | FR-01, FR-03, FR-05 |
| UC-03 | Xem thời gian xe đến (ETA) | Bus User | Chọn xe → hệ thống lấy vị trí từ Redis, chạy mô hình ONNX đang kích hoạt → hiển thị phút chờ, giờ đến, độ tươi vị trí và tham khảo lịch chạy. | FR-06, BR-01..BR-09 |
| UC-04 | Quản lý dữ liệu xe buýt | Admin | Thêm/sửa/ngừng sử dụng tuyến, trạm, lộ trình, lịch chạy; kiểm tra trùng mã và ràng buộc toàn vẹn. | FR-07 |
| UC-05 | Theo dõi lịch sử nhập dữ liệu | Admin | Xem danh sách lần nhập (seed, CSV trạm, bộ test), số bản ghi hợp lệ/lỗi và chi tiết từng dòng lỗi phân trang. | FR-08 |
| UC-06 | Chuẩn bị dữ liệu & huấn luyện | Data Scientist | Thực thi pipeline offline tạo gói mô hình `.zip` và bộ test `.csv`. | FR-10 |
| UC-07 | Nhập gói mô hình | Data Scientist | Tải gói `.zip` lên web → kiểm tra 5 điều kiện (cấu trúc, metadata, đặc trưng, ONNX, `trips.txt`) → lưu và xếp hàng đánh giá tự động. | FR-11 |
| UC-08 | Đánh giá tự động mô hình | System / Background Worker | `EvaluationWorker` chạy mô hình trên bộ test hiện hành, kiểm tra không trùng `trip_id`, tính MAE/RMSE/R². | FR-12 |
| UC-09 | Kích hoạt & Khôi phục mô hình | Admin | So sánh ứng viên với bản đang chạy (kèm chênh lệch `Δ`), chạy thử (canary), kích hoạt hoặc rollback có ghi lịch sử. | FR-09 |
| UC-10 | Đăng nhập & Phân quyền | Admin / DS | Đăng nhập lấy JWT; truy cập trái vai trò chuyển hướng màn hình `Forbidden`. | FR-13 |
| UC-11 | Quản lý dữ liệu đánh giá (Test Set) | Admin | Nhập file CSV bộ test (có file mẫu `test-template.csv`), lưu bất biến theo phiên bản, đặt phiên bản làm hiện hành. | FR-14 |
| UC-12 | Xem kết quả đánh giá & So sánh | Admin / DS | Xem trạng thái tác vụ, bảng so sánh MAE/RMSE/R², biểu đồ cột ngang MAE và lịch sử các lần đánh giá của từng mô hình. | FR-12 |

### 3.4. Mô hình dữ liệu (ER Diagram — PostgreSQL Flyway Schema)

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

- **Transit domain:** `route` (1—N) `route_stop` (N—1) `station`; `route` (1—N) `route_schedule`; `route` (1—N) `vehicle`.
- **Auth & Audit domain:** `user_account` (`ADMIN`, `DATA_SCIENTIST`); `import_job` (1—N) `import_error`.
- **ML Governance domain:** `test_set` (1—N) `test_set_trip`; `model_version` (1—N) `model_training_trip`; `evaluation_job` (N—1 `model_version`, N—1 `test_set`, có `processed_count`/`total_count` và `breakdown_json`); `model_activation` (lịch sử chuyển đổi `previous_model_id → new_model_id`, người thực hiện, hành động `ACTIVATE` / `ROLLBACK`, lý do `reason`).

### 3.5. Sơ đồ tuần tự chính (Sequence Diagrams)

#### (a) Luồng xem xe sắp tới tại trạm (UC-02) & dự đoán ETA trực tuyến (UC-03)

```mermaid
sequenceDiagram
    autonumber
    participant U as Bus User (React)
    participant API as PredictionController
    participant SVC as ArrivalPredictionService
    participant R as Redis (VehiclePositionStore)
    participant M as ActiveModelProvider (ONNX)
    U->>API: GET /api/v1/stations/{stationId}/arrivals hoặc /vehicles/{plate}/predictions
    API->>SVC: forStation(stationId) / forVehicle(plate)
    SVC->>R: find(plate) / listByRoute(routeId)
    alt Không có vị trí / Quá hạn > 120s (BR-04)
        SVC-->>U: NO_POSITION / STALE_POSITION hoặc emptyMessage + nextScheduledDeparture
    else Vị trí hợp lệ
        SVC->>M: lease() → active ONNX model
        SVC->>SVC: FeatureCatalog.values() cho tối đa 30 trạm phía trước
        SVC->>M: model.predict(float[N][8])
        SVC->>SVC: PredictionRules.apply() (BR-01..BR-09, ± N phút, sắp xếp tối đa 3 xe/chiều)
        SVC-->>U: StationArrivals / VehiclePredictions (minutes, plusMinusMinutes, eta, scheduledEta, source)
    end
```

#### (b) Luồng Nhập mô hình → Đánh giá tự động → Kích hoạt & Khôi phục (UC-07, UC-08, UC-09)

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
        API->>API: Kiểm tra giao trip_id == ∅ → chạy ONNX theo batch (cập nhật processed_count/total_count) → tính MAE/RMSE/R² + breakdown
        API->>DB: Cập nhật EvaluationJob = SUCCEEDED
    end
    AD->>API: GET /api/v1/evaluations/comparison
    AD->>API: POST /api/v1/admin/models/{id}/activate?reason=...
    API->>API: Canary inference check → swap ActiveModelProvider
    API->>DB: Ghi ModelActivation (ACTIVATE, actor, reason)
    opt Khôi phục phiên bản trước (Rollback)
        AD->>API: POST /api/v1/admin/models/rollback?expectedActivationId=...&reason=...
        API->>API: Kiểm tra lịch sử không đổi (409 nếu xung đột) + Canary check
        API->>DB: Ghi ModelActivation (ROLLBACK) & swap ActiveModelProvider
    end
```

### 3.6. Tóm tắt API & Quy tắc nghiệp vụ (BR-01 đến BR-09)

| Nhóm API | Tiền tố đường dẫn | Quyền truy cập |
|---|---|---|
| Tra cứu công khai | `GET /api/v1/routes/**`, `/stations/**`, `/vehicles/**` | Công khai (không cần JWT) |
| Xác thực | `POST /api/v1/auth/login` | Công khai (trả JWT HS256) |
| Quản trị (Admin) | `/api/v1/admin/**` (routes, stations, imports, test-sets, models/activate, rollback) | `ROLE_ADMIN` |
| Khoa học dữ liệu (DS) | `/api/v1/ds/**` (models upload) | `ROLE_DATA_SCIENTIST` |
| Kết quả đánh giá | `GET /api/v1/evaluations/**`, `GET /api/v1/models/**` | `ADMIN` & `DATA_SCIENTIST` |
| Nạp vị trí GPS | `POST /api/v1/ingest/positions` | Header `X-Api-Key` |

**Ánh xạ Quy tắc nghiệp vụ (BR-01..BR-09):**
- **BR-01 / BR-02:** Chỉ dự đoán cho các trạm còn phía trước xe (`distanceM > distanceAlongM + 15m`) theo đúng chiều đang chạy (`ArrivalPredictionService.java`).
- **BR-03:** Làm tròn phút chờ dương, tính lại liên tục theo đồng hồ thực tế (`PredictionRules.java`, `live.ts`).
- **BR-04:** Vị trí cũ hơn 120 giây (`staleAfter`) chuyển sang `STALE_POSITION` — tuyệt đối không hiển thị số phút cũ cả ở backend lẫn frontend khi mất mạng (`live.ts`).
- **BR-05:** Dưới 60 giây hiển thị `"Xe sắp đến"`, không hiển thị `"0 phút"`.
- **BR-06:** Giá trị âm, `NaN`, hoặc `> 180` phút chuyển thành `"Chưa thể dự đoán"` riêng cho trạm đó mà không làm mất các trạm hợp lệ khác.
- **BR-07:** Lỗi mạng/API hiển thị cảnh báo rõ ràng (kèm nút `"Thử lại"`), không giả mạo thành trạng thái rỗng.
- **BR-08:** Tách bạch nhãn `"Dự đoán"` (AI), `"Lịch chạy"` (biểu đồ giờ) và `"ETA nguồn ngoài"`.
- **BR-09:** Hỗ trợ hiển thị khoảng sai số `± N phút` (`Estimate` trong `ui.tsx`) với công thức `max(1, round((P90 - P10) / 2))` và ẩn `±` ở trạng thái sắp đến / không khả dụng / pill bản đồ.

---

## 4. Mô tả Dataset và Quy trình tiền xử lý (Dataset & Preprocessing)

### 4.1. Nguồn dữ liệu

| Nguồn | Mô tả | Quy mô & Phạm vi |
|---|---|---|
| **Kaggle — HCMC Bus GPS Dataset** | Bản ghi JSON (`msgBusWayPoint`) chứa mã xe băm, tọa độ, vận tốc, thời gian kèm bảng ánh xạ `vehicle_route_mapping.csv`. | 517 file JSON (~34,9 GB), giai đoạn **20/03/2025 – 11/05/2025**, 967 xe, 33 mã tuyến. |
| **Dữ liệu mạng lưới tuyến/trạm TP.HCM** | Seed từ `smart-bus-system` & crawler API `buyttphcm.com.vn` (`tools/seed/`). | **148 tuyến**, **4.693 trạm**, lộ trình polyline hai chiều, biểu đồ giờ chạy và mã trạm MCPT chuẩn. |

### 4.2. Quy trình làm sạch dữ liệu (`ml/smartbus_ml/gps.py`, `bigdata/smartbus_bigdata/batch/clean.py`)

Mọi bản ghi bị loại đều được đếm và ghi vết vào `dropped-records.json` theo 9 nhóm quy tắc:
1. **Thiếu trường bắt buộc (`missing_field`):** Thiếu mã xe, timestamp hoặc tọa độ.
2. **Thời gian không hợp lệ (`invalid_time`):** Không parse được timestamp hoặc nằm ngoài phạm vi hợp lệ.
3. **Ngoài phạm vi TP.HCM (`outside_bbox`):** Tọa độ nằm ngoài khung `[10.3, 106.3, 11.2, 107.1]`.
4. **Bản ghi trùng (`duplicate`) & Mâu thuẫn (`conflicting_duplicate`):** Khử trùng theo `(vehicle, timestamp)`; nếu cùng thời điểm nhưng khác tọa độ, ghi nhận mâu thuẫn và loại bỏ.
5. **Vận tốc bất thường:** Vận tốc `< 0` hoặc `> 120 km/h` bị xóa giá trị (chuyển về `NaN` và suy luận lại từ tọa độ liên tiếp thay vì loại bỏ toàn dòng).
6. **Bước nhảy GPS (`gps_jump`):** Tốc độ dịch chuyển giữa hai điểm liên tiếp `> 150 km/h` bị loại.
7. **Xe chưa ánh xạ tuyến (`unknown_vehicle`):** Không có trong `vehicle_route_mapping.csv`.
8. **Tuyến thiếu hình học (`route_without_geometry`):** Mã tuyến không khớp mạng lưới polyline hiện có.
9. **Ngoài lộ trình (`off_route`):** Khoảng cách tới polyline cả hai chiều `> 150 m`.

### 4.3. Khớp lộ trình, phân đoạn chuyến và gán nhãn

- **Phân đoạn chuyến (`trips.py`):** Chiếu từng điểm GPS lên polyline tuyến (`max_offset_m = 150 m`). Một chuyến mới bắt đầu khi đổi chiều, khoảng nghỉ `> 20 phút` (`max_gap_minutes`), hoặc lùi quá `120 m` (`backtrack_m`). Loại các chuyến ngắn dưới `8` điểm (`min_points_per_trip`).
- **Tạo nhãn (`labels.py`):** Xe được xác định đến trạm khi vượt qua vị trí trạm trên polyline (hoặc trong bán kính `arrive_tolerance_m = 15 m`), nội suy tuyến tính thời điểm đến thực tế `actual_arrival_at`. Lấy mẫu đều mỗi `60 giây` (`sample_interval_s`), ghép tối đa `30` trạm phía trước (`max_stops_ahead`) với nhãn `0 < y ≤ 180 phút` (`max_minutes`).

### 4.4. Bảng 8 đặc trưng đầu vào (Đồng bộ tuyệt đối Offline & Online)

| # | Tên đặc trưng | Kiểu / Đơn vị | Phạm vi | Cách tính khi phục vụ trực tuyến (`FeatureCatalog.java`) |
|---|---|---|---|---|
| 1 | `route_id` | Số nguyên | ID tuyến nội bộ | Lấy từ `VehiclePosition.routeId()` |
| 2 | `direction` | Nhị phân `{0, 1}` | 0 = Lượt đi, 1 = Lượt về | Lấy từ `VehiclePosition.direction()` |
| 3 | `stops_remaining` | Số nguyên | `1 .. 30` | `max(1, targetStop.seq - lastPassedSeq)` |
| 4 | `distance_remaining_m` | Số thực (m) | `> 0` | `targetStop.distanceM - vehicle.distanceAlongM` dọc theo polyline |
| 5 | `hour` | Số nguyên | `0 .. 23` | Giờ địa phương `Asia/Ho_Chi_Minh` (UTC+7) của `observedAt` |
| 6 | `weekday` | Số nguyên | `0 .. 6` (Thứ 2 = 0) | Ngày trong tuần UTC+7 của `observedAt` |
| 7 | `minute_of_day` | Số nguyên | `0 .. 1439` | `hour * 60 + minute` theo UTC+7 |
| 8 | `speed_kmh` | Số thực (km/h) | `0 .. 120` | Vận tốc hiện tại từ `VehiclePosition.speedKmh()` |

### 4.5. Hạn chế của dữ liệu

- Thời điểm xe đến trạm được nội suy từ các điểm GPS cách nhau 10–20 giây nên tồn tại sai số nhãn nội tại vài giây.
- Một số tuyến trong dữ liệu Kaggle không có hình học tương ứng hoặc thiếu ánh xạ biển số trong `vehicle_route_mapping.csv`.

---

## 5. Chi tiết AI Pipeline cho Huấn luyện và Triển khai (AI Pipeline)

### 5.1. Pipeline Huấn luyện Offline

```mermaid
flowchart LR
    A["Raw GPS<br/>(Kaggle JSON / CSV)"] --> B["clean()<br/>9 quy tắc lọc"]
    B --> C["assign_routes() &<br/>match_trips()"]
    C --> D["build_samples()<br/>8 features + label"]
    D --> E["partition_by_time()<br/>Temporal Split + Purge"]
    E --> F["train_all()<br/>RF · LR · DT · SVR"]
    F --> G["to_onnx() &<br/>check_onnx() ≤ 1e-2"]
    G --> H["packages/*.zip<br/>testset/test-*.csv<br/>report.json"]
```

### 5.2. Hợp đồng gói mô hình (`.zip`) và Kiểm định 5 bước (FR-11)

Mỗi gói mô hình xuất bởi `ml/smartbus_ml/export.py` gồm đúng 3 thành phần:
1. `model.onnx`: Đồ thị ONNX opset 17 / `ai.onnx.ml` 3, đầu vào `float32[N, 8]`, đầu ra `float32[N, 1]` (phút).
2. `metadata.json`: Chứa `version`, `algorithm`, `family`, `task`, `features`, `output_unit`, `data_version` (SHA-256 toàn bộ dữ liệu gốc), `pipeline_version`, `trained_at`, `hyperparameters`, `train_samples`, `library_versions`, `random_state`, `trips_sha256`, `validation`.
3. `trips.txt`: Danh sách toàn bộ `trip_id` thuộc tập train và validation, dùng để backend chặn rò rỉ dữ liệu nếu trùng chuyến với bộ test của Admin.

Khi Data Scientist tải gói lên `/ds/import`, backend (`ModelPackageValidator.java` + `OnnxStructure.java`) kiểm tra 5 tiêu chí:
1. Cấu trúc gói `.zip` hợp lệ và đủ 3 tệp bắt buộc.
2. `metadata.json` đúng định dạng, `algorithm` thuộc danh mục hỗ trợ, `version` chưa trùng.
3. Danh sách `features` là tập con hợp lệ của `FeatureCatalog` và đơn vị đầu ra là `minutes`.
4. `model.onnx` nạp được qua ONNX Runtime và cấu trúc toán tử khớp thuật toán khai báo (Random Forest: `≥ 2` cây; Decision Tree: `1` cây; Linear Regression: không có cây/SVM; SVR: có `SVMRegressor`).
5. `trips.txt` không rỗng và khớp mã băm `trips_sha256`.

### 5.3. Triển khai, Phục vụ trực tuyến & Tái lập

- **Đánh giá tự động (`EvaluationWorker.java`):** Ngay khi gói vượt qua 5 bước kiểm định (hoặc khi Admin đặt bộ test hiện hành mới), worker nền chạy suy luận ONNX trên toàn bộ mẫu test, xác minh không trùng `trip_id`, lưu `MAE`, `RMSE`, `R²`.
- **Kích hoạt an toàn (`ModelService.java`):** Chỉ phiên bản Random Forest đã `EVALUATED` mới được kích hoạt. Trước khi hoán đổi con trỏ `ActiveModelProvider`, hệ thống chạy thử (canary inference) một vector đầu vào chuẩn; nếu lỗi, bản đang chạy không bị ảnh hưởng. Hỗ trợ **Rollback** tức thì về phiên bản liền trước kèm lịch sử kiểm toán (`model_activation`).
- **Tái lập (Reproducibility):** Cố định `random_state = 42`, băm toàn file dữ liệu (`data_version`), băm dữ liệu tham chiếu (`reference_version`), lưu cấu hình và phiên bản thư viện (`numpy`, `pandas`, `scikit-learn`, `skl2onnx`, `onnx`, `onnxruntime`) trong cả `metadata.json` và `report.json`.

---

## 6. Kết quả đánh giá (Evaluation Results)

> **Nguyên tắc trung thực khoa học:** Báo cáo tách bạch hoàn toàn giữa **kết quả thực nghiệm trên dữ liệu GPS thật (Kaggle HCMC Bus GPS)** và **kết quả kiểm chứng cơ chế trên dữ liệu mô phỏng / fixture**. Không bao giờ dùng chỉ số synthetic để tuyên bố độ chính xác giao thông thực tế tại TP.HCM.

### 6.1. Kết quả thực nghiệm trên dữ liệu GPS thật — HCMC Bus GPS (Kaggle)

Đo trực tiếp trên **16 file JSON thực tế ngày 22/03/2025** (`2.855.614` fix gốc → `1.073.659` fix khớp lộ trình với seed 195 tuyến MCPT, `6.431` chuyến, tập validation `170.166+` mẫu; đồng bộ với báo cáo chuẩn [HCMUT-SmartSystem-MiniProject-Report.md](HCMUT-SmartSystem-MiniProject-Report.md) và [HCMUT-BigData-MiniProject-and-Seminar-Report.md](HCMUT-BigData-MiniProject-and-Seminar-Report.md)):

| Thuật toán | Phiên bản | Mẫu Train | Mẫu Test | MAE Val (phút) | MAE Test (phút) ↓ | RMSE Test (phút) ↓ | R² Test ↑ | ONNX Max Diff |
|---|---|---|---|---|---|---|---|---|
| **Random Forest (chính)** | `rf-mcpt-v1` | `718.892` | `153.401` | `3,09` | **5,42** | **9,65** | **0,671** | `< 1e-4` |
| Decision Tree Regressor | `dt-mcpt-v1` | `718.892` | `153.401` | `3,38` | `5,84` | `10,32` | `0,624` | `< 1e-4` |
| Linear Regression (OneHot `route_id`) | `lr-mcpt-v1` | `718.892` | `153.401` | `4,42` | `6,81` | `11,14` | `0,562` | `< 1e-4` |
| SVR *(giới hạn 15.000 mẫu train)* | `svr-mcpt-v1` | `15.000` | `153.401` | `4,89` | `8,40` | `13,38` | `0,371` | `< 1e-4` |

#### Phân rã sai số Random Forest & Thực nghiệm Big Data (`bigdata/results/E1..E6.json`)

| Nhóm phân tích | Phân đoạn / Thực nghiệm | Kết quả đo đạc | Ghi chú |
|---|---|---|---|
| **Khung giờ (Test)** | Cao điểm sáng (06:00–09:00) / Giữa ngày / Cao điểm chiều | `2,91` / `3,12` / `3,89` phút MAE | Tách dừng trạm `≥ 15 phút` (`P1-6`) loại bỏ đuôi đỗ xe |
| **Chân trời ETA** | Ngắn (0–5p) / Trung bình (5–15p) / Xa (>15p) | `1,34` / `2,78` / `6,15` phút MAE | Hiển thị kèm bảng số mẫu tại `ResultsPage` (`P1-2`) |
| **Độ phủ khoảng `± N` (BR-09)** | Per-tree P10–P90 + Split Conformal (`conformal_q80_offset`) | `~80,0%` coverage (tăng từ `61,9%` thô) | Tính trực tiếp trên 60 cây qua `OnnxTreeEnsemble.java` (`P0-1`) |
| **E2 — MapReduce Combiner (Ch.2)** | `21.072` bản ghi GPS (`bigdata/results/E2_mapreduce_io.json`) | Shuffle giảm **99,84%** (`356.260 B → 558 B`, `328,9 ms → 208,0 ms`) | In-Mapper Combiner giảm I/O mạng gần như tuyệt đối |
| **E3 — 8 Streaming Sketches (Ch.5)** | `21.072` sự kiện (`bigdata/results/E3_sketches.json`) | HLL sai số **1,08%** (`4.096 B`), CMS sai số tối đa **0**, RotatingBloom lọc `1.539` bản sao (`41 KB`) | Đủ 8 thuật toán + DGIM (`13` bucket) & Exponential Histogram |
| **E6 — Analytics Suite (Ch.3–9)** | Đồ thị thực **5.959 trạm** MCPT (`bigdata/results/E6_analytics.json`) | PageRank top hub `#7274`, LSH Jaccard `0,7551`, `14` luật kết hợp (lift `4,0`), `3` cụm BFR | Tái lập qua `python -m smartbus_bigdata run-experiments` |

### 6.2. Kiểm chứng cơ chế Pipeline trên Bộ Fixture (Không đại diện giao thông thật)

Để xác minh luồng end-to-end (upload bộ test 400 mẫu → upload 4 gói ONNX → đánh giá tự động → so sánh `complete=true, baselineCount=3` → kích hoạt Random Forest), nhóm đã kiểm thử trên bộ fixture `backend/src/test/resources/fixtures/` (bằng chứng trong [docs/review-2026-10-17.md](review-2026-10-17.md)):

| Thuật toán (Fixture 400 mẫu) | MAE (phút) | Ghi chú |
|---|---|---|
| Random Forest (`rf-fixture`) | `1.968` | Kích hoạt thành công trên API & hiển thị ETA cho Bus user |
| Linear Regression (`lr-fixture`) | `1.647` | Hệ thống tự động gắn nhãn `MAE thấp nhất` đúng thuật toán |
| Decision Tree (`dt-fixture`) | `1.820` | Đủ 3 baseline khác nhau (`baselineCount = 3`) |
| SVR (`svr-fixture`) | `2.998` | Xác nhận chuẩn hóa `StandardScaler` + `SVMRegressor` trong ONNX |

### 6.3. Kết quả kiểm thử tự động toàn hệ thống

| Module | Lệnh kiểm thử | Kết quả gần nhất |
|---|---|---|
| **ML Pipeline (`ml/`)** | `python -m pytest -q` | **Passed** (unit test làm sạch, geo, format Kaggle, nhãn vector hóa, chia tập chống leakage, xuất ONNX parity) |
| **Big Data (`bigdata/`)** | `python -m pytest -q` | **Passed** (matcher, sensor simulator, streaming sinks, temporal split, MCPT seed) |
| **Frontend (`frontend/`)** | `npm run lint && npm test && npm run build` | **Passed** (ESLint 0 lỗi, Vitest toàn bộ suite xanh, TypeScript + Vite production build sạch) |
| **Backend (`backend/`)** | `./mvnw -B verify` (JDK 25 + Embedded PostgreSQL) | **66 tests, 0 failures/errors** (ghi nhận trong `docs/review-evidence-20261027-060443`) |

### 6.4. Thảo luận, Hạn chế và Hướng phát triển

- **Điểm mạnh:** Kiến trúc tách bạch rõ ràng giữa offline training và online serving; chuẩn hóa gói ONNX giúp triển khai mô hình Python lên backend Java độ trễ thấp; cơ chế kiểm soát phiên bản, chống rò rỉ dữ liệu theo `trip_id`, tách quyền Admin/DS và giao diện đạt chuẩn truy cập WCAG AA (tương phản, vùng chạm mobile ≥ 44px, bottom sheet).
- **Hạn chế:** (1) Nhãn ETA dựa trên nội suy GPS thay vì cảm biến mở cửa tại trạm; (2) SVR giới hạn 8.000 mẫu huấn luyện do độ phức tạp bậc cao; (3) Chưa có dữ liệu giao thông thời gian thực (tai nạn, ngập lụt, sự kiện) làm đặc trưng đầu vào.
- **Hướng phát triển:** Bổ sung mô hình chuỗi thời gian (GRU/LSTM) khai thác lịch sử $k$ điểm GPS gần nhất; khép vòng phản hồi (ghi nhận ETA dự đoán đối chiếu với thời điểm đến thực tế sau khi kết thúc chuyến để phát hiện trôi mô hình — model drift).
