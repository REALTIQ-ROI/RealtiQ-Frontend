import { ApiRequestError } from '../../lib/axios';
import type { MarketField, ROIMarketObservation, SaveROIAssumptionsPayload } from '../../services/roiService';

export const assumptionLabels: Record<keyof SaveROIAssumptionsPayload, string> = {
  inflation: 'Nigeria inflation',
  mmf: 'Zenith Money Market Fund yield',
  mpr: 'CBN Monetary Policy Rate',
  usdNgn: 'USD/NGN',
  usInflation: 'U.S. inflation',
  usTreasury: 'U.S. Treasury 10-year yield',
  defaultAlpha: 'Default Alpha',
  defaultBeta: 'Default Beta',
  effectiveDate: 'Effective date',
};

export const formatAssumption = (value: number | null | undefined, unit?: ROIMarketObservation['unit']) => {
  if (value == null || !Number.isFinite(value)) return 'Unavailable';
  // String preserves the API's numeric precision without rounding the editable value.
  return unit === 'NGN_per_USD' ? `${String(value)} NGN per USD` : unit === 'percent' ? `${String(value)}%` : String(value);
};

export const marketUnit = (field: MarketField) => field === 'usdNgn' ? 'NGN_per_USD' : 'percent';

export const safeSourceUrl = (value: string | null | undefined): string | undefined => {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined;
  } catch { return undefined; }
};

export const roiFieldErrors = (error: unknown): Record<string, string> => {
  if (!(error instanceof ApiRequestError)) return {};
  const errors: Record<string, string> = {};
  for (const field of error.invalidFields ?? []) errors[field] = field === 'usdNgn' || field === 'entryUsdNgn'
    ? 'Enter a rate greater than zero.' : 'Enter a valid numeric value.';
  for (const field of error.unavailableInputs ?? []) errors[field] = 'No available market source. Enter an explicit numeric value.';
  for (const item of error.fieldErrors ?? []) {
    if (item.path && item.msg) errors[item.path.replace(/^inputs\./, '')] = item.msg;
  }
  return errors;
};

export const roiErrorMessage = (error: unknown): string => {
  const message = error instanceof Error ? error.message : 'Unable to complete the ROI request.';
  if (!(error instanceof ApiRequestError)) return message;
  const fields = error.unavailableInputs ?? error.invalidFields;
  if (!fields?.length) return message;
  return `${message} Fields requiring attention: ${fields.map((field) => assumptionLabels[field as keyof SaveROIAssumptionsPayload] ?? field).join(', ')}.`;
};
