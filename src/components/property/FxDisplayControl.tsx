import { useFxDisplay } from '../../contexts/FxDisplayContext';
import { formatFxRateDate, formatFxUpdatedAt, formatOfficialRate } from '../../utils/fxDisplay';

const FxDisplayControl = ({ className = '', variant = 'compact' }: { className?: string; variant?: 'compact' | 'details' }) => {
  const { displayCurrency, setDisplayCurrency, officialRate, loading, error, configurationState, refreshFx } = useFxDisplay();
  const rateDate = officialRate ? formatFxRateDate(officialRate.rateDate) : '';
  const updatedAt = officialRate ? formatFxUpdatedAt(officialRate.recordedAt) : '';
  const status = loading
    ? 'Checking the current official rate…'
    : error
      ? 'The current official rate could not be loaded. Original listing prices are shown.'
      : officialRate
        ? formatOfficialRate(officialRate)
        : configurationState === 'unconfigured'
          ? 'Currency conversion is not available yet. Original listing prices are shown.'
          : 'Currency conversion is unavailable. Original listing prices are shown.';
  const showRateDetails = Boolean(officialRate && !loading && !error);

  if (variant === 'compact') {
    const compactStatus = showRateDetails && officialRate
      ? [status, officialRate.provider === 'cbn_nfem' ? 'CBN NFEM' : officialRate.source,
        rateDate && `Rate date ${rateDate}`, updatedAt && `Updated ${updatedAt}`].filter(Boolean).join(' · ')
      : status;
    return (
      <div className={`flex flex-wrap items-center gap-2 rounded-lg border border-outline-variant/20 bg-white px-3 py-2 ${className}`}>
        <label className="flex items-center gap-2 text-xs font-bold text-on-surface">
          <span>Display currency</span>
          <select aria-label="Display currency" value={displayCurrency ?? ''} onChange={(event) => setDisplayCurrency(event.target.value === 'NGN' || event.target.value === 'USD' ? event.target.value : null)} className="rounded-md border border-outline-variant/30 bg-surface px-2 py-1.5 text-sm">
            <option value="">As listed</option><option value="NGN">NGN</option><option value="USD">USD</option>
          </select>
        </label>
        <p role="status" aria-live="polite" className={`min-w-0 flex-1 text-xs ${!loading && (!officialRate || error) ? 'text-amber-900' : 'text-secondary'}`}>{compactStatus}</p>
        <button type="button" onClick={refreshFx} disabled={loading} className="text-xs font-bold text-primary underline disabled:opacity-50">{loading ? 'Refreshing…' : 'Refresh rate'}</button>
        <p className="basis-full text-[11px] text-secondary">Display only. Search filters, sorting and payment currency are unchanged.</p>
      </div>
    );
  }

  return (
    <section aria-label="Currency display settings" className={`rounded-xl border border-outline-variant/20 bg-surface p-4 ${className}`}>
      <label className="block text-xs font-bold text-on-surface">
        Display currency
        <select
          value={displayCurrency ?? ''}
          onChange={(event) => setDisplayCurrency(event.target.value === 'NGN' || event.target.value === 'USD' ? event.target.value : null)}
          className="mt-2 block w-full rounded-lg border border-outline-variant/30 bg-surface-container-lowest px-3 py-2 text-sm font-medium text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
        >
          <option value="">As listed</option>
          <option value="NGN">NGN</option>
          <option value="USD">USD</option>
        </select>
      </label>
      <div className="mt-4 border-t border-outline-variant/20 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-xs font-bold text-on-surface">Exchange rate</span>
          <button
            type="button"
            onClick={refreshFx}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
          >
            <span aria-hidden="true" className={`material-symbols-outlined text-base ${loading ? 'animate-spin' : ''}`}>refresh</span>
            {loading ? 'Refreshing…' : 'Refresh rate'}
          </button>
        </div>
        <div role="status" aria-live="polite" className="mt-2 text-xs text-secondary">
          <p className={showRateDetails ? 'text-sm font-semibold text-on-surface' : 'text-amber-900'}>{status}</p>
          {showRateDetails && officialRate ? (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 leading-relaxed">
              <span>{officialRate.provider === 'cbn_nfem' ? 'CBN NFEM' : officialRate.source}</span>
              {rateDate ? <span>Rate date {rateDate}</span> : null}
              {updatedAt ? <span>Updated {updatedAt}</span> : null}
            </div>
          ) : null}
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-secondary">Changes display only. Search, sorting and payment currency stay the same.</p>
    </section>
  );
};

export default FxDisplayControl;
