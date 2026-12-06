import {
  FEE_BASIS_LABELS,
  FEE_PRODUCTS,
  FEE_PAYER_OPTIONS,
  feeStreamFor,
  feeProductFor,
  isAlwaysDisabledFeeProduct,
  setFeeProductForEntry,
} from '../../services/feeScheduleCatalog';

interface FeeScheduleEditorProps {
  value: Record<string, unknown>;
  onChange: (value: Record<string, unknown>) => void;
  disabled?: boolean;
}

type DraftRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is DraftRecord => typeof value === 'object' && value !== null && !Array.isArray(value);
const entriesFrom = (value: unknown): DraftRecord[] => Array.isArray(value) ? value.filter(isRecord) : [];
const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const inputClass = 'mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm disabled:bg-surface-container-low disabled:text-secondary';
const buttonClass = 'rounded-md px-2 py-1 text-sm font-semibold text-primary underline disabled:opacity-50';

const toLocalDateTime = (value: unknown) => {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocalDateTime = (value: string) => value ? new Date(value).toISOString() : null;
const blankCurrency = (currency: string, basis: string) => ({
  currency,
  amount: '',
  ratePercent: '',
  unitAmount: '',
  bands: basis === 'marginal_bands' ? [{ upTo: null, ratePercent: '' }] : [],
  minimum: null,
  maximum: null,
  ...(basis === 'state_band' ? { stateBandAmounts: [1, 2, 3].map((band) => ({ band, amount: '' })) } : {}),
});

interface MoneyInputProps {
  label: string;
  ariaLabel: string;
  currency: string;
  value: unknown;
  disabled: boolean;
  onChange: (value: string) => void;
}

const MoneyInput = ({ label, ariaLabel, currency, value, disabled, onChange }: MoneyInputProps) => {
  const symbol = currency === 'NGN' ? '₦' : currency === 'USD' ? '$' : '';
  const helper = currency === 'NGN'
    ? 'Enter a whole naira amount.'
    : currency === 'USD'
      ? 'Enter up to two decimal places.'
      : 'Choose NGN or USD first.';
  return <label className="block text-sm font-semibold">{label}{currency ? ` (${currency})` : ''}
    <div className="mt-1 flex items-center">
      {symbol ? <span className="rounded-l-lg border border-r-0 border-outline-variant/30 bg-surface-container-low px-3 py-2" aria-hidden="true">{symbol}</span> : null}
      <input className={`${inputClass} ${symbol ? 'mt-0 rounded-l-none' : ''}`} aria-label={ariaLabel} type="number" min={0} step={currency === 'NGN' ? 1 : 0.01} value={text(value)} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    </div>
    <span className="mt-1 block text-xs font-normal text-secondary">{helper}</span>
  </label>;
};

const FeeScheduleEditor = ({ value, onChange, disabled = false }: FeeScheduleEditorProps) => {
  const entries = entriesFrom(value.entries);
  const setEntries = (next: DraftRecord[]) => onChange({ ...value, entries: next });
  const updateEntry = (index: number, patch: DraftRecord) => setEntries(entries.map((entry, itemIndex) => itemIndex === index ? { ...entry, ...patch } : entry));
  const updateCurrency = (entryIndex: number, currencyIndex: number, patch: DraftRecord) => {
    const rows = entriesFrom(entries[entryIndex]?.currencies);
    updateEntry(entryIndex, { currencies: rows.map((row, itemIndex) => itemIndex === currencyIndex ? { ...row, ...patch } : row) });
  };
  const addCurrency = (entryIndex: number, currency: string) => {
    const entry = entries[entryIndex];
    const rows = entriesFrom(entry?.currencies);
    const basis = text(entry?.basis);
    if (!entry || rows.length >= 2 || rows.some((row) => row.currency === currency)) return;
    updateEntry(entryIndex, { currencies: [...rows, blankCurrency(currency, basis)] });
  };
  const changeBasis = (entryIndex: number, basis: string) => {
    let rows = entriesFrom(entries[entryIndex]?.currencies).map((row) => ({
      ...blankCurrency(text(row.currency), basis),
      minimum: row.minimum ?? null,
      maximum: row.maximum ?? null,
    }));
    if (entries[entryIndex]?.enabled === true && !rows.length && basis) rows = [blankCurrency('NGN', basis)];
    updateEntry(entryIndex, { basis: basis || null, currencies: rows });
  };
  const setEnabled = (index: number, enabled: boolean) => {
    const entry = entries[index];
    const rows = entriesFrom(entry?.currencies);
    updateEntry(index, {
      enabled,
      effectiveFrom: enabled ? (entry?.effectiveFrom || null) : (entry?.effectiveFrom ?? null),
      currencies: enabled && !rows.length && typeof entry?.basis === 'string' && entry.basis
        ? [blankCurrency('NGN', entry.basis)]
        : rows,
    });
  };

  const addTitleMode = () => {
    const currentModes = entries.filter((entry) => entry.code === 'FP-20').map((entry) => entry.mode);
    const mode = currentModes.includes('upfront') ? 'deferred' : 'upfront';
    const product = feeProductFor('FP-20');
    if (!product || currentModes.length >= 2) return;
    setEntries([...entries, {
      code: product.code, name: product.name, stream: feeStreamFor(product, mode), route: product.route,
      enabled: false, payerRule: product.payerRules[0], basis: '', mode, vatTreatment: 'taxable',
      effectiveFrom: null, currencies: [],
    }]);
  };

  return <section className="space-y-4" aria-label="Fee schedule products">
    <div className="rounded-lg bg-surface-container-low p-3 text-sm" role="note">
      Product choices and rules below mirror the currently mounted fee catalogue. The website does not provide a separate product-list service. No fee amounts are filled in automatically.
    </div>
    <p className="text-xs leading-5 text-secondary">Keep one row for every fee product, both transaction-fee types, and one or both title-verification types. The list has 24 rows with one title-verification type, or 25 with both.</p>
    {entries.map((entry, index) => {
      const product = feeProductFor(entry.code);
      const unavailable = isAlwaysDisabledFeeProduct(entry.code);
      const payerValues = product?.payerRules ?? [];
      const basisValues = product?.bases ?? [];
      const modeValues = product?.modes ?? [];
      const currencies = entriesFrom(entry.currencies);
      const basis = text(entry.basis);
      const entryLabel = `${text(entry.code) || 'Unselected product'} · ${product?.name ?? 'Choose a product'}`;
      return <fieldset key={`${index}-${text(entry.code)}`} className="space-y-3 rounded-xl border border-outline-variant/20 p-4" aria-label={entryLabel}>
        <legend className="px-1 text-sm font-bold">{entryLabel}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-semibold">Fee product
            <select className={inputClass} aria-label={`Fee product row ${index + 1}`} value={text(entry.code)} disabled={disabled} onChange={(event) => {
              const next = setFeeProductForEntry(entry, event.target.value);
              if (next.enabled && !entriesFrom(next.currencies).length && typeof next.basis === 'string' && next.basis) next.currencies = [blankCurrency('NGN', next.basis)];
              updateEntry(index, next);
            }}>
              <option value="">Choose a fee product</option>
              {FEE_PRODUCTS.map((option) => <option key={option.code} value={option.code}>{option.code} · {option.name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <p><span className="block text-xs font-semibold text-secondary">Revenue stream</span>{product ? feeStreamFor(product, entry.mode) ?? (product.streamByMode ? 'Choose a mode' : 'Not applicable') : 'Choose a product'}</p>
            <p><span className="block text-xs font-semibold text-secondary">Collection route</span>{product?.route ?? 'Not applicable'}</p>
            <p className="col-span-2"><span className="block text-xs font-semibold text-secondary">VAT treatment</span>Taxable (fixed)</p>
          </div>
        </div>
        <label className="block text-sm font-semibold">Payer rule
          <select className={inputClass} aria-label={`${text(entry.code)} payer rule`} value={text(entry.payerRule)} disabled={disabled || !product || unavailable} required onChange={(event) => updateEntry(index, { payerRule: event.target.value })}>
            <option value="">Choose a payer</option>
            {payerValues.map((payer) => <option key={payer} value={payer}>{FEE_PAYER_OPTIONS[payer] ?? payer}</option>)}
          </select>
        </label>
        {unavailable ? <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950" role="status">This product is not available. It must stay disabled and have no fee basis, effective date, or currency settings.</div> : <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">Fee basis
              <select className={inputClass} aria-label={`${text(entry.code)} fee basis`} value={basis} disabled={disabled || !basisValues.length} onChange={(event) => changeBasis(index, event.target.value)}>
                <option value="">Choose a fee basis</option>
                {basisValues.map((option) => <option key={option} value={option}>{FEE_BASIS_LABELS[option] ?? option}</option>)}
              </select>
            </label>
            {modeValues.length ? <label className="block text-sm font-semibold">Mode
              <select className={inputClass} aria-label={`${text(entry.code)} mode`} value={text(entry.mode)} disabled={disabled} required onChange={(event) => {
                const mode = event.target.value || null;
                updateEntry(index, { mode, stream: feeStreamFor(product!, mode) });
              }}>
                <option value="">Choose a mode</option>
                {modeValues.map((mode) => <option key={mode} value={mode}>{mode === 'standard' ? 'Standard' : mode === 'protected' ? 'Protected' : mode === 'upfront' ? 'Upfront' : 'Deferred'}</option>)}
              </select>
            </label> : <p className="self-center text-sm text-secondary">Mode: Not applicable</p>}
          </div>
          <label className="flex items-start gap-2 text-sm font-semibold"><input className="mt-1" type="checkbox" checked={entry.enabled === true || entry.enabled === 'true'} disabled={disabled} onChange={(event) => setEnabled(index, event.target.checked)} />Enable this fee product</label>
          {(entry.enabled === true || entry.enabled === 'true') || entry.effectiveFrom ? <label className="block max-w-md text-sm font-semibold">Effective from
            <input className={inputClass} aria-label={`${text(entry.code)} effective from`} type="datetime-local" value={toLocalDateTime(entry.effectiveFrom)} disabled={disabled} onChange={(event) => updateEntry(index, { effectiveFrom: fromLocalDateTime(event.target.value) })} />
          </label> : null}
          {basis && currencies.map((currencyRow, currencyIndex) => <fieldset key={`${index}-${currencyIndex}`} className="space-y-3 rounded-lg bg-surface-container-low p-3">
            <legend className="px-1 text-sm font-bold">{text(currencyRow.currency) || `Currency ${currencyIndex + 1}`} fee details</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold">Currency
                <select className={inputClass} aria-label={`${text(entry.code)} currency ${currencyIndex + 1}`} value={text(currencyRow.currency)} disabled={disabled} onChange={(event) => updateCurrency(index, currencyIndex, { currency: event.target.value })}>
                  <option value="">Choose a currency</option>
                  <option value="NGN" disabled={currencies.some((row, rowIndex) => rowIndex !== currencyIndex && row.currency === 'NGN')}>NGN</option>
                  <option value="USD" disabled={currencies.some((row, rowIndex) => rowIndex !== currencyIndex && row.currency === 'USD')}>USD</option>
                </select>
              </label>
              {basis === 'flat' ? <MoneyInput label="Flat amount" ariaLabel={`${text(entry.code)} ${text(currencyRow.currency)} flat amount`} currency={text(currencyRow.currency)} value={currencyRow.amount} disabled={disabled} onChange={(amount) => updateCurrency(index, currencyIndex, { amount })} /> : null}
              {basis === 'percentage' ? <label className="block text-sm font-semibold">Rate (%)<input className={inputClass} aria-label={`${text(entry.code)} ${text(currencyRow.currency)} rate percent`} type="number" min={0} max={100} step="0.000001" value={text(currencyRow.ratePercent)} disabled={disabled} onChange={(event) => updateCurrency(index, currencyIndex, { ratePercent: event.target.value })} /></label> : null}
              {['per_unit', 'per_seat', 'per_period'].includes(basis) ? <MoneyInput label="Unit amount" ariaLabel={`${text(entry.code)} ${text(currencyRow.currency)} unit amount`} currency={text(currencyRow.currency)} value={currencyRow.unitAmount} disabled={disabled} onChange={(unitAmount) => updateCurrency(index, currencyIndex, { unitAmount })} /> : null}
              {basis !== 'state_band' ? <>
                <MoneyInput label="Minimum amount (optional)" ariaLabel={`${text(entry.code)} ${text(currencyRow.currency)} minimum amount`} currency={text(currencyRow.currency)} value={currencyRow.minimum} disabled={disabled} onChange={(minimum) => updateCurrency(index, currencyIndex, { minimum })} />
                <MoneyInput label="Maximum amount (optional)" ariaLabel={`${text(entry.code)} ${text(currencyRow.currency)} maximum amount`} currency={text(currencyRow.currency)} value={currencyRow.maximum} disabled={disabled} onChange={(maximum) => updateCurrency(index, currencyIndex, { maximum })} />
              </> : null}
            </div>
            {basis === 'marginal_bands' ? <section className="space-y-2" aria-label={`${text(entry.code)} ${text(currencyRow.currency)} marginal bands`}>
              <h4 className="text-sm font-bold">Marginal bands</h4>
              {entriesFrom(currencyRow.bands).map((band, bandIndex, bands) => <div key={bandIndex} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                {bandIndex === bands.length - 1 ? <label className="block text-sm font-semibold">Final band limit
                  <input className={inputClass} value="No upper limit" aria-label={`${text(entry.code)} ${text(currencyRow.currency)} band ${bandIndex + 1} limit`} disabled readOnly />
                </label> : <MoneyInput label="Up to" ariaLabel={`${text(entry.code)} ${text(currencyRow.currency)} band ${bandIndex + 1} limit`} currency={text(currencyRow.currency)} value={band.upTo} disabled={disabled} onChange={(upTo) => {
                  const next = [...bands]; next[bandIndex] = { ...band, upTo }; updateCurrency(index, currencyIndex, { bands: next });
                }} />}
                <label className="block text-sm font-semibold">Rate (%)<input className={inputClass} type="number" min={0} max={100} step="0.000001" value={text(band.ratePercent)} aria-label={`${text(entry.code)} ${text(currencyRow.currency)} band ${bandIndex + 1} rate`} disabled={disabled} onChange={(event) => {
                  const next = [...bands]; next[bandIndex] = { ...band, ratePercent: event.target.value }; updateCurrency(index, currencyIndex, { bands: next });
                }} /></label>
                {bands.length > 1 ? <button type="button" className={buttonClass} disabled={disabled} onClick={() => {
                  const next = bands.filter((_, itemIndex) => itemIndex !== bandIndex);
                  if (next.length) next[next.length - 1] = { ...next[next.length - 1], upTo: null };
                  updateCurrency(index, currencyIndex, { bands: next });
                }}>Remove band</button> : null}
              </div>)}
              <button type="button" className={buttonClass} disabled={disabled} onClick={() => {
                const bands = entriesFrom(currencyRow.bands);
                if (!bands.length) updateCurrency(index, currencyIndex, { bands: [{ upTo: null, ratePercent: '' }] });
                else {
                  const next = [...bands]; next[next.length - 1] = { ...next[next.length - 1], upTo: '' };
                  next.push({ upTo: null, ratePercent: '' }); updateCurrency(index, currencyIndex, { bands: next });
                }
              }}>Add marginal band</button>
            </section> : null}
            {basis === 'state_band' ? <section className="space-y-2" aria-label={`${text(entry.code)} ${text(currencyRow.currency)} title verification state bands`}>
              <h4 className="text-sm font-bold">Title-verification amounts by state band</h4>
              {[1, 2, 3].map((bandNumber) => {
                const values = entriesFrom(currencyRow.stateBandAmounts);
                const band = values.find((item) => Number(item.band) === bandNumber) ?? { band: bandNumber, amount: '' };
                return <MoneyInput key={bandNumber} label={`Band ${bandNumber} amount`} currency={text(currencyRow.currency)} ariaLabel={`${text(entry.code)} ${text(currencyRow.currency)} state band ${bandNumber} amount`} value={band.amount} disabled={disabled} onChange={(amount) => {
                    const next = [1, 2, 3].map((number) => {
                      const current = values.find((item) => Number(item.band) === number);
                      return { band: number, amount: number === bandNumber ? amount : text(current?.amount) };
                    }); updateCurrency(index, currencyIndex, { stateBandAmounts: next });
                  }} />;
              })}
            </section> : null}
            {currencies.length > 1 ? <button type="button" className={buttonClass} disabled={disabled} onClick={() => updateEntry(index, { currencies: currencies.filter((_, rowIndex) => rowIndex !== currencyIndex) })}>Remove currency</button> : null}
          </fieldset>)}
          {basis && currencies.length < 2 ? <button type="button" className={buttonClass} disabled={disabled} onClick={() => addCurrency(index, currencies.some((row) => row.currency === 'NGN') ? 'USD' : 'NGN')}>Add {currencies.some((row) => row.currency === 'NGN') ? 'USD' : 'NGN'} currency</button> : null}
        </>}
        {entry.code === 'FP-20' && entries.filter((item) => item.code === 'FP-20').length > 1 ? <button type="button" className={buttonClass} disabled={disabled} onClick={() => setEntries(entries.filter((_, itemIndex) => itemIndex !== index))}>Remove this optional title-verification mode</button> : null}
      </fieldset>;
    })}
    {entries.filter((entry) => entry.code === 'FP-20').length < 2 ? <button type="button" className={buttonClass} disabled={disabled} onClick={addTitleMode}>Add the other title-verification mode</button> : null}
  </section>;
};

export default FeeScheduleEditor;
