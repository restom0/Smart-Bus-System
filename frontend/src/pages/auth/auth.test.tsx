import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";

import { Estimate } from "../../components/ui";
import { sessionStore } from "../../lib/api";
import { AuthProvider } from "../../lib/auth";
import type { Role, TokenResponse } from "../../lib/types";
import { ForbiddenPage } from "./ForbiddenPage";
import { LoginPage } from "./LoginPage";
import { RequireRole } from "./RequireRole";

function signIn(role: Role) {
  const session: TokenResponse = {
    accessToken: "test-token",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    user: { username: role === "ADMIN" ? "admin" : "scientist", displayName: "Tester", role },
  };
  sessionStore.write(session);
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/login", element: <LoginPage /> },
      { path: "/forbidden", element: <RequireRole><ForbiddenPage /></RequireRole> },
      { path: "/admin/data", element: <RequireRole role="ADMIN"><h1>Dữ liệu xe buýt</h1></RequireRole> },
      { path: "/ds/import", element: <RequireRole role="DATA_SCIENTIST"><h1>Nhập mô hình</h1></RequireRole> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return router;
}

describe("console access (FR-13)", () => {
  it("sends visitors without a session to the login page and remembers the target", () => {
    const router = renderAt("/admin/data");
    expect(screen.getByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?next=%2Fadmin%2Fdata");
  });

  it("shows 'Không có quyền thực hiện' when a Data Scientist opens an Admin screen (AC-24)", () => {
    signIn("DATA_SCIENTIST");
    renderAt("/admin/data");
    expect(screen.getByRole("heading", { name: "Không có quyền thực hiện" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Về Kết quả đánh giá" })).toHaveAttribute("href", "/ds/results");
  });

  it("lets the Admin in", () => {
    signIn("ADMIN");
    renderAt("/admin/data");
    expect(screen.getByRole("heading", { name: "Dữ liệu xe buýt" })).toBeInTheDocument();
  });

  it("returns to the page that was opened before signing in (AC-22)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      accessToken: "t",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { username: "admin", displayName: "Quản trị viên", role: "ADMIN" },
    }), { status: 200 }));
    const router = renderAt("/admin/data");
    expect(router.state.location.pathname).toBe("/login");
    fireEvent.change(screen.getByLabelText("Tên đăng nhập"), { target: { value: "admin" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    expect(await screen.findByRole("heading", { name: "Dữ liệu xe buýt" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/data");
  });

  it("explains a wrong password and goes to the role's home after signing in", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "INVALID_CREDENTIALS", message: "x" }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        accessToken: "t",
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        user: { username: "scientist", displayName: "Nhà khoa học dữ liệu", role: "DATA_SCIENTIST" },
      }), { status: 200 }));
    const router = renderAt("/login");
    fireEvent.change(screen.getByLabelText("Tên đăng nhập"), { target: { value: "scientist" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    expect(await screen.findByText("Sai tên đăng nhập hoặc mật khẩu")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    expect(await screen.findByRole("heading", { name: "Nhập mô hình" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/ds/import");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/auth/login", expect.objectContaining({ method: "POST" }));
  });
});

describe("Estimate (BR-03, BR-05, BR-06)", () => {
  it("shows minutes, arrival and the unavailable state", () => {
    const { rerender } = render(<Estimate state="MINUTES" minutes={7} eta="10:42" />);
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText(/Đến\s*10:42/)).toBeInTheDocument();
    rerender(<Estimate state="ARRIVING" minutes={0} eta={null} />);
    expect(screen.getByText("Xe sắp đến")).toBeInTheDocument();
    rerender(<Estimate state="UNAVAILABLE" minutes={null} eta={null} />);
    expect(screen.getByText("Chưa thể dự đoán")).toBeInTheDocument();
  });
});
