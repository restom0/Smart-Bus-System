import { QueryClientContext } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { api, sessionStore } from "./api";
import type { CurrentUser, TokenResponse } from "./types";

interface AuthState {
  user: CurrentUser | null;
  login: (username: string, password: string) => Promise<CurrentUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

function restore(): CurrentUser | null {
  const session = sessionStore.read<TokenResponse>();
  if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
    sessionStore.clear();
    return null;
  }
  return session.user;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useContext(QueryClientContext);
  const [user, setUser] = useState<CurrentUser | null>(restore);

  const logout = useCallback(() => {
    sessionStore.clear();
    queryClient?.clear();
    setUser(null);
  }, [queryClient]);

  const login = useCallback(async (username: string, password: string) => {
    const session = await api<TokenResponse>("/api/v1/auth/login", { body: { username, password } });
    sessionStore.write(session);
    setUser(session.user);
    return session.user;
  }, []);

  useEffect(() => {
    window.addEventListener("smartbus:unauthorized", logout);
    return () => window.removeEventListener("smartbus:unauthorized", logout);
  }, [logout]);

  const value = useMemo(() => ({ user, login, logout }), [user, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth outside AuthProvider");
  return context;
}

export function homeFor(user: CurrentUser): string {
  return user.role === "ADMIN" ? "/admin/data" : "/ds/import";
}
