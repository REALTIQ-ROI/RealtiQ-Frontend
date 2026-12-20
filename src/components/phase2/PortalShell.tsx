import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import BuyerPortalLayout from '../layout/BuyerPortalLayout';
import LandlordPortalLayout from '../layout/LandlordPortalLayout';
import AdminLayout from '../layout/AdminLayout';
export default function PortalShell({ children }: { children: ReactNode }) {
  const { user, activeProfile } = useAuth();
  const { pathname } = useLocation();
  const ownerActive = pathname.startsWith('/dashboard/notifications')
    ? 'notifications'
    : pathname.startsWith('/messages')
      ? 'messages'
      : 'overview';
  if (activeProfile?.kind === 'staff' || (!activeProfile && user?.role === 'admin')) return <AdminLayout>{children}</AdminLayout>;
  if (activeProfile ? ['owner', 'agency', 'developer'].includes(activeProfile.kind) : user?.role === 'owner') return <LandlordPortalLayout active={ownerActive} title='Marketplace'>{children}</LandlordPortalLayout>;
  return <BuyerPortalLayout pageTitle='Marketplace'>{children}</BuyerPortalLayout>;
}
