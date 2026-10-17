import { Link, NavLink, Outlet } from "react-router";

import { Icon } from "../components/Icon";
import { homeFor, useAuth } from "../lib/auth";
import styles from "./PublicLayout.module.css";

/** Bus user screens: no login (FR-13). Header from the Figma "Bus user" frames. */
export function PublicLayout() {
  const { user } = useAuth();
  const navClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink;
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>
          <span className={styles.logo}>
            <Icon name="bus" size={20} />
          </span>
          Smart Bus App
        </Link>
        <Link to="/routes" className={styles.search}>
          <Icon name="search" />
          Tìm tuyến hoặc trạm
        </Link>
        <nav className={styles.nav} aria-label="Tra cứu">
          <NavLink to="/routes" className={navClass}>Tuyến</NavLink>
          <NavLink to="/stations" className={navClass}>Trạm</NavLink>
        </nav>
        <Link to={user ? homeFor(user) : "/login"} className={styles.adminLink}>
          {user ? "Vào trang quản trị" : "Đăng nhập quản trị"}
        </Link>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
