import { Link, NavLink, Outlet, useNavigate } from "react-router";

import { Icon, type IconName } from "../components/Icon";
import { useAuth } from "../lib/auth";
import type { Role } from "../lib/types";
import styles from "./ConsoleLayout.module.css";

interface NavItem {
  to: string;
  label: string;
  short: string;
  icon: IconName;
  locked?: boolean;
}

const NAV: Record<Role, NavItem[]> = {
  ADMIN: [
    { to: "/admin/data", label: "Dữ liệu xe buýt", short: "Dữ liệu", icon: "database" },
    { to: "/admin/imports", label: "Lịch sử nhập dữ liệu", short: "Lịch sử nhập", icon: "history" },
    { to: "/admin/test-sets", label: "Dữ liệu đánh giá", short: "Bộ test", icon: "flask" },
    { to: "/admin/models", label: "Phiên bản mô hình", short: "Mô hình", icon: "layers" },
  ],
  DATA_SCIENTIST: [
    { to: "/ds/import", label: "Nhập mô hình", short: "Nhập mô hình", icon: "upload" },
    { to: "/ds/results", label: "Kết quả đánh giá", short: "Kết quả", icon: "chart" },
    { to: "/forbidden", label: "Phiên bản mô hình", short: "Mô hình", icon: "lock", locked: true },
  ],
};

/** Admin and Data Scientist area: sidebar ≥1056px, icon rail on tablets, bottom navigation on phones. */
export function ConsoleLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;
  const items = NAV[user.role];
  // Leave the console first, so the route guard does not turn the sign-out into a "?next=" login prompt.
  const signOut = () => {
    navigate("/login", { replace: true });
    logout();
  };
  return (
    <div className={styles.shell}>
      <nav className={styles.sidebar} aria-label={user.role === "ADMIN" ? "Điều hướng Admin" : "Điều hướng Data Scientist"}>
        <Link to="/" className={styles.brand}>
          <span className={styles.logo}>
            <Icon name="bus" size={20} />
          </span>
          <span className={styles.brandText}>Smart Bus App</span>
        </Link>
        {items.map((item) => (
          <NavLink key={item.to} to={item.to} title={item.label}
            className={({ isActive }) =>
              [styles.item, isActive && !item.locked ? styles.itemActive : "", item.locked ? styles.itemLocked : ""].join(" ")}>
            <Icon name={item.icon} />
            <span className={styles.label}>{item.label}</span>
          </NavLink>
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

      <main className={styles.main}>
        <Outlet />
      </main>

      <nav className={styles.bottomNav} aria-label="Điều hướng trên điện thoại">
        {items.filter((item) => !item.locked).map((item) => (
          <NavLink key={item.to} to={item.to}
            className={({ isActive }) => `${styles.bottomItem} ${isActive ? styles.bottomActive : ""}`}>
            <span className={styles.bottomIcon}>
              <Icon name={item.icon} size={20} />
            </span>
            {item.short}
          </NavLink>
        ))}
        <button type="button" className={styles.bottomItem} onClick={signOut}>
          <span className={styles.bottomIcon}>
            <Icon name="logout" size={20} />
          </span>
          Đăng xuất
        </button>
      </nav>
    </div>
  );
}
