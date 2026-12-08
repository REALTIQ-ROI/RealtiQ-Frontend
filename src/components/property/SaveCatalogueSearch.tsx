import { useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/AuthContext';
import { personalisationService } from '../../services/personalisationService';
import { savedSearchFiltersFromUrl } from '../../utils/savedSearchQuery';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import FilterDrawer from '../ui/FilterDrawer';
import SavedSearchAlertsFields, { defaultSavedSearchAlerts } from './SavedSearchAlertsFields';

export default function SaveCatalogueSearch({ params, onClose }: { params: URLSearchParams; onClose: () => void }) {
  const { activeProfile } = useAuth();
  const profileRef = useRef(activeProfile?.id);
  profileRef.current = activeProfile?.id;
  const [name, setName] = useState('');
  const [alerts, setAlerts] = useState({ ...defaultSavedSearchAlerts });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy || !activeProfile) return;
    const profileId = activeProfile.id;
    setBusy(true); setError('');
    try {
      await personalisationService.createSearch({ name: name.trim(), filters: savedSearchFiltersFromUrl(params), alerts });
      if (profileRef.current !== profileId) return;
      toast.success('Search saved to this profile.'); onClose();
    } catch (raw) { if (profileRef.current === profileId) setError(apiErrorMessage(raw, 'Unable to save this search.')); }
    finally { setBusy(false); }
  };
  return <FilterDrawer open title="Save search" closeLabel="Close saved search" onClose={() => { if (!busy) onClose(); }} footer={<button form="save-project-search" type="submit" disabled={busy || !name.trim()} className="w-full rounded-lg bg-primary px-4 py-3 font-bold text-on-primary disabled:opacity-50">{busy ? 'Saving…' : 'Save search'}</button>}>
    <form id="save-project-search" onSubmit={(event) => void save(event)} className="space-y-5 p-5">
      <p className="text-sm text-secondary">Save your criteria and get optional alerts for matching properties, including project units.</p>
      <label className="block text-sm font-bold">Search name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} className="mt-2 w-full rounded-lg border p-3" /></label>
      <SavedSearchAlertsFields value={alerts} onChange={setAlerts} idPrefix="projects-saved-search" />
      {error ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{error}</p> : null}
    </form>
  </FilterDrawer>;
}
