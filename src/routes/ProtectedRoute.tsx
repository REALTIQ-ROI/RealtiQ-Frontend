import { useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import LoadingState from '../components/ui/LoadingState';
import Button from '../components/ui/Button';
import { marketAuthPath, marketDestination } from '../hooks/useMarketAccessIntent';

interface ProtectedRouteProps {
  allowedRoles?: Array<'buyer' | 'owner' | 'proxy_inspector' | 'admin'>;
}

const ProtectedRoute = ({ allowedRoles }: ProtectedRouteProps) => {
  const { user, activeProfile, isAuthenticated, isLoading, profileError, refreshProfiles } = useAuth();
  const location = useLocation();
  const [retryingProfiles, setRetryingProfiles] = useState(false);

  const retryProfiles = async () => {
    if (retryingProfiles) return;
    setRetryingProfiles(true);
    try {
      await refreshProfiles();
    } catch {
      // The existing workspace error remains visible; the button becomes retryable again.
    } finally {
      setRetryingProfiles(false);
    }
  };

  if (isLoading) return <LoadingState label="Loading your workspace..." />;

  if (profileError) {
    return <main className="mx-auto max-w-xl p-8" role="alert">
      <h1 className="text-xl font-bold">Workspace unavailable</h1>
      <p className="mt-2">{profileError}</p>
      <Button type="button" className="mt-4" loading={retryingProfiles} loadingLabel="Retrying..." onClick={() => void retryProfiles()}>Retry</Button>
    </main>;
  }

  if (!isAuthenticated) {
    const marketRedirect = marketDestination(location.pathname + location.search + location.hash);
    return <Navigate to={marketAuthPath(marketRedirect ? '/register' : '/login', marketRedirect)} replace state={{ from: location }} />;
  }

  const profileRole = activeProfile?.kind === 'staff' ? (user?.role === 'admin' ? 'admin' : null)
    : activeProfile?.kind === 'buyer' ? 'buyer'
      : ['owner', 'agency', 'developer'].includes(activeProfile?.kind ?? '') ? 'owner'
        : activeProfile?.kind === 'proxy_inspector' ? 'proxy_inspector'
          : activeProfile ? null : user?.role;

  if (allowedRoles && user && (!profileRole || !allowedRoles.includes(profileRole))) {
    return <Navigate to="/dashboard" replace />;
  }

  // Admin role alone does not grant access to end-user workspaces. Admin Console
  // pages have explicit capability gates; only the role router and explicitly
  // capability-gated analytics entry may remain in the generic route group.
  if (!allowedRoles && user?.role === 'admin' && location.pathname !== '/dashboard' &&
    location.pathname !== '/analytics/property-market' && location.pathname !== '/analytics/property-market/access') {
    return <Navigate to="/dashboard/admin" replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
