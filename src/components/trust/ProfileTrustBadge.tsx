import { normalizeProfileTrust, type ProfileTrust } from '../../types/profileTrust';
import { profileTrustReasons } from '../../utils/profileTrustDiagnostics';

export default function ProfileTrustBadge({ trust, tier, kind, context = 'public', detail = false }: {
  trust?: ProfileTrust | null;
  tier?: string | null;
  kind?: string | null;
  context?: 'public' | 'own' | 'relationship';
  detail?: boolean;
}) {
  const profileKind = kind?.trim().toLowerCase();
  if (profileKind === 'staff' || profileKind === 'admin' || (profileKind === 'buyer' && context === 'public')) return null;
  const value = normalizeProfileTrust(trust, tier);
  if (!value) return detail ? <span className="text-sm text-secondary">{profileTrustReasons(trust).join(' ') || 'Trust details currently unavailable'}</span> : null;
  return <span className="inline-flex items-center rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900" aria-label={`${value === 'new' ? 'New' : value} profile trust tier`}>
    {value === 'new' ? 'New to REALTIQ' : `${value[0].toUpperCase()}${value.slice(1)} trust tier`}
  </span>;
}
