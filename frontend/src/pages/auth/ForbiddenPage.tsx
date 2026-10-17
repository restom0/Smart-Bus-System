import { Link } from "react-router";

import { Icon } from "../../components/Icon";
import { homeFor, useAuth } from "../../lib/auth";
import styles from "./auth.module.css";

/** AC-24: a Data Scientist opening an Admin function sees this instead of the function. */
export function ForbiddenPage() {
  const { user } = useAuth();
  const scientist = user?.role === "DATA_SCIENTIST";
  return (
    <div className={styles.centered}>
      <div className={styles.message}>
        <span className={styles.messageIcon}><Icon name="lock" size={28} /></span>
        <h1 className="page-title" style={{ fontSize: 24 }}>Không có quyền thực hiện</h1>
        <p className="muted">
          {scientist
            ? "Kích hoạt mô hình và nhập, sửa, thiết lập bộ test chỉ dành cho Admin. Data Scientist nhập gói mô hình và xem kết quả đánh giá."
            : "Chức năng này dành cho Data Scientist."}
        </p>
        {user && (
          <Link to={scientist ? "/ds/results" : homeFor(user)} className="btn btn-primary">
            {scientist ? "Về Kết quả đánh giá" : "Về trang quản trị"}
          </Link>
        )}
      </div>
    </div>
  );
}
