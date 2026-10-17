import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import { Alert, ErrorAlert } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { homeFor, useAuth } from "../../lib/auth";
import type { CurrentUser } from "../../lib/types";
import styles from "./auth.module.css";

/** Only console paths are accepted as a return target, so a crafted link cannot send users off-site. */
function safeNext(next: string | null, user: CurrentUser): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return homeFor(user);
  const prefix = user.role === "ADMIN" ? "/admin" : "/ds";
  return next.startsWith(prefix) ? next : homeFor(user);
}

/** FR-13: Admin and Data Scientist sign in; bus users never need an account. */
export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={safeNext(params.get("next"), user)} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const signedIn = await login(username.trim(), password);
      navigate(safeNext(params.get("next"), signedIn), { replace: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const fieldError = (field: string) => (error instanceof ApiError ? error.fieldError(field) : undefined);

  return (
    <div className={styles.split}>
      <section className={styles.brandPanel} aria-label="Giới thiệu">
        <Link to="/" className={styles.brand}>
          <span className={styles.logo}><Icon name="bus" size={24} /></span>
          Smart Bus App
        </Link>
        <svg className={styles.art} viewBox="0 0 520 260" aria-hidden="true">
          <path d="M10 210 C 120 200, 140 90, 230 90 S 350 30, 430 30" fill="none" stroke="#dbe7f3" strokeWidth="6" />
          <path d="M10 240 C 110 220, 200 180, 290 170 S 390 150, 430 100" fill="none" stroke="#f2a33a" strokeWidth="6" />
          {[[10, 210], [230, 90], [430, 30]].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="9" fill="#0b5fa5" stroke="#fff" strokeWidth="5" />
          ))}
          <circle cx="290" cy="170" r="9" fill="#0b5fa5" stroke="#f2a33a" strokeWidth="5" />
        </svg>
        <div className="stack" style={{ gap: 12 }}>
          <h1 className={styles.pitch}>Quản trị dữ liệu và mô hình dự đoán</h1>
          <p style={{ color: "#dbe7f3" }}>Dành cho Administrator và Data Scientist.</p>
        </div>
      </section>

      <section className={styles.formPanel}>
        <form className={styles.form} onSubmit={submit} noValidate>
          <h2 className="page-title" style={{ fontSize: 26 }}>Đăng nhập</h2>
          {error instanceof ApiError && error.status === 401 ? (
            <Alert tone="bad" title="Sai tên đăng nhập hoặc mật khẩu" />
          ) : error instanceof ApiError && error.status === 422 ? null : <ErrorAlert error={error} />}
          <label className="field">
            Tên đăng nhập
            <input className="input" name="username" autoComplete="username" placeholder="ten.dang.nhap"
              value={username} onChange={(e) => setUsername(e.target.value)} aria-invalid={Boolean(fieldError("username"))} />
            {fieldError("username") && <span className="field-error">{fieldError("username")}</span>}
          </label>
          <label className="field">
            Mật khẩu
            <input className="input" name="password" type="password" autoComplete="current-password"
              value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(fieldError("password"))} />
            {fieldError("password") && <span className="field-error">{fieldError("password")}</span>}
          </label>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? "Đang đăng nhập…" : "Đăng nhập"}
          </button>
          <div className={styles.divider}>hoặc</div>
          <Link to="/" className="btn btn-secondary btn-block" style={{ color: "var(--ink)" }}>
            Tra cứu xe buýt không cần đăng nhập
          </Link>
        </form>
      </section>
    </div>
  );
}
