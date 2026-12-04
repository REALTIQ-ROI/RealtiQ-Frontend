import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import type { PublicProviderAvailability, VirtualTourProvider, VirtualTourSummary } from '../../types/virtualTour';
import { virtualTourService } from '../../services/virtualTourService';
import { ApiRequestError } from '../../lib/axios';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import Button from '../ui/Button';

interface Props {
  propertyId: string;
  summary?: VirtualTourSummary;
  providerOverride?: VirtualTourProvider | null;
  version?: number;
  onUpdated: () => Promise<unknown> | unknown;
}

const VirtualTourManagement = ({ propertyId, summary, providerOverride, version, onUpdated }: Props) => {
  const [availability, setAvailability] = useState<PublicProviderAvailability | null>(null);
  const [workId, setWorkId] = useState('');
  const [workUrl, setWorkUrl] = useState('');
  const [vrUrl, setVrUrl] = useState('');
  const [modelSid, setModelSid] = useState('');
  const [showcaseUrl, setShowcaseUrl] = useState('');
  const [override, setOverride] = useState<VirtualTourProvider | ''>(providerOverride ?? '');
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    virtualTourService.getVirtualTourProviders().then(setAvailability).catch(() => setAvailability(null));
  }, []);

  useEffect(() => setOverride(providerOverride ?? ''), [providerOverride]);

  const finish = async (message: string) => {
    toast.success(message);
    await onUpdated();
  };
  const fail = (raw: unknown) => {
    if (raw instanceof ApiRequestError && raw.status === 409) {
      void onUpdated();
      toast.error('This property changed. Latest values were reloaded; review them before saving again.');
      return;
    }
    toast.error(apiErrorMessage(raw, 'Could not update the tour settings. Try again.'));
  };
  const versionBody = typeof version === 'number' ? { expectedVersion: version } : {};

  const saveRealsee = async (event: FormEvent) => {
    event.preventDefault();
    if (!workId.trim()) { toast.error('Enter the Realsee tour reference.'); return; }
    setSaving('realsee');
    try {
      await virtualTourService.configurePropertyRealsee(propertyId, { workId: workId.trim(), ...(workUrl.trim() ? { workUrl: workUrl.trim() } : {}), ...(vrUrl.trim() ? { vrUrl: vrUrl.trim() } : {}), ...versionBody });
      await finish('Realsee tour details saved.');
    } catch (raw) { fail(raw); } finally { setSaving(null); }
  };

  const saveMatterport = async (event: FormEvent) => {
    event.preventDefault();
    if (modelSid.trim().length !== 11) { toast.error('The Matterport tour reference must be 11 characters.'); return; }
    setSaving('matterport');
    try {
      await virtualTourService.configurePropertyMatterport(propertyId, { modelSid: modelSid.trim(), ...(showcaseUrl.trim() ? { showcaseUrl: showcaseUrl.trim() } : {}), ...versionBody });
      await finish('Matterport tour details saved.');
    } catch (raw) { fail(raw); } finally { setSaving(null); }
  };

  const disable = async (provider: VirtualTourProvider) => {
    setSaving(`disable-${provider}`);
    try {
      if (provider === 'realsee') await virtualTourService.configurePropertyRealsee(propertyId, { enabled: false, ...versionBody });
      else await virtualTourService.configurePropertyMatterport(propertyId, { enabled: false, ...versionBody });
      await finish(`${provider === 'realsee' ? 'Realsee' : 'Matterport'} has been turned off. Its saved details remain available if you turn it on again.`);
    } catch (raw) { fail(raw); } finally { setSaving(null); }
  };

  const saveOverride = async () => {
    setSaving('override');
    try {
      await virtualTourService.setPropertyVirtualTourProvider(propertyId, { provider: override || null, ...versionBody });
      await finish(override ? 'Tour service preference saved.' : 'This property will use its project or website tour service.');
    } catch (raw) { fail(raw); } finally { setSaving(null); }
  };

  const canChoose = (provider: VirtualTourProvider) => Boolean(
    availability?.enabled && availability.providers[provider].enabled && summary?.providers[provider].enabled && summary.providers[provider].status === 'ready',
  );

  return <section className="mt-12 rounded-xl border border-outline-variant/10 bg-white p-6" aria-labelledby="virtual-tour-management-heading">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="virtual-tour-management-heading" className="text-2xl font-black">Virtual tour</h2><p className="mt-1 text-sm text-secondary">Choose the tour shown on this property. This does not change viewing bookings.</p></div>
      <span className="rounded-full bg-surface-container-low px-3 py-1 text-xs font-bold">{summary?.resolvedProvider ? `Tour shown: ${summary.resolvedProvider}` : 'Tour unavailable'}{summary?.fallbackUsed ? ' · Another available tour is shown instead.' : ''}</span>
    </div>
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <form onSubmit={(event) => void saveRealsee(event)} className="space-y-3 rounded-xl bg-surface-container-low p-5">
        <h3 className="font-black">Realsee Five</h3>
        <input aria-label="Realsee tour reference" className="w-full rounded-lg border border-outline-variant/20 bg-white px-3 py-2" placeholder="Enter the Realsee tour reference" value={workId} onChange={(event) => setWorkId(event.target.value)} />
        <input aria-label="Realsee tour link" className="w-full rounded-lg border border-outline-variant/20 bg-white px-3 py-2" placeholder="Paste the private Realsee tour link" value={workUrl} onChange={(event) => setWorkUrl(event.target.value)} type="url" />
        <input aria-label="Realsee VR URL" className="w-full rounded-lg border border-outline-variant/20 bg-white px-3 py-2" placeholder="VR link (optional)" value={vrUrl} onChange={(event) => setVrUrl(event.target.value)} type="url" />
        <p className="text-xs text-secondary">The tour will appear after you add the private link supplied by Realsee.</p>
        <div className="flex gap-2"><Button type="submit" loading={saving === 'realsee'}>Save Realsee</Button><Button type="button" variant="secondary" loading={saving === 'disable-realsee'} onClick={() => void disable('realsee')}>Disable</Button></div>
      </form>
      <form onSubmit={(event) => void saveMatterport(event)} className="space-y-3 rounded-xl bg-surface-container-low p-5">
        <h3 className="font-black">Matterport Showcase</h3>
        <input aria-label="Matterport tour reference" className="w-full rounded-lg border border-outline-variant/20 bg-white px-3 py-2" placeholder="Enter the 11-character tour reference" value={modelSid} onChange={(event) => setModelSid(event.target.value)} minLength={11} maxLength={11} />
        <input aria-label="Matterport Showcase URL" className="w-full rounded-lg border border-outline-variant/20 bg-white px-3 py-2" placeholder="Showcase URL (optional)" value={showcaseUrl} onChange={(event) => setShowcaseUrl(event.target.value)} type="url" />
        <p className="text-xs text-secondary">We’ll check whether this tour is ready after you save it.</p>
        <div className="flex gap-2"><Button type="submit" loading={saving === 'matterport'}>Save Matterport</Button><Button type="button" variant="secondary" loading={saving === 'disable-matterport'} onClick={() => void disable('matterport')}>Disable</Button></div>
      </form>
    </div>
    <div className="mt-6 rounded-xl border border-outline-variant/10 p-5">
      <h3 className="font-black">Tour service for this property</h3>
      <p className="mb-3 text-xs text-secondary">Choose which tour to show when more than one is available. This does not add a new tour.</p>
      <div className="flex flex-wrap gap-2"><select aria-label="Tour to show on this property" value={override} onChange={(event) => setOverride(event.target.value as VirtualTourProvider | '')} className="rounded-lg border border-outline-variant/20 px-3 py-2"><option value="">Use the project or website choice</option><option value="realsee" disabled={!canChoose('realsee')}>Realsee</option><option value="matterport" disabled={!canChoose('matterport')}>Matterport</option></select><Button type="button" loading={saving === 'override'} onClick={() => void saveOverride()}>Save choice</Button></div>
    </div>
  </section>;
};

export default VirtualTourManagement;
