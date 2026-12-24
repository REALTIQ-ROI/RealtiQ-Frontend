import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { propertyService } from '../../services/propertyService';
import { compareService } from '../../services/compareService';
import { propertyRouteReference, type Property } from '../../types';
import { useCompare } from '../../contexts/CompareContext';
import FxPriceDisplay from '../property/FxPriceDisplay';
import CompareToggle from './CompareToggle';

export default function CompareListingPicker() {
  const compare = useCompare();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [suggestions, setSuggestions] = useState<Property[] | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionError, setSuggestionError] = useState('');

  const loadSuggestions = async () => {
    setSuggesting(true); setSuggestionError('');
    const results = await Promise.allSettled((['residential', 'commercial'] as const).map(category =>
      compareService.suggestions({ mode: 'top_matches', category, criterion: 'most_recently_listed', count: 3 })));
    const items = results.flatMap(result => result.status === 'fulfilled' ? result.value.candidates.slice(0, 3).map(item => item.property) : []);
    setSuggestions(items);
    if (results.every(result => result.status === 'rejected')) setSuggestionError('Suggestions are unavailable right now. You can still search properties above.');
    setSuggesting(false);
  };

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '8', withPhotosOnly: 'false' });
    if (search) params.set('search', search);
    void propertyService.getProperties(params, controller.signal)
      .then(result => {
        if (!active) return;
        setProperties(result.properties);
        setPages(Math.max(1, result.pages ?? Math.ceil((result.total || 0) / 8)));
      })
      .catch(() => { if (active) { setProperties([]); setError('Properties could not be loaded. Please try again.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [search, page, retry]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setSearch(query.trim());
    setRetry(value => value + 1);
  };

  return <section id="compare-listings" className="space-y-4 rounded-2xl border bg-surface p-5" aria-labelledby="compare-listings-heading">
    <header><h2 id="compare-listings-heading" className="text-xl font-black">Choose properties to compare</h2>
      <p className="mt-1 text-sm text-secondary">Search listings and add up to four properties. Select at least two to compare.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3"><span role="status" className="text-sm font-bold">{compare.propertyIds.length} of 4 selected</span>
        {compare.propertyIds.length >= 2 ? <Link to="/compare#comparison-results" className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary">View comparison</Link> : null}</div></header>
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 text-sm font-semibold">Search properties
        <input type="search" value={query} maxLength={100} onChange={event => setQuery(event.target.value)} placeholder="Title or location" className="mt-1 block w-full rounded-lg border bg-surface px-3 py-2" />
      </label>
      <button type="submit" className="rounded-lg bg-primary px-4 py-2 font-bold text-on-primary">Search</button>
    </form>
    {loading ? <p role="status" className="text-sm text-secondary">Loading properties…</p> : error ?
      <div role="alert" className="text-sm"><p>{error}</p><button type="button" onClick={() => setRetry(value => value + 1)} className="mt-2 font-bold text-primary underline">Retry</button></div> :
      properties.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{properties.map(property => <article key={property._id} className="flex flex-col gap-2 rounded-xl border p-3">
        {property.media?.[0]?.url ? <img src={property.media[0].url} alt="" className="h-28 w-full rounded-lg object-cover" /> : null}
        <Link to={`/properties/${propertyRouteReference(property)}`} className="font-bold text-primary hover:underline">{property.title || 'Property listing'}</Link>
        <p className="text-xs text-secondary">{property.location}</p>
        <div className="text-sm font-semibold"><FxPriceDisplay amount={property.price} currency={property.currency} /></div>
        <div className="mt-auto"><CompareToggle property={property} /></div>
      </article>)}</div> : <p className="text-sm text-secondary">No properties match this search. Try another title or location.</p>}
    {!loading && !error && pages > 1 ? <nav aria-label="Property search pages" className="flex items-center gap-3 text-sm">
      <button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)} className="rounded border px-3 py-1 disabled:opacity-50">Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => setPage(value => value + 1)} className="rounded border px-3 py-1 disabled:opacity-50">Next</button>
    </nav> : null}
    <section id="compare-suggestions" className="space-y-3 border-t pt-4" aria-label="Suggested properties">
      <h3 className="font-bold">Need ideas?</h3>
      <button type="button" disabled={suggesting} onClick={() => void loadSuggestions()} className="rounded-lg border px-3 py-2 text-sm font-bold">{suggesting ? 'Finding suggestions…' : 'Show recently listed properties'}</button>
      {suggestionError ? <p role="status" className="text-sm text-secondary">{suggestionError}</p> : null}
      {suggestions?.length === 0 && !suggestionError ? <p className="text-sm text-secondary">No suggestions are available right now.</p> : null}
      {suggestions?.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{suggestions.map(property => <article key={property._id} className="space-y-2 rounded-xl border p-3">
        <Link to={`/properties/${propertyRouteReference(property)}`} className="block font-bold text-primary hover:underline">{property.title}</Link>
        <p className="text-xs text-secondary">{property.location}</p><CompareToggle property={property} />
      </article>)}</div> : null}
    </section>
  </section>;
}
