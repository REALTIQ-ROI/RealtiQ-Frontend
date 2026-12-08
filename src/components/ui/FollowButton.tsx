import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/AuthContext';
import { group07Service } from '../../services/group07Service';

export default function FollowButton({ id, project = false }: { id: string; project?: boolean }) {
  const { isAuthenticated, activeProfile } = useAuth();
  const navigate = useNavigate();
  const [following, setFollowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const scope = `${activeProfile?.id ?? ''}:${project}:${id}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  useEffect(() => { setFollowing(false); setBusy(false); }, [scope]);
  const toggle = async () => {
    if (!isAuthenticated) { navigate('/login'); return; }
    if (busy) return;
    setBusy(true);
    try {
      if (project) { if (following) await group07Service.unfollowProject(id); else await group07Service.followProject(id); }
      else { if (following) await group07Service.unfollowProfile(id); else await group07Service.followProfile(id); }
      if (scopeRef.current === scope) setFollowing(!following);
    } catch (error) { if (scopeRef.current === scope) toast.error(error instanceof Error ? error.message : 'Unable to update this follow.'); }
    finally { if (scopeRef.current === scope) setBusy(false); }
  };
  return <button type="button" disabled={busy || activeProfile?.kind === 'admin'} onClick={() => void toggle()} className="min-h-11 shrink-0 rounded-lg border border-outline-variant/30 px-3 py-2 text-xs font-bold disabled:opacity-50">{busy ? 'Updating…' : following ? 'Following · Unfollow' : project ? 'Follow Project' : 'Follow'}</button>;
}
