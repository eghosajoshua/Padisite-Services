/**
 * Current user + CSRF token. Clears cached data on every sign-in/out so accounts never see each
 * other's data.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { api, setCsrfToken } from '../api/client';
import { clearCartQuoteCache } from '../hooks/useCartQuote';
import { clearFetchCache } from '../hooks/useFetch';

export interface User {
  id: number; email: string; name: string | null; phone: string | null;
  role: 'customer' | 'staff' | 'admin'; status: string; emailVerified: boolean; hasPassword: boolean;
}
interface AuthState {
  user: User | null; loading: boolean;
  login(email: string, password: string): Promise<User>;
  logout(): Promise<void>;
  setUser(u: User): void;
}
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ user: User | null; csrfToken: string | null }>('/auth/me')
      .then((r) => { clearFetchCache(); clearCartQuoteCache(); setCsrfToken(r.csrfToken); setUserState(r.user); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ user: User; csrfToken: string }>('/auth/login', { method: 'POST', body: { email, password } });
    clearFetchCache();
    clearCartQuoteCache();
    setCsrfToken(r.csrfToken); setUserState(r.user);
    return r.user;
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    clearFetchCache();
    clearCartQuoteCache();
    setCsrfToken(null); setUserState(null);
  }, []);

  const setUser = useCallback((nextUser: User) => {
    clearFetchCache();
    clearCartQuoteCache();
    setUserState(nextUser);
  }, []);

  const value = useMemo(() => ({ user, loading, login, logout, setUser }), [user, loading, login, logout, setUser]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth must be used inside AuthProvider');
  return c;
};
