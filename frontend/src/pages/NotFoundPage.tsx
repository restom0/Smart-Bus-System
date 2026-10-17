import { Link } from "react-router";

import { EmptyState } from "../components/ui";

export function NotFoundPage() {
  return (
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div className="stack" style={{ alignItems: "center" }}>
        <EmptyState icon="route" title="Không tìm thấy trang">Đường dẫn không tồn tại hoặc đã thay đổi.</EmptyState>
        <Link to="/" className="btn btn-primary">Về bản đồ</Link>
      </div>
    </div>
  );
}
