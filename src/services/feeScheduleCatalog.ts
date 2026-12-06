import type { AdminPolicyJsonValue } from './adminPolicyService';

export interface FeeProductDefinition {
  code: string;
  name: string;
  stream: 1 | 2 | 3 | null;
  route: 'moniepoint' | 'paystack' | null;
  payerRules: readonly string[];
  bases: readonly string[];
  modes: readonly string[];
  streamByMode?: Readonly<Record<string, 1 | 2 | 3>>;
}

/** Mirrors the mounted fee_schedule catalogue; there is no catalogue API. */
export const FEE_PRODUCTS: readonly FeeProductDefinition[] = [
  { code: 'FP-01', name: 'Developer plans', stream: 3, route: 'paystack', payerRules: ['developer'], bases: ['flat', 'per_period'], modes: [] },
  { code: 'FP-02', name: 'Agency plans', stream: 3, route: 'paystack', payerRules: ['agency'], bases: ['flat', 'per_period'], modes: [] },
  { code: 'FP-03', name: 'Partner plans', stream: 3, route: 'paystack', payerRules: ['partner'], bases: ['flat', 'per_period'], modes: [] },
  { code: 'FP-04', name: 'Additional team seats', stream: 3, route: 'paystack', payerRules: ['profile'], bases: ['per_seat', 'per_period'], modes: [] },
  { code: 'FP-05', name: 'Advanced Finance modules', stream: 3, route: 'paystack', payerRules: ['developer', 'agency'], bases: ['flat', 'per_period'], modes: [] },
  { code: 'FP-06', name: 'REALTIQ transaction fee', stream: 2, route: 'moniepoint', payerRules: ['buyer', 'seller', 'split'], bases: ['percentage', 'marginal_bands'], modes: ['standard', 'protected'] },
  { code: 'FP-09', name: 'Platform rate on partner services', stream: 1, route: 'moniepoint', payerRules: ['partner'], bases: ['percentage'], modes: [] },
  { code: 'FP-10', name: 'Platform rate on agent fees', stream: 2, route: 'moniepoint', payerRules: ['agent'], bases: ['percentage'], modes: [] },
  { code: 'FP-11', name: 'Paid media and documents', stream: 1, route: 'moniepoint', payerRules: ['buyer'], bases: ['flat', 'per_unit'], modes: [] },
  { code: 'FP-12', name: 'Buyer Pass', stream: 1, route: 'moniepoint', payerRules: ['buyer'], bases: ['flat', 'per_period'], modes: [] },
  { code: 'FP-13', name: 'Seller-sponsored access', stream: 1, route: 'moniepoint', payerRules: ['seller'], bases: ['flat', 'per_unit'], modes: [] },
  { code: 'FP-14', name: 'Promotion products', stream: 3, route: 'paystack', payerRules: ['seller', 'agency', 'developer', 'partner'], bases: ['flat', 'per_period'], modes: [] },
  { code: 'FP-15', name: 'REALTIQ Templates subscription', stream: 3, route: 'paystack', payerRules: ['seller', 'agency', 'developer'], bases: ['flat', 'per_period'], modes: [] },
  { code: 'FP-16', name: 'Lawyer-checked upgrade', stream: 1, route: 'moniepoint', payerRules: ['template_user'], bases: ['flat'], modes: [] },
  { code: 'FP-17', name: 'Market analytics reports', stream: 1, route: 'moniepoint', payerRules: ['buyer', 'investor'], bases: ['flat', 'per_unit'], modes: [] },
  { code: 'FP-18', name: 'Verified seller', stream: 1, route: 'moniepoint', payerRules: ['individual_owner'], bases: ['flat'], modes: [] },
  { code: 'FP-19', name: 'Listing verification', stream: 1, route: 'moniepoint', payerRules: ['seller'], bases: ['flat', 'per_unit'], modes: [] },
  { code: 'FP-20', name: 'Title verification', stream: 1, route: 'moniepoint', payerRules: ['seller'], bases: ['flat', 'per_unit', 'state_band'], modes: ['upfront', 'deferred'], streamByMode: { upfront: 1, deferred: 2 } },
  { code: 'FP-21', name: 'Estate root-title verification', stream: 1, route: 'moniepoint', payerRules: ['developer'], bases: ['flat', 'per_unit'], modes: [] },
  { code: 'FP-22', name: 'Re-verification', stream: 1, route: 'moniepoint', payerRules: ['seller'], bases: ['flat'], modes: [] },
  { code: 'FP-23', name: 'Mortgage referral fee', stream: null, route: null, payerRules: ['lender'], bases: [], modes: [] },
  { code: 'FP-24', name: 'Aggregated data products', stream: null, route: null, payerRules: ['institution'], bases: [], modes: [] },
  { code: 'FP-25', name: 'Remote purchase bundle', stream: 1, route: 'moniepoint', payerRules: ['buyer'], bases: ['flat'], modes: [] },
];

export const FEE_PAYER_OPTIONS: Readonly<Record<string, string>> = {
  buyer: 'Buyer', seller: 'Seller', split: 'Split between buyer and seller', developer: 'Developer', agency: 'Agency', partner: 'Partner',
  profile: 'Profile', agent: 'Agent', template_user: 'Template user', investor: 'Investor', individual_owner: 'Individual owner', lender: 'Lender', institution: 'Institution',
};
export const FEE_BASIS_LABELS: Readonly<Record<string, string>> = {
  flat: 'Flat amount', percentage: 'Percentage', marginal_bands: 'Marginal bands', per_unit: 'Per unit', per_seat: 'Per seat', per_period: 'Per period', state_band: 'State band',
};

export const feeProductFor = (code: unknown): FeeProductDefinition | undefined => FEE_PRODUCTS.find((product) => product.code === code);
export const feeStreamFor = (product: FeeProductDefinition, mode: unknown): 1 | 2 | 3 | null =>
  product.streamByMode ? product.streamByMode[String(mode)] ?? null : product.stream;
export const isAlwaysDisabledFeeProduct = (code: unknown) => code === 'FP-23' || code === 'FP-24';
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const initialEntry = (product: FeeProductDefinition, mode?: string) => ({
  code: product.code,
  name: product.name,
  stream: feeStreamFor(product, mode),
  route: product.route,
  enabled: false,
  payerRule: product.payerRules.length === 1 ? product.payerRules[0] : '',
  basis: isAlwaysDisabledFeeProduct(product.code) ? null : '',
  mode: mode ?? null,
  vatTreatment: 'taxable',
  effectiveFrom: null,
  currencies: [],
});

export const createEmptyFeeSchedule = (): Record<string, unknown> => ({
  entries: FEE_PRODUCTS.flatMap((product) => product.code === 'FP-06'
    ? [initialEntry(product, 'standard'), initialEntry(product, 'protected')]
    : product.code === 'FP-20'
      ? [initialEntry(product, 'upfront'), initialEntry(product, 'deferred')]
      : [initialEntry(product)]),
});

const asDraft = (value: unknown): unknown => {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(asDraft);
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, asDraft(child)]));
  return value;
};

export const createFeeScheduleDraft = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value) || !Array.isArray(value.entries)) return createEmptyFeeSchedule();
  const entries = asDraft(value.entries);
  return {
    entries: Array.isArray(entries) ? entries.filter(isRecord).map((entry) => ({
      ...entry,
      currencies: Array.isArray(entry.currencies) ? entry.currencies.filter(isRecord).map((row) => {
        const currency = row.currency;
        const { amountMinor, unitAmountMinor, minimumMinor, maximumMinor, bands, stateBandAmounts, ...other } = row;
        return {
          ...other,
          amount: minorAmountToMajorInput(amountMinor, currency),
          ratePercent: row.ratePercent,
          unitAmount: minorAmountToMajorInput(unitAmountMinor, currency),
          minimum: minorAmountToMajorInput(minimumMinor, currency),
          maximum: minorAmountToMajorInput(maximumMinor, currency),
          bands: Array.isArray(bands) ? bands.filter(isRecord).map((band) => ({
            upTo: minorAmountToMajorInput(band.upToMinor, currency),
            ratePercent: band.ratePercent,
          })) : [],
          ...(Array.isArray(stateBandAmounts) ? {
            stateBandAmounts: stateBandAmounts.filter(isRecord).map((item) => ({
              band: item.band,
              amount: minorAmountToMajorInput(item.amountMinor, currency),
            })),
          } : {}),
        };
      }) : [],
    })) : [],
  };
};

const asEntries = (value: unknown): Record<string, unknown>[] =>
  isRecord(value) && Array.isArray(value.entries) ? value.entries.filter(isRecord) : [];
const numberFromDraft = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
};
const nullableNumber = (value: unknown) => value === null || value === '' || value === undefined ? null : numberFromDraft(value);
const normalizeNumberInput = (value: unknown): AdminPolicyJsonValue => {
  if (value === null || value === '' || value === undefined) return null;
  const number = numberFromDraft(value);
  return number === null ? String(value) : number;
};
const minorAmountToMajorInput = (value: unknown, currency: unknown): string => {
  if (value === null || value === undefined || value === '') return '';
  if (currency !== 'NGN' && currency !== 'USD') return String(value);
  const raw = String(value).trim();
  if (!/^\d+$/.test(raw)) return raw;
  const minor = Number(raw);
  if (!Number.isSafeInteger(minor)) return raw;
  const whole = Math.floor(minor / 100);
  const fraction = String(minor % 100).padStart(2, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
};
const majorAmountToMinor = (value: unknown, currency: unknown): AdminPolicyJsonValue => {
  if (value === null || value === undefined || value === '') return null;
  const raw = String(value).trim();
  const match = raw.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match || (currency !== 'NGN' && currency !== 'USD')) return raw;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0') || '0');
  const minor = whole * 100 + fraction;
  return Number.isSafeInteger(minor) ? minor : raw;
};
const validIsoDateTime = (value: unknown) => {
  if (typeof value !== 'string') return false;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|([+-])(\d{2}):?(\d{2}))$/);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHour = offsetHourText === undefined ? 0 : Number(offsetHourText);
  const offsetMinute = offsetMinuteText === undefined ? 0 : Number(offsetMinuteText);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return Boolean(daysInMonth && day >= 1 && day <= daysInMonth && hour <= 23 && minute <= 59 && second <= 59
    && offsetHour <= 14 && offsetMinute <= 59 && (offsetHour !== 14 || offsetMinute === 0) && Number.isFinite(Date.parse(value)));
};
const validPercent = (value: unknown) => {
  const number = numberFromDraft(value);
  return number !== null && number >= 0 && number <= 100 && /^\d+(?:\.\d{1,6})?$/.test(String(value).trim());
};

const rowCurrency = (source: Record<string, unknown>, currency: unknown, basis: unknown): Record<string, AdminPolicyJsonValue> => {
  const numeric = (key: string) => normalizeNumberInput(source[key]);
  const bands = Array.isArray(source.bands) ? source.bands.filter(isRecord).map((band) => ({
    upToMinor: majorAmountToMinor(band.upTo, currency),
    ratePercent: normalizeNumberInput(band.ratePercent),
  })) : [];
  const row: Record<string, AdminPolicyJsonValue> = {
    currency: typeof currency === 'string' ? currency : '',
    amountMinor: majorAmountToMinor(source.amount, currency),
    ratePercent: numeric('ratePercent'),
    unitAmountMinor: majorAmountToMinor(source.unitAmount, currency),
    bands,
    minimumMinor: majorAmountToMinor(source.minimum, currency),
    maximumMinor: majorAmountToMinor(source.maximum, currency),
  };
  if (basis === 'state_band' || Object.prototype.hasOwnProperty.call(source, 'stateBandAmounts')) {
    row.stateBandAmounts = Array.isArray(source.stateBandAmounts) ? source.stateBandAmounts.filter(isRecord).map((item) => ({
      band: normalizeNumberInput(item.band),
      amountMinor: majorAmountToMinor(item.amount, currency),
    })) : [];
  }
  return row;
};

const normalizeEntry = (source: Record<string, unknown>): Record<string, AdminPolicyJsonValue> => {
  const code = typeof source.code === 'string' ? source.code : '';
  const basis = typeof source.basis === 'string' && source.basis ? source.basis : null;
  const currencies = Array.isArray(source.currencies) ? source.currencies.filter(isRecord).map((row) => rowCurrency(row, row.currency, basis)) : [];
  return {
    code,
    name: typeof source.name === 'string' ? source.name : '',
    stream: numberFromDraft(source.stream),
    route: typeof source.route === 'string' ? source.route : null,
    enabled: source.enabled === true || source.enabled === 'true',
    payerRule: typeof source.payerRule === 'string' ? source.payerRule : '',
    basis,
    mode: typeof source.mode === 'string' && source.mode ? source.mode : null,
    vatTreatment: typeof source.vatTreatment === 'string' ? source.vatTreatment : '',
    effectiveFrom: source.effectiveFrom === null || source.effectiveFrom === '' || source.effectiveFrom === undefined
      ? null : String(source.effectiveFrom),
    currencies,
  };
};

const validateFeeScheduleValue = (value: unknown): string[] => {
  const entries = asEntries(value);
  const errors: string[] = [];
  if (entries.length !== 24 && entries.length !== 25) errors.push('Add exactly one row for every fee product, both transaction-fee modes, and one or both title-verification modes.');
  const counts = new Map<string, number>();
  const pairSet = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const path = `entries[${index}]`;
    const product = feeProductFor(entry.code);
    if (!product) { errors.push(`${path}.code: choose a supported fee product.`); continue; }
    counts.set(product.code, (counts.get(product.code) ?? 0) + 1);
    const mode = product.modes.length ? entry.mode : null;
    const pair = `${product.code}:${mode ?? ''}`;
    if (pairSet.has(pair)) errors.push(`${path}.mode: this fee product and mode already have a row.`);
    pairSet.add(pair);
    if (entry.name !== product.name) errors.push(`${path}.name: use the product name shown for ${product.code}.`);
    if (entry.stream !== feeStreamFor(product, entry.mode)) errors.push(`${path}.stream: use the registered revenue stream for ${product.code} and its selected mode.`);
    if (entry.route !== product.route) errors.push(`${path}.route: use the registered collection route for ${product.code}.`);
    if (entry.vatTreatment !== 'taxable') errors.push(`${path}.vatTreatment: this product uses the taxable setting.`);
    if (!product.payerRules.includes(String(entry.payerRule))) errors.push(`${path}.payerRule: choose a payer allowed for ${product.code}.`);
    if (product.modes.length ? !product.modes.includes(String(entry.mode)) : entry.mode !== null) errors.push(`${path}.mode: choose a supported mode for ${product.code}.`);
    if (isAlwaysDisabledFeeProduct(product.code)) {
      if (entry.enabled === true) errors.push(`${path}: FP-23 and FP-24 cannot be enabled.`);
      if (entry.basis !== null || entry.effectiveFrom !== null || (Array.isArray(entry.currencies) && entry.currencies.length !== 0)) {
        errors.push(`${path}: this product must have no fee basis, effective date, or currency values.`);
      }
      continue;
    }
    const enabled = entry.enabled === true;
    if (entry.enabled !== true && entry.enabled !== false) errors.push(`${path}.enabled: choose enabled or disabled.`);
    const basis = typeof entry.basis === 'string' ? entry.basis : null;
    if (enabled && (!basis || !product.bases.includes(basis))) errors.push(`${path}.basis: choose a fee basis allowed for ${product.code}.`);
    if (!enabled && basis && !product.bases.includes(basis)) errors.push(`${path}.basis: choose a fee basis allowed for ${product.code}, or leave it unset while disabled.`);
    if (enabled && !validIsoDateTime(entry.effectiveFrom)) errors.push(`${path}.effectiveFrom: enter the date and time when this fee becomes active.`);
    if (!enabled && entry.effectiveFrom !== null && entry.effectiveFrom !== '' && !validIsoDateTime(entry.effectiveFrom)) errors.push(`${path}.effectiveFrom: enter a valid date and time or leave it unset.`);
    const currencyRows = Array.isArray(entry.currencies) ? entry.currencies.filter(isRecord) : [];
    if (enabled && (!currencyRows.some((row) => row.currency === 'NGN') || currencyRows.length < 1)) errors.push(`${path}.currencies: an enabled fee must include NGN.`);
    if (currencyRows.length > 2) errors.push(`${path}.currencies: use no more than two currencies.`);
    const seenCurrencies = new Set<string>();
    for (const [currencyIndex, row] of currencyRows.entries()) {
      const currencyPath = `${path}.currencies[${currencyIndex}]`;
      const currency = String(row.currency ?? '');
      if (!['NGN', 'USD'].includes(currency)) errors.push(`${currencyPath}.currency: choose NGN or USD.`);
      if (seenCurrencies.has(currency)) errors.push(`${path}.currencies: currencies must not be duplicated.`);
      seenCurrencies.add(currency);
      const minorMultiple = currency === 'NGN' ? 100 : 1;
      const checkMinor = (raw: unknown, field: string, allowNull: boolean) => {
        const stateBandMatch = field.match(/^stateBandAmounts\[(\d+)\]/);
        const label = stateBandMatch
          ? `title-verification band ${Number(stateBandMatch[1]) + 1} amount`
          : ({ amountMinor: 'amount', unitAmountMinor: 'unit amount', minimumMinor: 'minimum amount', maximumMinor: 'maximum amount' } as Record<string, string>)[field] ?? 'amount';
        const fieldName = `${product.name} ${currency} ${label}`;
        const number = nullableNumber(raw);
        const isBlank = raw === null || raw === '' || raw === undefined;
        if (number === null && allowNull && isBlank) return null;
        if (number === null || !Number.isSafeInteger(number) || number < 0) {
          if (enabled || !isBlank) {
            const rawText = String(raw ?? '').trim();
            const guidance = currency === 'NGN' && rawText.includes('.')
              ? 'enter a whole naira amount.'
              : currency === 'USD' && /^\d+\.\d{3,}$/.test(rawText)
                ? 'enter up to two decimal places.'
                : 'enter a valid amount of zero or more.';
            errors.push(`${fieldName}: ${guidance}`);
          }
          return null;
        }
        if (number % minorMultiple !== 0) errors.push(`${fieldName}: ${currency === 'NGN' ? 'enter a whole naira amount.' : 'enter an amount with no more than two decimal places.'}`);
        return number;
      };
      const min = checkMinor(row.minimumMinor, 'minimumMinor', true);
      const max = checkMinor(row.maximumMinor, 'maximumMinor', true);
      if (min !== null && max !== null && max < min) errors.push(`${product.name} ${currency} maximum amount: must be at least the minimum amount.`);
      if (!basis) {
        const hasPriceData = row.amountMinor !== null || row.ratePercent !== null || row.unitAmountMinor !== null
          || row.minimumMinor !== null || row.maximumMinor !== null
          || (Array.isArray(row.bands) && row.bands.length > 0) || Object.prototype.hasOwnProperty.call(row, 'stateBandAmounts');
        if (enabled) errors.push(`${currencyPath}: choose a fee basis before entering prices.`);
        else if (hasPriceData) errors.push(`${currencyPath}: clear price fields or choose a fee basis before keeping these values.`);
        continue;
      }
      const amount = checkMinor(row.amountMinor, 'amountMinor', basis !== 'flat');
      const unitAmount = checkMinor(row.unitAmountMinor, 'unitAmountMinor', !['per_unit', 'per_seat', 'per_period'].includes(basis));
      if (basis === 'flat' && enabled && amount === null) errors.push(`${product.name} ${currency} amount: enter a flat amount.`);
      if (['per_unit', 'per_seat', 'per_period'].includes(basis) && enabled && unitAmount === null) errors.push(`${product.name} ${currency} unit amount: enter an amount.`);
      const hasAmount = row.amountMinor !== null && row.amountMinor !== '';
      const hasRate = row.ratePercent !== null && row.ratePercent !== '';
      const hasUnitAmount = row.unitAmountMinor !== null && row.unitAmountMinor !== '';
      if (basis !== 'flat' && hasAmount) errors.push(`${product.name} ${currency} amount: clear this for the selected fee basis.`);
      if (basis !== 'percentage' && hasRate) errors.push(`${product.name} ${currency} rate: clear this for the selected fee basis.`);
      if (!['per_unit', 'per_seat', 'per_period'].includes(basis) && hasUnitAmount) errors.push(`${product.name} ${currency} unit amount: clear this for the selected fee basis.`);
      if (basis === 'percentage') {
        if ((enabled || hasRate) && !validPercent(row.ratePercent)) errors.push(`${product.name} ${currency} rate: enter a percentage from 0 to 100 with no more than six decimal places.`);
      } else if (row.ratePercent !== null && row.ratePercent !== '') errors.push(`${product.name} ${currency} rate: clear this for the selected fee basis.`);
      if (basis !== 'marginal_bands' && Array.isArray(row.bands) && row.bands.length) errors.push(`${currencyPath}.bands: bands are only used with marginal bands.`);
      if (basis === 'marginal_bands' && (enabled || (Array.isArray(row.bands) && row.bands.length > 0))) {
        const bands = Array.isArray(row.bands) ? row.bands.filter(isRecord) : [];
        if (!bands.length) errors.push(`${currencyPath}.bands: add at least one marginal band.`);
        let previous = -1;
        bands.forEach((band, bandIndex) => {
          const upTo = nullableNumber(band.upToMinor);
          const isFinal = bandIndex === bands.length - 1;
          if (band.upToMinor !== null && band.upToMinor !== '' && band.upToMinor !== undefined && upTo === null) errors.push(`${product.name} ${currency} band ${bandIndex + 1} limit: enter a valid amount.`);
          if (isFinal ? upTo !== null : upTo === null || upTo <= previous) errors.push(`${product.name} ${currency} band ${bandIndex + 1} limit: enter a higher amount; the final band has no upper limit.`);
          if (upTo !== null) {
            if (!Number.isSafeInteger(upTo) || upTo < 0 || upTo % minorMultiple !== 0) errors.push(`${product.name} ${currency} band ${bandIndex + 1} limit: enter a valid increasing amount${currency === 'NGN' ? ' in whole naira' : ''}.`);
            previous = upTo;
          }
          if (!validPercent(band.ratePercent)) errors.push(`${product.name} ${currency} band ${bandIndex + 1} rate: enter a percentage from 0 to 100 with no more than six decimal places.`);
        });
      }
      const stateBands = Array.isArray(row.stateBandAmounts) ? row.stateBandAmounts.filter(isRecord) : [];
      if (basis === 'state_band' && (enabled || stateBands.length > 0)) {
        const values = stateBands.map((stateBand) => numberFromDraft(stateBand.band));
        if (stateBands.length !== 3 || values.some((band) => band === null) || new Set(values).size !== 3 || [1, 2, 3].some((band) => !values.includes(band))) {
          errors.push(`${product.name} ${currency} title-verification amounts: enter one amount for each of the three bands.`);
        }
        stateBands.forEach((stateBand, bandIndex) => checkMinor(stateBand.amountMinor, `stateBandAmounts[${bandIndex}].amountMinor`, false));
      } else if (basis !== 'state_band' && Object.prototype.hasOwnProperty.call(row, 'stateBandAmounts')) errors.push(`${product.name} ${currency} title-verification amounts: clear these values unless using state-band pricing.`);
      if (basis !== 'marginal_bands' && Array.isArray(row.bands) && row.bands.length) errors.push(`${currencyPath}.bands: leave bands empty for the selected fee basis.`);
      if (basis === 'state_band' && (hasAmount || hasRate || hasUnitAmount || (Array.isArray(row.bands) && row.bands.length))) {
        errors.push(`${currencyPath}: state-band pricing uses only its three band amounts.`);
      }
      if (basis === 'state_band' && (row.minimumMinor !== null || row.maximumMinor !== null)) errors.push(`${product.name} ${currency} title-verification pricing does not use minimum or maximum amounts.`);
    }
  }
  for (const product of FEE_PRODUCTS) {
    const count = counts.get(product.code) ?? 0;
    const required = product.code === 'FP-06' ? 2 : 1;
    const maximum = product.code === 'FP-20' ? 2 : required;
    if (count < required || count > maximum) {
      const expectation = required === maximum ? `exactly ${required}` : `at least ${required} and at most ${maximum}`;
      errors.push(`entries: ${product.code} needs ${expectation} row${maximum === 1 ? '' : 's'}.`);
    }
  }
  const fp06Modes = entries.filter((entry) => entry.code === 'FP-06').map((entry) => entry.mode);
  if (!fp06Modes.includes('standard') || !fp06Modes.includes('protected')) errors.push('entries: include both standard and protected transaction-fee rows.');
  return [...new Set(errors)];
};

export const validateFeeSchedule = (draft: unknown): string[] => {
  const entries = asEntries(draft).map(normalizeEntry);
  return validateFeeScheduleValue({ entries });
};

export const serializeFeeScheduleDraft = (draft: unknown): { value: AdminPolicyJsonValue | null; errors: string[] } => {
  const entries = asEntries(draft).map(normalizeEntry);
  const value: Record<string, AdminPolicyJsonValue> = { entries };
  const errors = validateFeeScheduleValue(value);
  return { value: errors.length ? null : value, errors };
};

export const setFeeProductForEntry = (entry: Record<string, unknown>, code: string): Record<string, unknown> => {
  const product = feeProductFor(code);
  if (!product) return entry;
  const oldPayer = typeof entry.payerRule === 'string' && product.payerRules.includes(entry.payerRule) ? entry.payerRule : '';
  const oldBasis = typeof entry.basis === 'string' && product.bases.includes(entry.basis) ? entry.basis : '';
  const oldMode = typeof entry.mode === 'string' && product.modes.includes(entry.mode) ? entry.mode : null;
  const isUnavailable = isAlwaysDisabledFeeProduct(code);
  const resetCurrencies = oldBasis && Array.isArray(entry.currencies) ? entry.currencies.map((raw) => {
    if (!isRecord(raw)) return raw;
    return {
      currency: raw.currency,
      amount: '',
      ratePercent: '',
      unitAmount: '',
      bands: oldBasis === 'marginal_bands' ? [{ upTo: null, ratePercent: '' }] : [],
      minimum: raw.minimum ?? null,
      maximum: raw.maximum ?? null,
      ...(oldBasis === 'state_band' ? { stateBandAmounts: [1, 2, 3].map((band) => ({ band, amount: '' })) } : {}),
    };
  }) : [];
  return {
    ...entry,
    code: product.code,
    name: product.name,
    stream: feeStreamFor(product, oldMode),
    route: product.route,
    enabled: isUnavailable ? false : entry.enabled === true || entry.enabled === 'true',
    payerRule: oldPayer || (product.payerRules.length === 1 ? product.payerRules[0] : ''),
    basis: isUnavailable ? null : oldBasis,
    mode: oldMode,
    vatTreatment: 'taxable',
    effectiveFrom: isUnavailable ? null : entry.effectiveFrom ?? null,
    currencies: isUnavailable ? [] : resetCurrencies,
  };
};

