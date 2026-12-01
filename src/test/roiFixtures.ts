import { marketFields, type ROIAssumptionsResponse } from '../services/roiService';

export const roiAssumptionsFixture = (): ROIAssumptionsResponse => ({
  assumptions: {
    inflation: null, mmf: null, mpr: null, usdNgn: null, usInflation: null, usTreasury: null,
    defaultAlpha: 15, defaultBeta: 0.25, effectiveDate: null, updatedBy: null,
  },
  marketValues: Object.fromEntries(marketFields.map((field) => [field, {
    key: field, label: `Reported ${field}`, status: 'unavailable', value: null,
    unit: field === 'usdNgn' ? 'NGN_per_USD' : 'percent',
    provider: 'test_official_provider', series: `TEST_${field}`, sourceUrl: 'https://example.org/source',
    effectiveAt: null, fetchedAt: null, attemptedAt: '2026-12-01T00:00:00.000Z',
    sourceNote: `Official observation for ${field}.`, reasonCode: 'ROI_MARKET_SOURCE_UNAVAILABLE',
  }])) as ROIAssumptionsResponse['marketValues'],
  sourcesByField: {
    inflation: 'unavailable', mmf: 'unavailable', mpr: 'unavailable', usdNgn: 'unavailable',
    usInflation: 'unavailable', usTreasury: 'unavailable', defaultAlpha: 'model_parameter', defaultBeta: 'model_parameter',
  },
  marketDataRefreshedAt: '2026-12-01T00:00:00.000Z',
});
