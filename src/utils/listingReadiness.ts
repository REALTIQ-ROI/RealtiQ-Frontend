import { ApiRequestError } from '../lib/axios';

export const transactionFeePayers = ['buyer', 'seller', 'split'] as const;
export type TransactionFeePayer = typeof transactionFeePayers[number];
export const isTransactionFeePayer = (value: unknown): value is TransactionFeePayer =>
  typeof value === 'string' && (transactionFeePayers as readonly string[]).includes(value);

// Saved canonical values may include the split percentage alongside the payer.
export const readTransactionFeePayer = (value: unknown): TransactionFeePayer | '' => {
  const payer = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as { payer?: unknown }).payer : value;
  return isTransactionFeePayer(payer) ? payer : '';
};

export type ListingBlocker = { field: string; code?: string };
const readBlockers = (value: unknown): ListingBlocker[] => Array.isArray(value) ? value.flatMap(item =>
  item && typeof item === 'object' && typeof item.field === 'string'
    ? [{ field: item.field, ...(typeof item.code === 'string' ? { code: item.code } : {}) }] : []) : [];

export const listingBlockers = (error: unknown): ListingBlocker[] => {
  if (!(error instanceof ApiRequestError)) return [];
  const details = error.details && typeof error.details === 'object' ? error.details as { blockers?: unknown } : {};
  const rows = [...readBlockers(error.invalidFieldIssues), ...readBlockers(details.blockers)];
  return rows.filter((row, index) => rows.findIndex(other => other.field === row.field && other.code === row.code) === index);
};

export const listingControl = (field: string): string => {
  const key = field.replace(/^(?:body\.)?canonicalFields\./, '');
  return ({ headline: 'title', askingPrice: 'price', fullBathrooms: 'bathrooms', availability: 'availability',
    paymentOptions: 'paymentOptions', reservePrice: 'reservePrice' } as Record<string, string>)[key] ?? key;
};

const labels: Record<string, string> = {
  LISTING_PUBLICATION_FIELD_REQUIRED: 'Complete this field before submitting for review.',
  LISTING_INTAKE_FIELD_REQUIRED: 'Complete this required listing detail.',
  LISTING_RESIDENTIAL_ROOM_REQUIRED: 'Enter the room count before submitting.',
  LISTING_PAYMENT_OPTION_REQUIRED: 'Choose at least one published payment option.',
  LISTING_PUBLICATION_PRICE_REQUIRED: 'Enter an asking price or select Price on application.',
  LISTING_POA_PRICE_MUST_BE_UNSET: 'Clear the asking price when using Price on application.',
  LISTING_RESERVE_EXCEEDS_ASKING: 'Review the private reserve and asking price. The reserve cannot exceed the asking price.',
  DECISION_POA_RESERVE_BOUND_REQUIRED: 'Publication is held until the approved pricing policy supports a private reserve with Price on application.',
};
export const listingBlockerMessage = (blocker: ListingBlocker): string =>
  blocker.field.replace(/^canonicalFields\./, '') === 'availability'
    ? 'Review the listing lifecycle state in the authorized availability workflow.'
    : labels[blocker.code ?? ''] ?? 'Review this field before submitting for review.';
export const listingBlockerErrors = (rows: ListingBlocker[]): Record<string, string> =>
  Object.fromEntries(rows.map(row => [listingControl(row.field), listingBlockerMessage(row)]));
