import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AdminLayout from '../../../components/layout/AdminLayout';
import Button from '../../../components/ui/Button';
import ErrorState from '../../../components/ui/ErrorState';
import LoadingState from '../../../components/ui/LoadingState';
import { virtualTourService, type AdminVirtualTourListParams } from '../../../services/virtualTourService';
import type { AdminVirtualTourListResponse, ProviderHealthResponse, VirtualTourProvider, VirtualTourStatus } from '../../../types/virtualTour';

const tourStatusLabel = (value: string) => ({
  not_configured: 'Not set up', processing: 'Preparing', ready: 'Ready', failed: 'Needs attention', disabled: 'Unavailable',
}[value] ?? value.replaceAll('_', ' '));

const tourProviderLabel = (value: string | null | undefined) => value === 'realsee' ? 'Realsee' : value === 'matterport' ? 'Matterport' : 'None selected';

const AdminVirtualTours = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [result, setResult] = useState<AdminVirtualTourListResponse | null>(null);
  const [health, setHealth] = useState<ProviderHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const queryKey = searchParams.toString();
  const params: AdminVirtualTourListParams = useMemo(() => {
    const query = new URLSearchParams(queryKey);
    return {
      provider: (query.get('provider') || undefined) as VirtualTourProvider | undefined,
      status: (query.get('status') || undefined) as VirtualTourStatus | undefined,
      project: query.get('project') || undefined,
      property: query.get('property') || undefined,
      owner: query.get('owner') || undefined,
      page: Number(query.get('page') || 1), limit: 20,
    };
  }, [queryKey]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setResult(null);
    setError(null);
    virtualTourService.listAdminVirtualTours(params)
      .then((items) => { if (active) setResult(items); })
      .catch((raw: unknown) => { if (active) setError(raw instanceof Error ? raw.message : 'Unable to load virtual tours.'); })
      .finally(() => { if (active) setLoading(false); });
    virtualTourService.getAdminVirtualTourProviderHealth()
      .then((providerHealth) => { if (active) { setHealth(providerHealth); setHealthError(null); } })
      .catch((raw: unknown) => { if (active) { setHealth(null); setHealthError(raw instanceof Error ? raw.message : 'Unable to load provider health.'); } });
    return () => { active = false; };
  }, [params, refreshVersion]);
  const load = () => { setLoading(true); setRefreshVersion((value) => value + 1); };
  const update = (key: string, value: string) => { const next = new URLSearchParams(searchParams); if (value) next.set(key, value); else next.delete(key); if (key !== 'page') next.set('page', '1'); setSearchParams(next); };
  return <AdminLayout><main className="mx-auto max-w-7xl space-y-6 p-8">
    <header><p className="text-xs font-bold uppercase tracking-widest text-secondary">Tour services</p><h1 className="text-3xl font-black">Virtual Tours</h1></header>
    {health ? <section className="grid gap-4 md:grid-cols-2">{(['realsee', 'matterport'] as const).map((provider) => { const item = health[provider]; const state = item.reachable === null ? 'Checked when a tour is opened' : item.reachable ? 'Available' : item.configured ? 'Set up but unavailable' : 'Not set up'; return <div key={provider} className="rounded-xl bg-white p-5"><p className="font-black">{tourProviderLabel(provider)}</p><p className="text-sm text-secondary">{state}</p></div>; })}</section> : null}
    {healthError ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Tour service status is unavailable: {healthError}</p> : null}
    <section className="grid gap-3 rounded-xl bg-white p-5 md:grid-cols-5">
      <select aria-label="Tour service" value={params.provider ?? ''} onChange={(event) => update('provider', event.target.value)} className="rounded-lg border p-2"><option value="">All tour services</option><option value="realsee">Realsee</option><option value="matterport">Matterport</option></select>
      <select aria-label="Tour status" value={params.status ?? ''} onChange={(event) => update('status', event.target.value)} className="rounded-lg border p-2"><option value="">All tour statuses</option>{['not_configured','processing','ready','failed','disabled'].map((status) => <option key={status} value={status}>{tourStatusLabel(status)}</option>)}</select>
      {[['project','Project name'],['property','Property reference'],['owner','Owner name']].map(([key, label]) => <input key={key} aria-label={label} placeholder={label} defaultValue={searchParams.get(key) ?? ''} onBlur={(event) => update(key, event.target.value.trim())} className="rounded-lg border p-2" />)}
    </section>
    {loading ? <LoadingState label="Loading virtual tours..." /> : error ? <ErrorState message={error} onRetry={load} /> : <section className="overflow-x-auto rounded-xl bg-white"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-4">Property</th><th>Project</th><th>Owner</th><th>Tour service</th><th>Status</th><th /></tr></thead><tbody>{result?.items.map((item) => <tr key={item.property.id} className="border-b border-outline-variant/10"><td className="p-4"><strong>{item.property.title}</strong><br/><span className="text-xs text-secondary">{item.property.publicReference}</span></td><td>{item.project?.name ?? '—'}</td><td>{item.owner?.name ?? '—'}</td><td>{tourProviderLabel(item.resolvedProvider)}{item.fallbackUsed ? ' (another service is being used)' : ''}</td><td>{item.resolvedProvider ? tourStatusLabel(item.providers[item.resolvedProvider].status) : 'Not set up'}</td><td><Link className="font-bold text-primary underline" to={`/dashboard/admin/virtual-tours/${item.property.publicReference || item.property.id}`}>View tour details</Link></td></tr>)}</tbody></table>{!result?.items.length ? <p className="p-8 text-center text-secondary">No virtual tours match these filters.</p> : null}</section>}
    {!loading && !error && result && result.total > result.limit ? <div className="flex items-center justify-end gap-2"><span className="mr-2 text-sm text-secondary">Page {result.page} of {Math.ceil(result.total / result.limit)}</span><Button variant="secondary" disabled={result.page <= 1} onClick={() => update('page', String(result.page - 1))}>Previous</Button><Button variant="secondary" disabled={result.page * result.limit >= result.total} onClick={() => update('page', String(result.page + 1))}>Next</Button></div> : null}
  </main></AdminLayout>;
};
export default AdminVirtualTours;
