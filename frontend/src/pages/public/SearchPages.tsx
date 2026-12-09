import { useDeferredValue } from "react";
import { Link, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { ErrorAlert, RouteBadge, Spinner, usePageTitle } from "../../components/ui";
import { splitMatch } from "../../lib/format";
import { useRouteSearch, useStationMarkers, useStationSearch } from "../../lib/queries";
import styles from "./public.module.css";

function Highlight({ text, query }: { text: string; query: string }) {
  const parts = splitMatch(text, query);
  if (!parts) return <>{text}</>;
  return <>{parts[0]}<mark className={styles.match}>{parts[1]}</mark>{parts[2]}</>;
}

/** Result heading of the Figma search frames: "3 tuyến khớp “ben thanh”" or "0 kết quả cho “…”". */
function ResultHeading({ count, noun, query }: { count: number; noun: string; query: string }) {
  const q = query.trim();
  return (
    <h1 className={styles.resultHeading} aria-live="polite">
      {!q ? `Tất cả ${noun}` : count === 0 ? `0 kết quả cho “${q}”` : `${count} ${noun} khớp “${q}”`}
    </h1>
  );
}

/** FR-02: number or name, case and accent insensitive, at most 20 results (query from the header search). */
export function RouteSearchPage() {
  usePageTitle("Tìm tuyến");
  const [params] = useSearchParams();
  const query = useDeferredValue(params.get("q") ?? "");
  const routes = useRouteSearch(query);
  const markers = useStationMarkers();
  return (
    <MapSplit
      label="Tìm tuyến"
      panel={
        <>
          <ErrorAlert error={routes.error} onRetry={() => void routes.refetch()} />
          {routes.isPending ? <Spinner /> : (
            <>
              <ResultHeading count={routes.data?.length ?? 0} noun="tuyến" query={query} />
              {routes.data?.length === 0 ? (
                <div className={styles.emptyCard}>
                  <strong>Không tìm thấy tuyến</strong>
                  <span>
                    Không có tuyến nào có số hoặc tên chứa “{query.trim()}”. Thử nhập số tuyến (ví dụ 01) hoặc tên bến.
                  </span>
                </div>
              ) : (
                <ul className={styles.results} aria-label="Kết quả tìm tuyến">
                  {routes.data?.map((route) => (
                    <li key={route.id}>
                      <Link to={`/routes/${route.id}`} className={styles.resultCard}>
                        <RouteBadge code={route.code} />
                        <span className={styles.grow}>
                          <span className={styles.resultName}><Highlight text={route.name} query={query} /></span>
                          <span className={styles.resultMeta}>
                            {route.operatingStart && `${route.operatingStart} – ${route.operatingEnd}`}
                            {route.operatingStart && route.directionCount ? " · " : ""}
                            {route.directionCount ? `${route.directionCount} chiều` : ""}
                          </span>
                        </span>
                        <Icon name="next" size={16} color="var(--subtle)" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      }
      map={<TransitMap label="Bản đồ các trạm" stations={markers.data} legend={false} />}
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
          <ErrorAlert error={stations.error} onRetry={() => void stations.refetch()} />
          {stations.isPending ? <Spinner /> : (
            <>
              <ResultHeading count={stations.data?.length ?? 0} noun="trạm" query={query} />
              {stations.data?.length === 0 ? (
                <div className={styles.emptyCard}>
                  <strong>Không tìm thấy trạm</strong>
                  <span>
                    Không có trạm nào có tên chứa “{query.trim()}”. Kiểm tra lại tên trạm hoặc chọn trạm trực tiếp trên bản đồ.
                  </span>
                </div>
              ) : (
                <ul className={styles.results} aria-label="Kết quả tìm trạm">
                  {stations.data?.map((station, index) => (
                    <li key={station.id}>
                      <Link to={`/stations/${station.id}`} className={styles.resultCard}>
                        <span className={styles.letter}>{letter(index)}</span>
                        <span className={styles.grow}>
                          <span className={styles.resultName}><Highlight text={station.name} query={query} /></span>
                          <span className={styles.resultMeta}>
                            {station.routeCodes?.length ? `Tuyến ${station.routeCodes.join(" · ")}` : station.address}
                          </span>
                        </span>
                        <Icon name="next" size={16} color="var(--subtle)" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      }
      map={
        <TransitMap label="Bản đồ các trạm" stations={markers.data} legend={false}
          results={query.trim() ? stations.data?.map((station, index) => ({ ...station, letter: letter(index) })) : undefined} />
      }
    />
  );
}

function letter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}
