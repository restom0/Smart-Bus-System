import { useDeferredValue } from "react";
import { Link, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { EmptyState, ErrorAlert, RouteBadge, Spinner, usePageTitle } from "../../components/ui";
import { useRouteSearch, useStationMarkers, useStationSearch } from "../../lib/queries";
import styles from "./public.module.css";

function SearchInput({ label, placeholder }: { label: string; placeholder: string }) {
  const [params, setParams] = useSearchParams();
  return (
    <label className="search-box">
      <Icon name="search" color="var(--muted)" />
      <span className="sr-only">{label}</span>
      <input
        type="search"
        autoFocus
        value={params.get("q") ?? ""}
        placeholder={placeholder}
        onChange={(event) => setParams(event.target.value ? { q: event.target.value } : {}, { replace: true })}
      />
    </label>
  );
}

/** FR-02: number or name, case and accent insensitive, at most 20 results. */
export function RouteSearchPage() {
  usePageTitle("Tìm tuyến");
  const [params] = useSearchParams();
  const query = useDeferredValue(params.get("q") ?? "");
  const routes = useRouteSearch(query);
  const fallbackStations = useStationSearch(query.trim() && routes.data?.length === 0 ? query : "");
  const markers = useStationMarkers();
  const matchingStations = query.trim() && routes.data?.length === 0 ? (fallbackStations.data ?? []) : [];
  return (
    <MapSplit
      label="Tìm tuyến"
      panel={
        <>
          <div className="spread">
            <h1 className={styles.title}>Tìm tuyến</h1>
            <Link to="/stations" className="btn btn-secondary btn-sm">Tìm trạm</Link>
          </div>
          <SearchInput label="Số hoặc tên tuyến" placeholder="Nhập số hoặc tên tuyến, ví dụ 01 hoặc Bến Thành" />
          <ErrorAlert error={routes.error} onRetry={() => void routes.refetch()} />
          {routes.isPending ? <Spinner /> : routes.data?.length === 0 ? (
            <div className="stack" style={{ gap: 12 }}>
              <EmptyState title="Không tìm thấy tuyến">Thử số tuyến hoặc tên khác.</EmptyState>
              {matchingStations.length > 0 && (
                <div className="stack" style={{ gap: 8 }}>
                  <span className={styles.small}>Có {matchingStations.length} trạm khớp từ khóa “{query}”:</span>
                  <ul className={styles.list} aria-label="Trạm khớp từ khóa">
                    {matchingStations.slice(0, 5).map((station) => (
                      <li key={station.id}>
                        <Link to={`/stations/${station.id}`} className={styles.listLink}>
                          <span className="empty-icon" style={{ width: 32, height: 32 }}><Icon name="pin" /></span>
                          <span className={styles.grow}>
                            <span style={{ fontWeight: 600 }}>{station.name}</span>
                            {station.address && <span className={styles.small}>{station.address}</span>}
                          </span>
                          <Icon name="next" color="var(--subtle)" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <ul className={styles.list} aria-label="Kết quả tìm tuyến">
              {routes.data?.map((route) => (
                <li key={route.id}>
                  <Link to={`/routes/${route.id}`} className={styles.listLink}>
                    <RouteBadge code={route.code} />
                    <span className={styles.grow}>
                      <span style={{ fontWeight: 600 }}>{route.name}</span>
                      {route.operatingStart && (
                        <span className={`${styles.small} mono`}>{route.operatingStart} – {route.operatingEnd}</span>
                      )}
                    </span>
                    <Icon name="next" color="var(--subtle)" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      }
      map={<TransitMap label="Bản đồ các trạm" stations={markers.data} />}
    />
  );
}

/** FR-03: station name search; choosing one opens the station on the map (FR-05). */
export function StationSearchPage() {
  usePageTitle("Tìm trạm");
  const [params] = useSearchParams();
  const query = useDeferredValue(params.get("q") ?? "");
  const stations = useStationSearch(query);
  const markers = useStationMarkers();
  return (
    <MapSplit
      label="Tìm trạm"
      panel={
        <>
          <div className="spread">
            <h1 className={styles.title}>Tìm trạm</h1>
            <Link to="/routes" className="btn btn-secondary btn-sm">Tìm tuyến</Link>
          </div>
          <SearchInput label="Tên trạm" placeholder="Nhập tên trạm, ví dụ Chợ Lớn" />
          <ErrorAlert error={stations.error} onRetry={() => void stations.refetch()} />
          {stations.isPending ? <Spinner /> : stations.data?.length === 0 ? (
            <EmptyState icon="pin" title="Không tìm thấy trạm">Thử tên trạm khác.</EmptyState>
          ) : (
            <ul className={styles.list} aria-label="Kết quả tìm trạm">
              {stations.data?.map((station) => (
                <li key={station.id}>
                  <Link to={`/stations/${station.id}`} className={styles.listLink}>
                    <span className="empty-icon" style={{ width: 36, height: 36 }}><Icon name="pin" /></span>
                    <span className={styles.grow}>
                      <span style={{ fontWeight: 600 }}>{station.name}</span>
                      {station.address && <span className={styles.small}>{station.address}</span>}
                    </span>
                    <Icon name="next" color="var(--subtle)" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      }
      map={<TransitMap label="Bản đồ các trạm" stations={markers.data} />}
    />
  );
}
