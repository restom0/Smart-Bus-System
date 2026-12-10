import { useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";

import { Icon } from "../components/Icon";
import styles from "./PublicLayout.module.css";

/** Bus user screens: no login (FR-13). Header from Figma "Bus user" frames (real search input + Tuyến/Trạm tabs, no admin link). */
export function PublicLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const isStations = location.pathname.startsWith("/stations");
  const isSearchPage = location.pathname === "/routes" || location.pathname === "/stations";
  const urlQuery = new URLSearchParams(location.search).get("q") ?? "";
  const [draft, setDraft] = useState("");
  // The search only covers the selected tab: route pages (and the map home) search routes, station pages stations.
  const placeholder = isStations ? "Tìm trạm theo tên hoặc mã trạm" : "Tìm tuyến theo số hoặc tên tuyến";
  const query = isSearchPage ? urlQuery : draft;

  const navClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink;

  const onQueryChange = (next: string) => {
    setDraft(next);
    if (isSearchPage) {
      const target = isStations ? "/stations" : "/routes";
      navigate(next.trim() ? `${target}?q=${encodeURIComponent(next)}` : target, { replace: true });
    }
  };

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    const target = isStations ? "/stations" : "/routes";
    navigate(trimmed ? `${target}?q=${encodeURIComponent(trimmed)}` : target);
  };

  return (
    <div className={styles.shell}>
      <a href="#main-content" className="skip-link">Bỏ qua đến nội dung chính</a>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>
          <span className={styles.logo}>
            <Icon name="bus" size={20} />
          </span>
          Smart Bus App
        </Link>
        <form className={styles.search} role="search" onSubmit={onSearch}>
          <Icon name="search" />
          <label className="sr-only" htmlFor="header-search">{placeholder}</label>
          <input
            id="header-search"
            type="search"
            className={styles.searchInput}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={placeholder}
          />
        </form>
        <nav className={styles.nav} aria-label="Tra cứu">
          <NavLink to={query.trim() ? `/routes?q=${encodeURIComponent(query.trim())}` : "/routes"} className={({ isActive }) => navClass({ isActive: isActive || location.pathname.startsWith("/vehicles") })}>Tuyến</NavLink>
          <NavLink to={query.trim() ? `/stations?q=${encodeURIComponent(query.trim())}` : "/stations"} className={navClass}>Trạm</NavLink>
        </nav>
      </header>
      <main id="main-content" className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
