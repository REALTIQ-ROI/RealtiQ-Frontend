import { describe, expect, it } from 'vitest';
import {
  createEmptyFeeSchedule,
  createFeeScheduleDraft,
  FEE_PRODUCTS,
  feeProductFor,
  serializeFeeScheduleDraft,
  setFeeProductForEntry,
  validateFeeSchedule,
} from './feeScheduleCatalog';

const draftEntry = (draft: Record<string, unknown>, code: string, mode?: string) =>
  (draft.entries as Array<Record<string, unknown>>).find((entry) => entry.code === code && (mode === undefined || entry.mode === mode))!;

describe('fee schedule catalogue and editor serialization', () => {
  it('mirrors the registered product codes and product-specific payer/basis/mode choices', () => {
    expect(FEE_PRODUCTS.map(({ code }) => code)).not.toContain('FP-07');
    expect(FEE_PRODUCTS.map(({ code }) => code)).not.toContain('FP-08');
    expect(feeProductFor('FP-05')?.payerRules).toEqual(['developer', 'agency']);
    expect(feeProductFor('FP-14')?.payerRules).toEqual(['seller', 'agency', 'developer', 'partner']);
    expect(feeProductFor('FP-15')?.payerRules).toEqual(['seller', 'agency', 'developer']);
    expect(feeProductFor('FP-17')?.payerRules).toEqual(['buyer', 'investor']);
    expect(feeProductFor('FP-06')?.modes).toEqual(['standard', 'protected']);
    expect(feeProductFor('FP-20')?.bases).toContain('state_band');
    expect(feeProductFor('FP-23')).toMatchObject({ stream: null, route: null, payerRules: ['lender'], bases: [], modes: [] });
    expect(feeProductFor('FP-24')).toMatchObject({ stream: null, route: null, payerRules: ['institution'], bases: [], modes: [] });
  });

  it('starts an unconfigured schedule with every product, both FP-06 modes, and both FP-20 modes without prices', () => {
    const schedule = createEmptyFeeSchedule();
    const entries = schedule.entries as Array<Record<string, unknown>>;
    expect(entries).toHaveLength(25);
    expect(entries.filter((entry) => entry.code === 'FP-06').map((entry) => entry.mode)).toEqual(['standard', 'protected']);
    expect(entries.filter((entry) => entry.code === 'FP-20').map((entry) => entry.mode)).toEqual(['upfront', 'deferred']);
    expect(entries.filter((entry) => entry.code === 'FP-20').map((entry) => entry.stream)).toEqual([1, 2]);
    expect(entries.every((entry) => entry.enabled === false)).toBe(true);
    expect(entries.filter((entry) => ['FP-23', 'FP-24'].includes(String(entry.code))).every((entry) => entry.route === null && entry.stream === null && entry.basis === null && entry.currencies instanceof Array && entry.currencies.length === 0)).toBe(true);
    expect(entries.some((entry) => (entry.currencies as unknown[]).length > 0)).toBe(false);
  });

  it('shows saved minor-unit values as regular currency amounts when opening the editor', () => {
    const draft = createFeeScheduleDraft({ entries: [{
      code: 'FP-01',
      currencies: [
        { currency: 'NGN', amountMinor: 10000, unitAmountMinor: null, minimumMinor: 25000, maximumMinor: null, bands: [], stateBandAmounts: [] },
        { currency: 'USD', amountMinor: 12345, unitAmountMinor: null, minimumMinor: null, maximumMinor: null, bands: [{ upToMinor: 5050, ratePercent: 2 }], stateBandAmounts: [] },
      ],
    }] });
    const currencies = (draftEntry(draft, 'FP-01').currencies as Array<Record<string, unknown>>);
    expect(currencies[0]).toMatchObject({ amount: '100', minimum: '250' });
    expect(currencies[0]).not.toHaveProperty('amountMinor');
    expect(currencies[1]).toMatchObject({ amount: '123.45', bands: [{ upTo: '50.5', ratePercent: '2' }] });
  });

  it('updates dependent options when a product changes and only keeps a valid payer or basis', () => {
    const switchedFromBuyer = setFeeProductForEntry({ payerRule: 'buyer', basis: 'flat', currencies: [] }, 'FP-05');
    expect(switchedFromBuyer).toMatchObject({ code: 'FP-05', name: 'Advanced Finance modules', payerRule: '', basis: 'flat', route: 'paystack', stream: 3 });
    const switchedToSinglePayer = setFeeProductForEntry({ payerRule: 'buyer', basis: 'percentage', currencies: [] }, 'FP-09');
    expect(switchedToSinglePayer).toMatchObject({ payerRule: 'partner', basis: 'percentage' });
    const modeChange = setFeeProductForEntry({ payerRule: 'seller', basis: 'flat', mode: null, currencies: [] }, 'FP-06');
    expect(modeChange).toMatchObject({ payerRule: 'seller', basis: '', mode: null, name: 'REALTIQ transaction fee' });
  });

  it('serializes a complete 25-row schedule and exact basis-specific currency fields', () => {
    const draft = createFeeScheduleDraft(null);
    const entries = draft.entries as Array<Record<string, unknown>>;
    for (const entry of entries) {
      const product = feeProductFor(entry.code)!;
      if (product.payerRules.length > 1) entry.payerRule = product.payerRules[0];
    }
    const listingFee = draftEntry(draft, 'FP-01');
    Object.assign(listingFee, {
      enabled: true,
      basis: 'flat',
      effectiveFrom: '2026-12-05T00:00:00.000Z',
      currencies: [
        { currency: 'NGN', amount: '500', ratePercent: '', unitAmount: '', bands: [], minimum: '50', maximum: '800' },
        { currency: 'USD', amount: '12.34', ratePercent: '', unitAmount: '', bands: [], minimum: '2.5', maximum: '25' },
      ],
    });

    const result = serializeFeeScheduleDraft(draft);
    expect(result.errors).toEqual([]);
    expect(result.value).toMatchObject({ entries: expect.arrayContaining([
      expect.objectContaining({ code: 'FP-01', stream: 3, route: 'paystack', payerRule: 'developer', basis: 'flat', vatTreatment: 'taxable', currencies: [
        { currency: 'NGN', amountMinor: 50000, ratePercent: null, unitAmountMinor: null, bands: [], minimumMinor: 5000, maximumMinor: 80000 },
        { currency: 'USD', amountMinor: 1234, ratePercent: null, unitAmountMinor: null, bands: [], minimumMinor: 250, maximumMinor: 2500 },
      ] }),
      expect.objectContaining({ code: 'FP-23', enabled: false, stream: null, route: null, payerRule: 'lender', basis: null, mode: null, effectiveFrom: null, currencies: [] }),
      expect.objectContaining({ code: 'FP-24', enabled: false, stream: null, route: null, payerRule: 'institution', basis: null, mode: null, effectiveFrom: null, currencies: [] }),
    ]) });
  });

  it('converts unit amounts, marginal thresholds, and state-band amounts to exact minor units', () => {
    const draft = createFeeScheduleDraft(null);
    const entries = draft.entries as Array<Record<string, unknown>>;
    entries.forEach((entry) => {
      const product = feeProductFor(entry.code)!;
      if (product.payerRules.length) entry.payerRule = product.payerRules[0];
    });
    Object.assign(draftEntry(draft, 'FP-11'), { basis: 'per_unit', currencies: [{ currency: 'NGN', amount: '', ratePercent: '', unitAmount: '100', bands: [], minimum: '', maximum: '' }] });
    Object.assign(draftEntry(draft, 'FP-06', 'standard'), { basis: 'marginal_bands', currencies: [{ currency: 'NGN', amount: '', ratePercent: '', unitAmount: '', bands: [{ upTo: '100', ratePercent: '5' }, { upTo: '250', ratePercent: '2' }, { upTo: null, ratePercent: '1' }], minimum: '', maximum: '' }] });
    Object.assign(draftEntry(draft, 'FP-20', 'upfront'), { basis: 'state_band', currencies: [{ currency: 'NGN', amount: '', ratePercent: '', unitAmount: '', bands: [], minimum: '', maximum: '', stateBandAmounts: [{ band: 1, amount: '10' }, { band: 2, amount: '20' }, { band: 3, amount: '30' }] }] });

    const result = serializeFeeScheduleDraft(draft);
    expect(result.errors).toEqual([]);
    const serializedEntries = (result.value as { entries: Array<Record<string, unknown>> }).entries;
    expect(serializedEntries.find((entry) => entry.code === 'FP-11')).toMatchObject({ currencies: [{ unitAmountMinor: 10000 }] });
    expect(serializedEntries.find((entry) => entry.code === 'FP-06' && entry.mode === 'standard')).toMatchObject({ currencies: [{ bands: [{ upToMinor: 10000 }, { upToMinor: 25000 }, { upToMinor: null }] }] });
    expect(serializedEntries.find((entry) => entry.code === 'FP-20' && entry.mode === 'upfront')).toMatchObject({ currencies: [{ stateBandAmounts: [{ band: 1, amountMinor: 1000 }, { band: 2, amountMinor: 2000 }, { band: 3, amountMinor: 3000 }] }] });
  });

  it('enforces normal currency precision and preserves user-entered values when validation fails', () => {
    const draft = createFeeScheduleDraft(null);
    const entries = draft.entries as Array<Record<string, unknown>>;
    entries.forEach((entry) => { if (feeProductFor(entry.code)?.payerRules.length === 1) entry.payerRule = feeProductFor(entry.code)!.payerRules[0]; });
    Object.assign(draftEntry(draft, 'FP-01'), {
      enabled: true,
      basis: 'flat',
      effectiveFrom: '2026-12-05T00:00:00.000Z',
      currencies: [{ currency: 'NGN', amount: '100.50', ratePercent: '', unitAmount: '', bands: [], minimum: '', maximum: '' }],
    });
    expect(serializeFeeScheduleDraft(draft)).toMatchObject({ value: null, errors: expect.arrayContaining(['Developer plans NGN amount: enter a whole naira amount.']) });
    expect(draftEntry(draft, 'FP-01').currencies).toEqual([{ currency: 'NGN', amount: '100.50', ratePercent: '', unitAmount: '', bands: [], minimum: '', maximum: '' }]);

    const dollarDraft = createFeeScheduleDraft(null);
    const dollarEntries = dollarDraft.entries as Array<Record<string, unknown>>;
    dollarEntries.forEach((entry) => {
      const product = feeProductFor(entry.code)!;
      if (product.payerRules.length) entry.payerRule = product.payerRules[0];
    });
    Object.assign(draftEntry(dollarDraft, 'FP-01'), {
      enabled: true,
      basis: 'flat',
      effectiveFrom: '2026-12-05T00:00:00.000Z',
      currencies: [{ currency: 'USD', amount: '100.125', ratePercent: '', unitAmount: '', bands: [], minimum: '', maximum: '' }],
    });
    expect(serializeFeeScheduleDraft(dollarDraft)).toMatchObject({ value: null, errors: expect.arrayContaining(['Developer plans USD amount: enter up to two decimal places.']) });
  });

  it('requires product-specific payer values, complete FP-06 modes, and non-enabled FP-23/24', () => {
    const draft = createFeeScheduleDraft(null);
    const entries = draft.entries as Array<Record<string, unknown>>;
    entries.forEach((entry) => { if (feeProductFor(entry.code)?.payerRules.length === 1) entry.payerRule = feeProductFor(entry.code)!.payerRules[0]; });
    draftEntry(draft, 'FP-05').payerRule = 'buyer';
    draftEntry(draft, 'FP-06', 'protected').mode = 'standard';
    draftEntry(draft, 'FP-23').enabled = true;
    const result = serializeFeeScheduleDraft(draft);
    expect(result.value).toBeNull();
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('payerRule: choose a payer allowed for FP-05'),
      expect.stringContaining('this fee product and mode already have a row'),
      expect.stringContaining('FP-23 and FP-24 cannot be enabled'),
    ]));
  });

  it('validates marginal-band ordering and FP-20 state-band values', () => {
    const raw = { entries: [
      { code: 'FP-06', name: 'REALTIQ transaction fee', stream: 2, route: 'moniepoint', enabled: true, payerRule: 'buyer', basis: 'marginal_bands', mode: 'standard', vatTreatment: 'taxable', effectiveFrom: '2026-12-05T00:00:00.000Z', currencies: [{ currency: 'NGN', amount: '', ratePercent: '', unitAmount: '', bands: [{ upTo: '100', ratePercent: 5 }, { upTo: '90', ratePercent: 2 }, { upTo: null, ratePercent: 1 }], minimum: '', maximum: '' }] },
      { code: 'FP-20', name: 'Title verification', stream: 1, route: 'moniepoint', enabled: true, payerRule: 'seller', basis: 'state_band', mode: 'upfront', vatTreatment: 'taxable', effectiveFrom: '2026-12-05T00:00:00.000Z', currencies: [{ currency: 'NGN', amount: '', ratePercent: '', unitAmount: '', bands: [], minimum: '', maximum: '', stateBandAmounts: [{ band: 1, amount: '1' }, { band: 2, amount: '2' }, { band: 2, amount: '3' }] }] },
    ] };
    expect(validateFeeSchedule(raw)).toEqual(expect.arrayContaining([
      expect.stringContaining('enter a higher amount'),
      expect.stringContaining('needs exactly 2 rows'),
      expect.stringContaining('enter one amount for each of the three bands'),
    ]));
  });
});
