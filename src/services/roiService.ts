import api, { type AuthlessRequestConfig } from '../lib/axios';
import type { MediaItem } from '../types';

export const marketFields = ['inflation', 'mmf', 'mpr', 'usdNgn', 'usInflation', 'usTreasury'] as const;
export type MarketField = typeof marketFields[number];
export type AssumptionSource = 'admin_configured' | 'market' | 'unavailable' | 'model_parameter';
export interface ROIMarketObservation {
  key: string;
  label: string;
  status: 'available' | 'stale' | 'unavailable';
  value: number | null;
  unit: 'percent' | 'NGN_per_USD';
  provider: string | null;
  series: string | null;
  sourceUrl: string | null;
  effectiveAt: string | null;
  fetchedAt: string | null;
  attemptedAt: string | null;
  sourceNote: string | null;
  reasonCode: string | null;
}

export interface ROIAssumptions {
  _id?: string;
  inflation: number | null;
  mmf: number | null;
  mpr: number | null;
  usdNgn: number | null;
  usInflation: number | null;
  usTreasury: number | null;
  defaultAlpha: number;
  defaultBeta: number;
  effectiveDate?: string | null;
  updatedBy?: string | null;
}

export interface ROIAssumptionsResponse {
  assumptions: ROIAssumptions;
  marketValues: Record<MarketField, ROIMarketObservation>;
  marketDataRefreshedAt: string | null;
  sourcesByField: Record<MarketField | 'defaultAlpha' | 'defaultBeta', AssumptionSource>;
}

export type SaveROIAssumptionsPayload = Partial<Record<MarketField | 'defaultAlpha' | 'defaultBeta', number>> & {
  effectiveDate?: string;
};

export interface ROICalculationInputs {
  cost: number;
  startDate: string;
  endDate: string;
  inflation?: number;
  mmf?: number;
  mpr?: number;
  usdNgn?: number;
  entryUsdNgn?: number;
  usInflation?: number;
  usTreasury?: number;
  alpha?: number;
  beta?: number;
  targetUsd: number;
}

export interface ROICalculationResults {
  baseHurdle: number;
  mprAdjustment: number;
  annualTargetROI: number;
  monthsDiff: number;
  yearsDiff: number;
  finalSellingPrice: number;
  finalProfit: number;
  entryUsdValue: number;
  finalTargetUsd: number;
  requiredNairaForUsdTarget: number;
}

export interface ROICalculationResponse {
  results: ROICalculationResults;
}

export interface SavePropertyScenarioPayload {
  source: 'property_detail' | 'roi_calculator' | string;
  inputs: Partial<ROICalculationInputs>;
}

export interface ScenarioProperty {
  _id: string;
  publicReference?: string | null;
  title: string;
  price?: number;
  location?: string;
  media?: MediaItem[];
  propertyType?: string;
}

export interface ROIScenario {
  _id: string;
  property?: ScenarioProperty | string;
  propertyId?: ScenarioProperty | string;
  source?: string;
  inputs: Partial<ROICalculationInputs>;
  results?: ROICalculationResults;
  result?: ROICalculationResults;
  createdAt?: string;
  updatedAt?: string;
}

export interface MarketBenchmarkProperty {
  _id: string;
  publicReference?: string | null;
  title: string;
  price: number;
  location?: string;
  propertyType?: string;
  media?: MediaItem[];
}

export interface MarketBenchmark {
  count: number;
  min: number;
  avg: number;
  max: number;
  properties?: MarketBenchmarkProperty[];
}

export interface MarketBenchmarkQuery {
  location?: string;
  propertyType?: string;
}

const unwrapResults = (payload: ROICalculationResults | ROICalculationResponse): ROICalculationResults =>
  'results' in payload ? payload.results : payload;

const unwrapArray = <T,>(payload: T[] | { scenarios?: T[]; data?: T[] }): T[] => {
  if (Array.isArray(payload)) return payload;
  return payload.scenarios ?? payload.data ?? [];
};

const unwrapBenchmark = (payload: MarketBenchmark | { benchmark?: MarketBenchmark; data?: MarketBenchmark }): MarketBenchmark => {
  if ('benchmark' in payload && payload.benchmark) return payload.benchmark;
  if ('data' in payload && payload.data) return payload.data;
  return payload as MarketBenchmark;
};

export const roiService = {
  async getAssumptions(signal?: AbortSignal): Promise<ROIAssumptionsResponse> {
    const { data } = await api.get<ROIAssumptionsResponse>('/roi/assumptions', {
      skipAuth: true, signal,
      headers: { 'Cache-Control': 'no-cache' },
    } as AuthlessRequestConfig);
    return data;
  },

  async calculate(inputs: ROICalculationInputs): Promise<ROICalculationResults> {
    const { data } = await api.post<ROICalculationResults | ROICalculationResponse>('/roi/calculate', { inputs }, { skipAuth: true } as AuthlessRequestConfig);
    return unwrapResults(data);
  },

  async savePropertyScenario(propertyId: string, payload: SavePropertyScenarioPayload): Promise<ROIScenario> {
    const { data } = await api.post<ROIScenario | { scenario: ROIScenario }>(
      `/properties/${propertyId}/roi/scenarios`,
      payload,
    );
    return 'scenario' in data ? data.scenario : data;
  },

  async getPropertyScenarios(propertyId: string): Promise<ROIScenario[]> {
    const { data } = await api.get<ROIScenario[] | { scenarios?: ROIScenario[]; data?: ROIScenario[] }>(
      `/properties/${propertyId}/roi/scenarios`,
    );
    return unwrapArray(data);
  },

  async getMyScenarios(): Promise<ROIScenario[]> {
    const { data } = await api.get<ROIScenario[] | { scenarios?: ROIScenario[]; data?: ROIScenario[] }>(
      '/users/me/roi/scenarios',
    );
    return unwrapArray(data);
  },

  async createAssumptions(payload: SaveROIAssumptionsPayload): Promise<ROIAssumptionsResponse> {
    const { data, status } = await api.post<ROIAssumptionsResponse>(
      '/admin/roi/assumptions',
      payload,
    );
    if (status !== 201) throw new Error('The server did not confirm a saved assumption record. Refresh to check the active values.');
    return data;
  },

  async getMarketBenchmark(params?: MarketBenchmarkQuery): Promise<MarketBenchmark> {
    const { data } = await api.get<MarketBenchmark | { benchmark: MarketBenchmark; data?: MarketBenchmark }>(
      '/properties/market-benchmark',
      { params },
    );
    return unwrapBenchmark(data);
  },
};
