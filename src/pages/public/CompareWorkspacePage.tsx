import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import PublicLayout from '../../components/layout/PublicLayout';
import CompareListingPicker from '../../components/compare/CompareListingPicker';
import FxPriceDisplay from '../../components/property/FxPriceDisplay';
import { useCompare } from '../../contexts/CompareContext';
import { propertyService } from '../../services/propertyService';
import { propertyRouteReference, type Property } from '../../types';
import { comparisonCategory } from '../../utils/compareCategory';
import { effectiveCanonicalValue } from '../../utils/propertyVocabulary';

const readable = (value: unknown) => typeof value === 'number' ? value.toLocaleString() :
  typeof value === 'string' && value ? value.replace(/[_-]/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()) : 'Not provided';
const fields: Array<{ label: string; value: (property: Property) => unknown }> = [
  { label: 'Location', value: p => p.location },
  { label: 'Property type', value: p => effectiveCanonicalValue(p, 'propertyType') ?? p.propertyType },
  { label: 'Availability', value: p => p.status },
  { label: 'Bedrooms', value: p => effectiveCanonicalValue(p, 'bedrooms') ?? p.bedrooms },
  { label: 'Bathrooms', value: p => effectiveCanonicalValue(p, 'fullBathrooms') ?? p.bathrooms },
  { label: 'Floor area (m²)', value: p => effectiveCanonicalValue(p, 'internalFloorArea') },
  { label: 'Plot size (m²)', value: p => effectiveCanonicalValue(p, 'plotSize') ?? p.structuredFacts?.areas?.landSquareMetres },
];

export default function CompareWorkspacePage() {
  const compare = useCompare();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const shared = params.has('propertyIds');
  const sharedIds = useMemo(() => [...new Set((params.get('propertyIds') ?? '').split(',').map(id => id.trim()).filter(id => /^[a-zA-Z0-9_-]{1,100}$/.test(id)))], [params]);
  const invalidShare = shared && (sharedIds.length < 2 || sharedIds.length > 4);
  const ids = shared ? (invalidShare ? [] : sharedIds) : compare.propertyIds;
  const idsKey = JSON.stringify(ids);
  const [data, setData] = useState<{ key: string; properties: Array<Property | null> } | null>(null);
  const [retry, setRetry] = useState(0);
  const [confirm, setConfirm] = useState<'save' | 'copy' | null>(null);
  const properties = data?.key === idsKey ? data.properties : null;

  useEffect(() => {
    const selected = JSON.parse(idsKey) as string[];
    if (!selected.length) return;
    let active = true;
    void Promise.allSettled(selected.map(id => propertyService.getPublicProperty(id))).then(results => {
      if (active) setData({ key: idsKey, properties: results.map(result => result.status === 'fulfilled' ? result.value : null) });
    });
    return () => { active = false; };
  }, [idsKey, retry]);

  const categories = properties?.map(p => p ? comparisonCategory(p) : null) ?? [];
  const saveCategory = categories.length >= 2 && categories[0] && categories.every(category => category === categories[0]) ? categories[0] : null;
  const copyLink = async () => {
    const url = new URL('/compare', window.location.origin);
    url.searchParams.set('propertyIds', ids.join(','));
    try { await navigator.clipboard.writeText(url.toString()); toast.success('Comparison link copied.'); }
    catch { toast.error('Could not copy the comparison link.'); }
  };
  const confirmAction = async () => {
    if (confirm === 'copy') {
      if (!properties || properties.some(property => !property?._id)) return;
      compare.selectLocalProperties(properties.map(property => property!._id)); setConfirm(null); navigate('/compare'); return;
    }
    if (!saveCategory) return;
    try { await compare.saveLocalComparison(saveCategory); setConfirm(null); toast.success('Comparison saved to your Buyer profile.'); }
    catch { setConfirm(null); toast.error('This comparison could not be saved to your profile. Your selections are still available here.'); }
  };

  return <PublicLayout><main className="mx-auto max-w-6xl space-y-6 px-4 py-8 pb-48 sm:px-8">
    <header><Link to="/properties" className="text-sm font-bold text-primary hover:underline">← Browse properties</Link>
      <h1 className="mt-3 text-3xl font-black sm:text-4xl">Compare properties</h1>
      <p className="mt-2 text-sm text-secondary">Choose any two to four properties to see their details side by side.</p></header>
    {invalidShare ? <p role="alert" className="rounded-xl border p-4">This link needs two to four valid property references.</p> : null}
    {!shared && !ids.length && compare.isLocalComparison && compare.isBuyer && Boolean(compare.set?.propertyIds.length) ? <button type="button" onClick={compare.restoreSavedComparison} className="text-sm font-bold text-primary underline">Return to saved comparison</button> : null}
    {ids.length ? <section className="space-y-3 rounded-2xl border bg-surface p-4" aria-label="Selected properties">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-black">Selected properties · {ids.length} of 4</h2>
        {!shared && compare.isLocalComparison && compare.isBuyer && Boolean(compare.set?.propertyIds.length) ? <button type="button" onClick={compare.restoreSavedComparison} className="text-xs font-bold text-primary underline">Return to saved comparison</button> : null}</div>
      <div className="flex flex-wrap gap-2">{ids.map((id, index) => <div key={id} className="flex items-center gap-2 rounded-lg bg-surface-container-low px-3 py-2 text-sm">
        <span className="font-semibold">{properties?.[index]?.title ?? compare.trayEntries.find(entry => entry.id === id)?.title ?? `Property ${index + 1}`}</span>
        {!shared ? <button type="button" aria-label={`Remove property ${index + 1} from comparison`} onClick={() => void compare.remove(id)} className="rounded px-1 font-bold text-primary">×</button> : null}
      </div>)}</div>
      {ids.length === 1 ? <p className="text-sm text-secondary">Add at least one more property below.</p> : <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void copyLink()} className="rounded-lg border px-3 py-2 text-sm font-bold">Copy comparison link</button>
        {shared ? <button type="button" disabled={!properties || properties.some(property => !property?._id)} onClick={() => setConfirm('copy')} className="rounded-lg border px-3 py-2 text-sm font-bold disabled:opacity-50">Use these selections</button> : null}
        {!shared && compare.isLocalComparison && compare.isBuyer && compare.set && saveCategory ? <button type="button" disabled={compare.busy} onClick={() => setConfirm('save')} className="rounded-lg border px-3 py-2 text-sm font-bold">Save to Buyer profile</button> : null}
        {!shared && !compare.isLocalComparison && compare.isBuyer && compare.set?.canOpen ? <Link to="/compare/tools" className="rounded-lg border px-3 py-2 text-sm font-bold">Saved comparison tools</Link> : null}
      </div>}
      {!shared && compare.isLocalComparison ? <p className="text-xs text-secondary">Your selection is kept in this browser tab.</p> : null}
    </section> : null}
    {confirm ? <section role="alertdialog" aria-label="Confirm comparison change" className="space-y-3 rounded-xl border border-primary/30 bg-surface p-4">
      <p className="font-bold">{confirm === 'save' ? 'Replace your saved Buyer comparison with these properties?' : 'Replace your current selection with the shared properties?'}</p>
      <div className="flex gap-2"><button type="button" disabled={compare.busy} onClick={() => setConfirm(null)} className="rounded border px-3 py-2">Cancel</button>
        <button type="button" disabled={compare.busy} onClick={() => void confirmAction()} className="rounded bg-primary px-3 py-2 font-bold text-on-primary">{compare.busy ? 'Saving…' : 'Confirm'}</button></div>
    </section> : null}
    {ids.length >= 2 ? <section id="comparison-results" aria-label="Side-by-side comparison" className="space-y-3">
      <h2 className="text-xl font-black">Side-by-side comparison</h2>
      {!properties ? <p role="status" className="text-sm text-secondary">Loading property details…</p> : <>
        {properties.some(p => !p) ? <p role="alert" className="text-sm">Some listings could not be loaded. They may no longer be public. <button type="button" onClick={() => setRetry(value => value + 1)} className="font-bold text-primary underline">Retry</button></p> : null}
        <div className="overflow-x-auto rounded-xl border bg-surface"><table className="w-full min-w-[540px] border-collapse text-left text-sm">
          <thead><tr><th scope="col" className="sticky left-0 bg-surface p-3">Details</th>{properties.map((p, index) => <th key={ids[index]} scope="col" className="min-w-44 border-l p-3 align-top">
            {p ? <Link to={`/properties/${propertyRouteReference(p)}`} className="font-bold text-primary hover:underline">{p.title || 'Property listing'}</Link> : 'Listing unavailable'}</th>)}</tr></thead>
          <tbody><tr className="border-t"><th scope="row" className="sticky left-0 bg-surface p-3">Asking price</th>{properties.map((p, index) => <td key={ids[index]} className="border-l p-3">{p ? <FxPriceDisplay amount={p.price} currency={p.currency} priceOnApplication={effectiveCanonicalValue(p, 'priceOnApplication') === true} /> : 'Unavailable'}</td>)}</tr>
            {fields.map(field => <tr key={field.label} className="border-t"><th scope="row" className="sticky left-0 bg-surface p-3">{field.label}</th>{properties.map((p, index) => <td key={ids[index]} className="border-l p-3">{p ? readable(field.value(p)) : 'Unavailable'}</td>)}</tr>)}</tbody>
        </table></div></>}
    </section> : null}
    {!shared ? <CompareListingPicker /> : <Link to="/compare" className="inline-block font-bold text-primary underline">Go to my comparison</Link>}
  </main></PublicLayout>;
}
