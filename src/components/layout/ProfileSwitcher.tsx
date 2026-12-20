import { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { type AccountProfileSummary } from '../../services/profileService';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import AddProfileDialog from './AddProfileDialog';

const workspaceHome = (kind: string) => {
  if (kind === 'buyer') return '/dashboard/buyer';
  if (kind === 'owner' || kind === 'agency' || kind === 'developer') return '/dashboard/landlord';
  return '/dashboard/partner-workspace';
};

export default function ProfileSwitcher({ allowCreate = true }: { allowCreate?: boolean }) {
  const { user, profiles, activeProfile, switchProfile } = useAuth();
  const [adding, setAdding] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState('');
  if (user?.role === 'admin' || !activeProfile) return null;
  const canCreate = allowCreate && Boolean(user) && activeProfile.kind !== 'staff';

  const openProfile = async (profile: AccountProfileSummary) => {
    setSwitching(true); setError('');
    try {
      await switchProfile(profile.id);
      window.location.assign(workspaceHome(profile.kind));
    } finally { setSwitching(false); }
  };

  return <div className="relative flex min-w-0 items-center gap-2 text-xs">
    {profiles.length > 1 ? <>
      <label className="sr-only" htmlFor="active-profile">Active profile</label>
      <select id="active-profile" className="max-w-40 rounded-lg border border-outline-variant/20 bg-white px-2 py-2 text-sm sm:max-w-48"
        value={activeProfile.id} disabled={switching} onChange={(event) => {
          const profile = profiles.find((item) => item.id === event.target.value);
          if (profile) void openProfile(profile).catch((raw) => setError(apiErrorMessage(raw, 'We could not open this workspace. Please try again.')));
        }}>
        {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
      </select>
    </> : <span className="max-w-40 truncate text-sm font-semibold text-on-surface sm:max-w-48" title={activeProfile.name}>{activeProfile.name}</span>}
    {error ? <span className="absolute right-0 top-full z-50 mt-2 max-w-64 rounded-lg border border-red-200 bg-white p-2 text-xs text-red-700 shadow-lg" role="alert">{error}</span> : null}
    {canCreate ? <button type="button" aria-label="Add another profile" title="Add another profile" onClick={() => { setError(''); setAdding(true); }}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-outline-variant/30 bg-white text-lg font-medium text-secondary transition hover:bg-surface-container-low hover:text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">+</button> : null}
    {adding && canCreate ? <AddProfileDialog onClose={() => setAdding(false)} onOpen={openProfile} /> : null}
  </div>;
}
