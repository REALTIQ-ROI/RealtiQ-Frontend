import api from '../lib/axios';

export interface GazetteerStatus {
  state: 'unconfigured' | 'configured' | 'unavailable' | string;
  revision: number;
  activeDataset: Record<string, unknown> | null;
  errorCode?: string | null;
}

export interface GazetteerBaselineEntry {
  externalId: string;
  level: 'state' | 'lga';
  name: string;
  parentExternalId: string | null;
}

export interface NigeriaGazetteerCounts {
  states: number;
  constitutionalLocalGovernmentAreas: number;
  fctAreaCouncils: number;
  lgaSelectorEntries: number;
  totalEntries: number;
}

export interface NigeriaGazetteerCandidate {
  state: 'candidate' | 'unavailable' | string;
  approved: false;
  sourceKind: 'official_dataset' | string;
  sourceReference: string;
  sourceAttribution: {
    dataset: string;
    datasetDate: string;
    datasetUrl: string;
    license: string;
    lineage: string;
    constitutionalReference: string;
    classificationNote: string;
  };
  expectedCounts: NigeriaGazetteerCounts;
  actualCounts: NigeriaGazetteerCounts;
  entries: GazetteerBaselineEntry[];
}

export interface GazetteerPolicyOptions {
  bands: Array<{ value: number; key: string; label: string }>;
  travelCostModes: Array<{ value: string; label: string }>;
}

export interface GazetteerStateOption {
  stateId: string;
  name: string;
}

export interface GazetteerStatesResponse {
  state: 'ready' | 'unconfigured' | 'incomplete' | 'unavailable' | string;
  approved: boolean;
  revision: number;
  expectedCount: number;
  actualCount: number;
  reasonCode: string | null;
  states: GazetteerStateOption[];
  policyOptions: GazetteerPolicyOptions;
}

export interface GazetteerRevision {
  id: string;
  state: 'draft' | 'pending' | 'approved' | 'rejected' | string;
  baseRevision: number;
  sourceKind: string;
  sourceReference: string;
  rowCount: number;
  digest: string | null;
  preparedBy: string;
  preparedProfile: string;
  approvedBy: string | null;
  approvedProfile: string | null;
  decidedAt: string | null;
  reason: string;
  decisionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GazetteerRevisionPage {
  revisions: GazetteerRevision[];
  nextCursor: string | null;
  current: { state: string; revision: number; activeDataset: Record<string, unknown> | null };
}

export interface PrepareGazetteerRevisionInput {
  sourceKind: string;
  sourceReference: string;
  reason: string;
  expectedRevision: number;
  operationKey: string;
}

export interface AddGazetteerEntriesInput {
  operationKey: string;
  entries: GazetteerBaselineEntry[];
}

export const splitGazetteerEntries = (entries: GazetteerBaselineEntry[], batchSize = 100): GazetteerBaselineEntry[][] => {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) return [];
  return Array.from({ length: Math.ceil(entries.length / batchSize) }, (_, index) => entries.slice(index * batchSize, (index + 1) * batchSize));
};

const noStore = { headers: { 'Cache-Control': 'no-store' } };

export const adminGazetteerService = {
  async getStatus(): Promise<GazetteerStatus> {
    const { data } = await api.get<GazetteerStatus>('/admin/gazetteer/status', noStore);
    return data;
  },

  async getNigeriaBaseline(): Promise<NigeriaGazetteerCandidate> {
    const { data } = await api.get<NigeriaGazetteerCandidate>('/admin/gazetteer/nigeria-baseline', {
      headers: { 'Cache-Control': 'private, no-store' },
    });
    return data;
  },

  async getStates(): Promise<GazetteerStatesResponse> {
    const { data } = await api.get<GazetteerStatesResponse>('/admin/gazetteer/states', noStore);
    return data;
  },

  async getRevisions(options: { limit?: number; before?: string } = {}): Promise<GazetteerRevisionPage> {
    const { data } = await api.get<GazetteerRevisionPage>('/admin/gazetteer/revisions', {
      ...noStore,
      params: { limit: options.limit ?? 25, ...(options.before ? { before: options.before } : {}) },
    });
    return data;
  },

  async prepareRevision(input: PrepareGazetteerRevisionInput, challengeId: string): Promise<{ revision: GazetteerRevision }> {
    if (!challengeId.trim()) throw new Error('Confirm this change before preparing the location dataset.');
    const { data } = await api.post<{ revision: GazetteerRevision }>('/admin/gazetteer/revisions', input, {
      headers: { 'X-Step-Up-Challenge': challengeId },
    });
    return data;
  },

  async addEntries(revisionId: string, input: AddGazetteerEntriesInput, challengeId: string): Promise<{ revisionId: string; added: number; idempotent: boolean; rowCount: number }> {
    if (!challengeId.trim()) throw new Error('Confirm this change before adding location names.');
    const { data } = await api.post<{ revisionId: string; added: number; idempotent: boolean; rowCount: number }>(
      `/admin/gazetteer/revisions/${encodeURIComponent(revisionId)}/entries`,
      input,
      { headers: { 'X-Step-Up-Challenge': challengeId } },
    );
    return data;
  },

  async decideRevision(revisionId: string, body: { decision: 'approved' | 'rejected'; reason: string }, challengeId: string): Promise<{ revision: GazetteerRevision }> {
    if (!challengeId.trim()) throw new Error('Confirm this decision before continuing.');
    const { data } = await api.post<{ revision: GazetteerRevision }>(
      `/admin/gazetteer/revisions/${encodeURIComponent(revisionId)}/decision`,
      body,
      { headers: { 'X-Step-Up-Challenge': challengeId } },
    );
    return data;
  },
};
