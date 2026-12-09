import { Navigate, useRouteError, type RouteObject } from "react-router";

import { Alert } from "./components/ui";
import { ConsoleLayout } from "./layouts/ConsoleLayout";
import { PublicLayout } from "./layouts/PublicLayout";
import { ForbiddenPage } from "./pages/auth/ForbiddenPage";
import { LoginPage } from "./pages/auth/LoginPage";
import { RequireRole } from "./pages/auth/RequireRole";
import { NotFoundPage } from "./pages/NotFoundPage";
import { MapPage } from "./pages/public/MapPage";
import { RouteDetailPage } from "./pages/public/RouteDetailPage";
import { RouteSearchPage, StationSearchPage } from "./pages/public/SearchPages";
import { StationDetailPage } from "./pages/public/StationDetailPage";
import { VehiclePredictionPage } from "./pages/public/VehiclePredictionPage";

function RouteError() {
  const error = useRouteError();
  console.error(error);
  return (
    <div style={{ padding: 24, maxWidth: 560, margin: "48px auto" }} className="stack">
      <Alert tone="bad" title="Trang gặp lỗi khi hiển thị">Tải lại trang hoặc quay về bản đồ.</Alert>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Tải lại</button>
        <a href="/" className="btn btn-secondary">Về bản đồ</a>
      </div>
    </div>
  );
}

const routeEditor = async () => ({ Component: (await import("./pages/admin/RouteEditorPage")).RouteEditorPage });

/** Screens of the Figma file: Bus user (public), Admin and Data Scientist (console, loaded on demand). */
export const routes: RouteObject[] = [
  {
    errorElement: <RouteError />,
    children: [
      {
        element: <PublicLayout />,
        children: [
          { index: true, element: <MapPage /> },
          { path: "routes", element: <RouteSearchPage /> },
          { path: "routes/:routeId", element: <RouteDetailPage /> },
          { path: "vehicles/:plate", element: <VehiclePredictionPage /> },
          { path: "stations", element: <StationSearchPage /> },
          { path: "stations/:stationId", element: <StationDetailPage /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
      { path: "login", element: <LoginPage /> },
      {
        element: <RequireRole><ConsoleLayout /></RequireRole>,
        children: [{ path: "forbidden", element: <ForbiddenPage /> }],
      },
      {
        path: "admin",
        element: <RequireRole role="ADMIN"><ConsoleLayout /></RequireRole>,
        children: [
          { index: true, element: <Navigate to="data" replace /> },
          { path: "data", lazy: async () => ({ Component: (await import("./pages/admin/DataPage")).DataPage }) },
          { path: "routes/new", lazy: routeEditor },
          { path: "routes/:routeId", lazy: routeEditor },
          {
            path: "stops/new",
            lazy: async () => ({ Component: (await import("./pages/admin/RouteStopsEditorPage")).RouteStopsEditorPage }),
          },
          {
            path: "schedules/new",
            lazy: async () => ({ Component: (await import("./pages/admin/RouteScheduleEditorPage")).RouteScheduleEditorPage }),
          },
          {
            path: "routes/:routeId/stops/:direction",
            lazy: async () => ({ Component: (await import("./pages/admin/RouteStopsEditorPage")).RouteStopsEditorPage }),
          },
          {
            path: "routes/:routeId/schedules/:direction",
            lazy: async () => ({ Component: (await import("./pages/admin/RouteScheduleEditorPage")).RouteScheduleEditorPage }),
          },
          {
            path: "stations/new",
            lazy: async () => ({ Component: (await import("./pages/admin/StationEditorPage")).StationEditorPage }),
          },
          {
            path: "stations/:stationId",
            lazy: async () => ({ Component: (await import("./pages/admin/StationEditorPage")).StationEditorPage }),
          },
          { path: "imports", lazy: async () => ({ Component: (await import("./pages/admin/ImportsPage")).ImportsPage }) },
          { path: "test-sets", lazy: async () => ({ Component: (await import("./pages/admin/TestSetsPage")).TestSetsPage }) },
          {
            path: "test-sets/new",
            lazy: async () => ({ Component: (await import("./pages/admin/TestSetUploadPage")).TestSetUploadPage }),
          },
          {
            path: "test-sets/:testSetId",
            lazy: async () => ({ Component: (await import("./pages/admin/TestSetDetailPage")).TestSetDetailPage }),
          },
          { path: "results", lazy: async () => ({ Component: (await import("./pages/ds/ResultsPage")).ResultsPage }) },
          { path: "models", lazy: async () => ({ Component: (await import("./pages/admin/ModelsPage")).ModelsPage }) },
          { path: "streaming", lazy: async () => ({ Component: (await import("./pages/console/StreamingMonitorPage")).StreamingMonitorPage }) },
        ],
      },
      {
        path: "ds",
        element: <RequireRole role="DATA_SCIENTIST"><ConsoleLayout /></RequireRole>,
        children: [
          { index: true, element: <Navigate to="import" replace /> },
          { path: "import", lazy: async () => ({ Component: (await import("./pages/ds/ModelImportPage")).ModelImportPage }) },
          { path: "results", lazy: async () => ({ Component: (await import("./pages/ds/ResultsPage")).ResultsPage }) },
          { path: "streaming", lazy: async () => ({ Component: (await import("./pages/console/StreamingMonitorPage")).StreamingMonitorPage }) },
        ],
      },
    ],
  },
];
