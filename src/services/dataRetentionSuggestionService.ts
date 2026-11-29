import api from '../lib/axios';

const privateRead = { headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } };
const encode = (value: string) => encodeURIComponent(value);

export interface DataRetentionAccountSummary {
  id: string;
  name: string;
  email: string;
  accountStatus: string;
  lastSuccessfulLoginAt?: string | null;
}

export interface DataRetentionSuggestionSummary {
  id: string;
  state: string;
  cycle: number;
  version: number;
  account: Omit<DataRetentionAccountSummary, 'lastSuccessfulLoginAt'>;
  activityAt: string | null;
  eligibleAt: string | null;
  reasons: unknown[];
  maturedFinancialRecordCount: number;
  profileCount: number;
  nextReviewAt: string | null;
}

export interface DataRetentionSuggestionList {
  suggestions: DataRetentionSuggestionSummary[];
  nextCursor: string | null;
}

export interface DataRetentionRecord {
  id: string;
  requestId: string | null;
  recordKind: string;
  recordId: string | null;
  category: string;
  triggerAt: string | null;
  eligibleAt: string | null;
  proposedAction: string;
  state: string;
  reasonCode: string | null;
  details: Record<string, unknown> | null;
}

export interface DataRetentionPolicyStatus {
  version: number;
  approved: boolean;
  executionEnabled: boolean;
  legalHoldEnforcementEnabled: boolean;
}

export interface DataRetentionSuggestionDetail {
  suggestion: Omit<DataRetentionSuggestionSummary, 'account' | 'profileCount'> & { reviewedAt: string | null };
  account: DataRetentionAccountSummary;
  profiles: unknown[];
  deletionRequests: unknown[];
  policy: DataRetentionPolicyStatus;
  deleteAllowed: boolean;
  records: DataRetentionRecord[];
  inventoryErrorCode: string | null;
  history: unknown[];
  nextCursor: string | null;
}

export interface DataRetentionSuggestionQuery {
  limit?: number;
  before?: string;
}

export type DataRetentionDecision = 'preserve' | 'delete';
export interface DataRetentionDecisionBody {
  expectedVersion: number;
  decision: DataRetentionDecision;
}

export const dataRetentionSuggestionService = {
  async list(query: DataRetentionSuggestionQuery = {}): Promise<DataRetentionSuggestionList> {
    const { data } = await api.get<DataRetentionSuggestionList>('/admin/data-retention-suggestions', {
      params: { limit: query.limit ?? 25, ...(query.before ? { before: query.before } : {}) },
      ...privateRead,
    });
    return data;
  },

  async detail(id: string, query: DataRetentionSuggestionQuery = {}): Promise<DataRetentionSuggestionDetail> {
    const { data } = await api.get<DataRetentionSuggestionDetail>(`/admin/data-retention-suggestions/${encode(id)}`, {
      params: { limit: query.limit ?? 100, ...(query.before ? { before: query.before } : {}) },
      ...privateRead,
    });
    return data;
  },

  async decide(id: string, body: DataRetentionDecisionBody, challengeId: string): Promise<void> {
    await api.post(`/admin/data-retention-suggestions/${encode(id)}/decision`, body, {
      headers: { 'X-Step-Up-Challenge': challengeId, 'Cache-Control': 'no-store' },
    });
  },
};
