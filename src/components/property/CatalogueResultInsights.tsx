import type { CatalogueQueryChanges } from '../../utils/catalogueQuery';

type RecordValue = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value);

const parseSuggestionPatch = (value: unknown): CatalogueQueryChanges | null => {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (!entries.length || entries.some(([, item]) => item !== null && typeof item !== 'string' && typeof item !== 'number' && typeof item !== 'boolean' &&
    !(Array.isArray(item) && item.every((child) => typeof child === 'string' || typeof child === 'number' || typeof child === 'boolean')))) return null;
  return value as CatalogueQueryChanges;
};

const describeChange = (patch: CatalogueQueryChanges): string => {
  const keys = Object.keys(patch);
  if (keys.some((key) => key === 'search')) return 'Broaden the keyword search';
  if (keys.some((key) => key === 'exactBedrooms' || key === 'bedrooms')) return 'Broaden the bedroom requirement';
  if (keys.some((key) => ['state', 'lga', 'area', 'estateName'].includes(key))) return 'Broaden the selected location';
  if (keys.some((key) => key === 'minPrice' || key === 'maxPrice')) return 'Expand the price range';
  return 'Try the server suggested criteria';
};

interface CatalogueResultInsightsProps {
  diagnostics?: unknown;
  onApplySuggestion?: (patch: CatalogueQueryChanges) => void;
}

export default function CatalogueResultInsights({ diagnostics, onApplySuggestion }: CatalogueResultInsightsProps) {
  if (!isRecord(diagnostics)) return null;
  const diagnosticRecord = isRecord(diagnostics) ? diagnostics : null;
  const suggestions = diagnosticRecord?.state === 'zero_results' && Array.isArray(diagnosticRecord.suggestions) ? diagnosticRecord.suggestions : [];
  if (suggestions.length === 0) return null;

  return <section aria-label="Search suggestions">
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
      <h2 className="font-bold">No results for these criteria</h2>
      <p className="mt-1 text-sm">The suggestions below come from the search service. Choose one to run a new search; your current criteria stay unchanged until then.</p>
      <ol className="mt-3 space-y-2">{suggestions.map((raw, index) => {
        const suggestion = isRecord(raw) ? raw : {};
        const patch = parseSuggestionPatch(suggestion.change);
        const matched = typeof suggestion.matched === 'number' && Number.isFinite(suggestion.matched) ? suggestion.matched : null;
        const unavailable = suggestion.state === 'fx_unconfigured';
        return <li key={`suggestion-${index}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-3 text-sm">
          <span>{unavailable ? 'This price suggestion needs configured currency comparison.' : patch ? describeChange(patch) : 'A server suggestion is available but cannot be applied from this response.'}{matched !== null ? ` · about ${matched.toLocaleString()} matches` : ''}</span>
          {patch && onApplySuggestion ? <button type="button" className="font-bold text-primary underline" onClick={() => onApplySuggestion(patch)}>Try this search</button> : null}
        </li>;
      })}</ol>
    </div>
  </section>;
}
