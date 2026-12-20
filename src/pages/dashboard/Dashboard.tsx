import { Navigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

const Dashboard = () => {
  const { user, activeProfile } = useAuth();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const kind = activeProfile?.kind ?? user.role;

  if (kind === 'staff' || (!activeProfile && user.role === 'admin')) {
    return <Navigate to="/dashboard/admin" replace />;
  }

  if (kind === 'owner' || kind === 'agency' || kind === 'developer') {
    return <Navigate to="/dashboard/landlord" replace />;
  }

  if (kind === 'proxy_inspector') {
    return <Navigate to="/proxy/tasks" replace />;
  }

  if (kind === 'buyer') return <Navigate to="/dashboard/buyer" replace />;
  return <Navigate to="/dashboard/partner-workspace" replace />;
};

export default Dashboard;
