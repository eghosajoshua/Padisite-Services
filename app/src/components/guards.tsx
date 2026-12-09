/**
 * Route guards: RequireAuth (customers) and RequireStaff (admin/staff); both return you to the
 * page you asked for after sign-in.
 */
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Skeleton } from './ui';

const Loading = () => <div className="mx-auto max-w-3xl space-y-3 p-8"><Skeleton className="h-8 w-48 shrink-0" /><Skeleton className="h-40" /></div>;

export function RequireAuth() {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return <Outlet />;
}

export function RequireStaff() {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  // Remember the exact admin page (and query) so sign-in returns there, not to /admin.
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (user.role === 'customer') return <Navigate to="/account" replace />;
  return <Outlet />;
}
