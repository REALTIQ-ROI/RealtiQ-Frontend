import { useEffect, useState } from 'react';
import { propertyService } from '../../services/propertyService';
import type { Property } from '../../types';
import { apiErrorMessage } from '../../utils/apiErrorMessage';

export type InquiryProperty = Pick<Property, '_id' | 'title' | 'location'>;

export default function InquiryPropertySelector({ selected, onSelect, onChoosingChange }: {
  selected: InquiryProperty | null; onSelect: (property: InquiryProperty) => void; onChoosingChange: (choosing: boolean) => void;
}) {
  const [choosing, setChoosing] = useState(!selected);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [items, setItems] = useState<Property[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const setSelectionMode = (value: boolean) => { setChoosing(value); onChoosingChange(value); };

  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!choosing) return;
    const controller = new AbortController();
    setLoading(true); setError(''); setItems([]);
    void propertyService.getProperties({ page, limit: 8, ...(query ? { search: query } : {}) }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setItems(result.properties);
        setPages(result.pages ?? Math.max(1, Math.ceil(result.total / 8)));
      })
      .catch((raw) => {
        if (!controller.signal.aborted) setError(apiErrorMessage(raw, 'Could not load properties. Please try again.'));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [choosing, query, page, attempt]);

  return <section aria-label="Select a property" className="space-y-3">
    <h2 className="text-lg font-bold text-on-surface">Property</h2>
    {selected ? <div className="flex items-start justify-between gap-3 rounded-xl border border-primary/20 bg-surface-container-low p-4">
      <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wide text-primary">Selected property</p>
        <p className="mt-1 font-bold text-on-surface">{selected.title}</p><p className="text-sm text-secondary">{selected.location}</p></div>
      <button type="button" onClick={() => setSelectionMode(!choosing)} className="shrink-0 text-sm font-bold text-primary underline">{choosing ? 'Cancel' : 'Change'}</button>
    </div> : null}
    {choosing ? <div className="space-y-3">
      <label className="block text-sm font-semibold" htmlFor="inquiry-property-search">Search properties</label>
      <input id="inquiry-property-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder="Search by property name or location" className="w-full rounded-lg border border-outline-variant/30 bg-surface-container-low px-4 py-3 text-sm" />
      {loading || search.trim() !== query ? <p role="status" className="text-sm text-secondary">Loading properties…</p> : null}
      {error ? <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error} <button type="button" className="font-bold underline" onClick={() => setAttempt((n) => n + 1)}>Retry</button></div> : null}
      {!loading && search.trim() === query && !error && !items.length ? <p role="status" className="text-sm text-secondary">No properties found. Try another search.</p> : null}
      {!loading && search.trim() === query && !error && items.length ? <ul className="max-h-72 space-y-2 overflow-y-auto" aria-label="Property results">
        {items.map((property) => <li key={property._id}><button type="button" onClick={() => { onSelect(property); setSelectionMode(false); }}
          className="block w-full rounded-lg border border-outline-variant/25 p-3 text-left transition hover:border-primary hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          <span className="block text-sm font-bold text-on-surface">{property.title}</span><span className="mt-1 block text-xs text-secondary">{property.location}</span>
        </button></li>)}
      </ul> : null}
      {!loading && search.trim() === query && !error && pages > 1 ? <div className="flex items-center justify-between text-sm">
        <button type="button" disabled={page <= 1} onClick={() => setPage((n) => n - 1)} className="font-semibold text-primary disabled:opacity-40">Previous</button>
        <span className="text-secondary">Page {page} of {pages}</span>
        <button type="button" disabled={page >= pages} onClick={() => setPage((n) => n + 1)} className="font-semibold text-primary disabled:opacity-40">Next</button>
      </div> : null}
    </div> : null}
  </section>;
}
