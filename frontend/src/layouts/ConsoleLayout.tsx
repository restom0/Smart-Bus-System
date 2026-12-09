import { useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";

import { Icon, type IconName } from "../components/Icon";
import { Dialog } from "../components/ui";
import { useAuth } from "../lib/auth";
import type { Role } from "../lib/types";
import styles from "./ConsoleLayout.module.css";

interface NavItem {
  to: string;
  label: string;
  short: string;
  icon: IconName;
  locked?: boolean;
  subLabel?: string;
  mobileMore?: boolean;
  /** Other path prefixes that belong to this item (editor pages opened from its list). */
  also?: string[];
}

const NAV: Record<Role, NavItem[]> = {
  ADMIN: [
    { to: "/admin/data", label: "Dữ liệu xe buýt", short: "Dữ liệu", icon: "database",
      also: ["/admin/routes", "/admin/stations", "/admin/stops", "/admin/schedules"] },
    { to: "/admin/imports", label: "Lịch sử nhập dữ liệu", short: "Lịch sử", icon: "history", mobileMore: true },
    { to: "/admin/test-sets", label: "Dữ liệu đánh giá", short: "Bộ test", icon: "flask" },
    { to: "/admin/results", label: "Kết quả đánh giá", short: "Kết quả", icon: "chart" },
    { to: "/admin/models", label: "Phiên bản mô hình", short: "Mô hình", icon: "layers" },
  ],
  DATA_SCIENTIST: [
    { to: "/ds/import", label: "Nhập mô hình", short: "Nhập mô hình", icon: "upload" },
    { to: "/ds/results", label: "Kết quả đánh giá", short: "Kết quả", icon: "chart" },
    { to: "/forbidden", label: "Phiên bản mô hình", short: "Mô hình", icon: "lock", locked: true, subLabel: "Chỉ Administrator" },
  ],
};

/** Admin and Data Scientist area: sidebar ≥1056px, icon rail on tablets, 5-slot bottom nav on phones (Figma P1-1, P1-7). */
export function ConsoleLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  if (!user) return null;
  const items = NAV[user.role];
  const primaryMobile = items.filter((item) => !item.locked && !item.mobileMore);
  const moreMobile = items.filter((item) => item.mobileMore);
  // Leave the console first, so the route guard does not turn the sign-out into a "?next=" login prompt.
  const signOut = () => {
    setMoreOpen(false);
    navigate("/login", { replace: true });
    logout();
  };
  return (
    <div className={styles.shell}>
      <a href="#main-content" className="skip-link">Bỏ qua đến nội dung chính</a>
      <nav className={styles.sidebar} aria-label={user.role === "ADMIN" ? "Điều hướng Admin" : "Điều hướng Data Scientist"}>
        <Link to="/" className={styles.brand}>
          <span className={styles.logo}>
            <Icon name="bus" size={20} />
          </span>
          <span className={styles.brandText}>Smart Bus App</span>
        </Link>
        {items.map((item) => (
          item.locked ? (
            <div key={item.to} aria-disabled="true" title={`${item.label} (${item.subLabel})`}
              className={`${styles.item} ${styles.itemLocked}`}>
              <Icon name={item.icon} />
              <span className={styles.label}>
                <span style={{ display: "block", lineHeight: 1.25 }}>{item.label}</span>
                {item.subLabel && <span style={{ display: "block", fontSize: 12, color: "var(--sidebar-muted)" }}>{item.subLabel}</span>}
              </span>
            </div>
          ) : (
            <NavLink key={item.to} to={item.to} title={item.label}
              className={({ isActive }) => [styles.item,
                isActive || item.also?.some((p) => pathname.startsWith(p)) ? styles.itemActive : ""].join(" ")}>
              <Icon name={item.icon} />
              <span className={styles.label}>
                <span style={{ display: "block", lineHeight: 1.25 }}>{item.label}</span>
              </span>
            </NavLink>
          )
        ))}
        <div className={styles.spacer} />
        <div className={styles.user}>
          <span className={styles.avatar}>{user.role === "ADMIN" ? "QT" : "DS"}</span>
          <span className={styles.userText} style={{ display: "flex", flexDirection: "column" }}>
            <span className={styles.userName}>{user.displayName}</span>
            <span style={{ fontSize: 12 }}>{user.role === "ADMIN" ? "Administrator" : "Data Scientist"}</span>
          </span>
        </div>
        <button type="button" className={`${styles.item} ${styles.logout}`} onClick={signOut} title="Đăng xuất">
          <Icon name="logout" />
          <span className={styles.label}>Đăng xuất</span>
        </button>
      </nav>

      <main id="main-content" className={styles.main}>
        <Outlet />
      </main>

      <nav className={styles.bottomNav} aria-label="Điều hướng trên điện thoại">
        {primaryMobile.map((item) => (
          <NavLink key={item.to} to={item.to}
            className={({ isActive }) => `${styles.bottomItem} ${isActive || item.also?.some((p) => pathname.startsWith(p)) ? styles.bottomActive : ""}`}>
            <span className={styles.bottomIcon}>
              <Icon name={item.icon} size={20} />
            </span>
            {item.short}
          </NavLink>
        ))}
        <button type="button" className={styles.bottomItem} onClick={() => setMoreOpen(true)}>
          <span className={styles.bottomIcon}>
            <Icon name={user.role === "ADMIN" ? "menu" : "user"} size={20} />
          </span>
          {user.role === "ADMIN" ? "Thêm" : "Tài khoản"}
        </button>
      </nav>

      {moreOpen && (
        <Dialog title={user.role === "ADMIN" ? "Thêm" : "Tài khoản"} onClose={() => setMoreOpen(false)}>
          <div className="stack" style={{ gap: 12 }}>
            {moreMobile.map((item) => (
              <Link key={item.to} to={item.to} className="btn btn-secondary btn-block"
                style={{ justifyContent: "flex-start" }} onClick={() => setMoreOpen(false)}>
                <Icon name={item.icon} />
                {item.label}
              </Link>
            ))}
            <div className="card card-tight" style={{ background: "var(--surface-alt)" }}>
              <strong>{user.displayName}</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                {user.role === "ADMIN" ? "Administrator" : "Data Scientist"}
              </span>
            </div>
            <button type="button" className="btn btn-danger btn-block" onClick={signOut}>
              <Icon name="logout" />Đăng xuất
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
