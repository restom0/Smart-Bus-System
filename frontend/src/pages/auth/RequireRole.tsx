import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

import { useAuth } from "../../lib/auth";
import type { Role } from "../../lib/types";

/** Console guard (FR-13): no session goes to login, the wrong role goes to "Không có quyền thực hiện". */
export function RequireRole({ role, children }: { role?: Role; children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (role && user.role !== role) {
    return <Navigate to="/forbidden" replace />;
  }
  return children;
}
