import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { titleUploadService, type TitleUploadContract } from '../services/titleUploadService';

export const titleUploadBlocker = (reason: string) => {
  if (/AUTHENTICATOR|FACTOR|STEP_UP/i.test(reason)) return 'Set up your authenticator in account security to upload private documents.';
  if (/KYC|VERIFICATION|CONTACT|PHONE|EMAIL/i.test(reason)) return 'Complete the required account and profile verification before uploading.';
  if (/STORAGE|UNAVAILABLE|UNCONFIGURED/i.test(reason)) return 'Private document storage is temporarily unavailable.';
  if (/PERMISSION|PROFILE|SELLER|SIGNATORY/i.test(reason)) return 'Select a workspace authorized to issue property documents.';
  return 'Title document upload is currently unavailable for this workspace.';
};

export function useTitleUploadContract() {
  const { activeProfile, token } = useAuth();
  const profileId = activeProfile?.id ?? '';
  const [data, setData] = useState<TitleUploadContract | null>(null);
  const [loadedFor, setLoadedFor] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    let current = true;
    setData(null); setLoadedFor(''); setError('');
    if (!profileId || !token) { setLoading(false); return; }
    setLoading(true);
    titleUploadService.contract(profileId).then(result => {
      if (!current) return;
      if (result.currentProfile?.id !== profileId || !result.stagedUpload) {
        setError('The upload settings could not be matched to this workspace. Refresh and try again.');
        return;
      }
      setData(result); setLoadedFor(profileId);
    }).catch(() => { if (current) setError('Title upload settings could not be loaded. Try again.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [profileId, token, revision]);
  return { profileId, contract: loadedFor === profileId ? data : null, loading, error, refresh };
}
