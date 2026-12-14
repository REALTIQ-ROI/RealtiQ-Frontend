import api from '../lib/axios';
import { createDataProtectionDiagnostic, runDataProtectionRequest, type DataProtectionDiagnosticContext } from '../utils/dataProtectionDiagnostics';

export interface DataProtectionRequestSummary {
  id: string;
  profileId: string;
  requestType: 'access' | 'correction' | 'deletion';
  state: string;
  version: number;
  submittedAt: string;
  reviewedAt: string | null;
  completedAt: string | null;
  resultCodes: string[];
  scopes?: string[];
  correctionFields?: string[];
}

export interface DataProtectionRequestPage {
  requests: DataProtectionRequestSummary[];
  nextCursor: string | null;
}

export interface DataProtectionHistoryPage {
  events: Array<Record<string, unknown>>;
  nextCursor: string | null;
}

export interface DataProtectionExecution {
  requestId: string;
  state: string;
  version: number;
  completedAt: string | null;
  resultCodes: string[];
  job: null | { state: string; dueAt: string | null; attempts: number; progress: { discovered: number; completed: number; preserved: number; blocked: number; processing: number }; resultCodes: string[]; lastErrorCode: string | null; completedAt: string | null };
  export: null | { id: string; state: string; format?: string; size?: number; expiresAt?: string | null; readyAt?: string | null; downloadedAt?: string | null; downloadCount?: number; errorCode?: string | null };
  correction?: null | { state: string; appliedAt?: string | null; resultCode?: string | null; fields?: Array<{ field: string; state: string; reasonCode?: string | null }> };
  deletion: null | { counts: { discovered: number; completed: number; preserved: number; blocked: number; held: number; eligible: number; processing: number }; outcomes: Array<{ recordKind: string; category: string; state: string; reasonCode: string; proposedAction: string; count: number }> };
  completionNotice?: { state: string; outcome: string; attempts: number; lastErrorCode: string | null; acceptedAt: string | null };
}

export interface StaffDataProtectionRequest extends DataProtectionRequestSummary {
  scopes?: string[];
  correctionFields?: string[];
  queue?: { deadlineState: 'scheduled' | 'overdue' | 'unconfigured' | 'closed'; dueAt: string | null; escalationAt?: string | null; escalationQueuedAt?: string | null };
  assignment?: null | { reviewerIdentityId: string; reviewerProfileId: string };
  correctionReview?: { fields: Array<{ field: string; proposedValue: unknown }> };
}

export interface StaffDataProtectionPage {
  requests: StaffDataProtectionRequest[];
  nextCursor: string | null;
  nextQueueCursor: string | null;
}

export type StaffDataProtectionDecision =
  | { expectedVersion: number; action: 'claim' | 'approve' | 'retry' }
  | { expectedVersion: number; action: 'policy_hold' | 'reject'; reasonCode: string };

export interface DataProtectionNoticeDecision {
  expectedVersion: number;
  decision: 'accepted' | 'not_accepted';
  providerReference: string;
}

export type DataProtectionScope = 'account_identity' | 'profile_data' | 'verification' | 'documents' | 'communications' | 'transactions' | 'listing_operations';
export type DataProtectionCorrectionField = 'account_name' | 'account_phone' | 'profile_name' | 'profile_details' | 'verification_record' | 'document_metadata' | 'listing_record';
export interface CreateDataProtectionRequestPayload {
  requestType: 'access' | 'correction' | 'deletion';
  scopes: DataProtectionScope[];
  operationKey: string;
  expectedProfileVersion: number;
  correctionFields?: DataProtectionCorrectionField[];
  corrections?: Partial<Record<DataProtectionCorrectionField, string | Record<string, unknown>>>;
}

export interface WithdrawDataProtectionRequestPayload {
  expectedVersion: number;
}

const base = '/profiles/current/data-protection-requests';
const adminBase = '/admin/data-protection-requests';

export const dataProtectionService = {
  async create(payload: CreateDataProtectionRequestPayload, challengeId: string, context?: DataProtectionDiagnosticContext): Promise<DataProtectionRequestSummary> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('applicant.submit', 'POST', `/api${base}`, { ...context, action: payload.requestType }, Boolean(challengeId)), () => api.post<{ request: DataProtectionRequestSummary }>(base, payload, {
      headers: { 'X-Step-Up-Challenge': challengeId },
    }));
    const { data } = response;
    return data.request;
  },
  async list(before?: string, context?: DataProtectionDiagnosticContext): Promise<DataProtectionRequestPage> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('applicant.list', 'GET', `/api${base}`, { ...context, limit: 25, cursorPresent: Boolean(before) }), () => api.get<DataProtectionRequestPage>(base, {
      params: { limit: 25, ...(before ? { before } : {}) },
    }));
    const { data } = response;
    return data;
  },

  async detail(id: string, context?: DataProtectionDiagnosticContext): Promise<DataProtectionRequestSummary> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('applicant.detail', 'GET', `/api${base}/:id`, context), () => api.get<{ request: DataProtectionRequestSummary }>(`${base}/${encodeURIComponent(id)}`));
    const { data } = response;
    return data.request;
  },

  async withdraw(id: string, payload: WithdrawDataProtectionRequestPayload, challengeId: string, context?: DataProtectionDiagnosticContext): Promise<DataProtectionRequestSummary> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('applicant.withdraw', 'POST', `/api${base}/:id/withdraw`, { ...context, expectedVersion: payload.expectedVersion, stepUpState: 'completed' }, Boolean(challengeId)), () => api.post<{ request: DataProtectionRequestSummary }>(`${base}/${encodeURIComponent(id)}/withdraw`, payload, {
      headers: { 'X-Step-Up-Challenge': challengeId },
    }));
    const { data } = response;
    return data.request;
  },

  async history(id: string, before?: string, context?: DataProtectionDiagnosticContext): Promise<DataProtectionHistoryPage> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('applicant.history', 'GET', `/api${base}/:id/history`, { ...context, limit: 25, cursorPresent: Boolean(before) }), () => api.get<DataProtectionHistoryPage>(`${base}/${encodeURIComponent(id)}/history`, {
      params: { limit: 25, ...(before ? { before } : {}) },
    }));
    const { data } = response;
    return data;
  },

  async execution(id: string, context?: DataProtectionDiagnosticContext): Promise<DataProtectionExecution> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('applicant.execution', 'GET', `/api${base}/:id/execution`, context), () => api.get<DataProtectionExecution>(`${base}/${encodeURIComponent(id)}/execution`));
    const { data } = response;
    return data;
  },

  async adminExecution(id: string, context?: DataProtectionDiagnosticContext): Promise<DataProtectionExecution> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('staff.execution', 'GET', `/api${adminBase}/:id/execution`, context), () => api.get<DataProtectionExecution>(`${adminBase}/${encodeURIComponent(id)}/execution`));
    const { data } = response;
    return data;
  },

  async adminList(query: { limit?: number; state?: string; cursor?: string } = {}, context?: DataProtectionDiagnosticContext): Promise<StaffDataProtectionPage> {
    const limit = query.limit ?? 25;
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('staff.list', 'GET', `/api${adminBase}`, { ...context, ...(query.state ? { stateFilter: query.state } : {}), limit, cursorPresent: Boolean(query.cursor) }), () => api.get<StaffDataProtectionPage>(adminBase, { params: { limit, ...(query.state ? { state: query.state } : {}), ...(query.cursor ? { cursor: query.cursor } : {}) } }));
    const { data } = response;
    return data;
  },
  async adminDetail(id: string, context?: DataProtectionDiagnosticContext): Promise<StaffDataProtectionRequest> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('staff.detail', 'GET', `/api${adminBase}/:id`, context), () => api.get<{ request: StaffDataProtectionRequest }>(`${adminBase}/${encodeURIComponent(id)}`));
    const { data } = response;
    return data.request;
  },
  async adminHistory(id: string, before?: string, context?: DataProtectionDiagnosticContext): Promise<DataProtectionHistoryPage> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('staff.history', 'GET', `/api${adminBase}/:id/history`, { ...context, limit: 25, cursorPresent: Boolean(before) }), () => api.get<DataProtectionHistoryPage>(`${adminBase}/${encodeURIComponent(id)}/history`, { params: { limit: 25, ...(before ? { before } : {}) } }));
    const { data } = response;
    return data;
  },
  async adminDecision(id: string, body: StaffDataProtectionDecision, challengeId: string, context?: DataProtectionDiagnosticContext): Promise<StaffDataProtectionRequest> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('staff.decision', 'POST', `/api${adminBase}/:id/decision`, { ...context, action: body.action, expectedVersion: body.expectedVersion, stepUpState: 'completed' }, Boolean(challengeId)), () => api.post<{ request: StaffDataProtectionRequest }>(`${adminBase}/${encodeURIComponent(id)}/decision`, body, { headers: { 'X-Step-Up-Challenge': challengeId } }));
    const { data } = response;
    return data.request;
  },

  async adminReconcileNotice(id: string, body: DataProtectionNoticeDecision, challengeId: string, context?: DataProtectionDiagnosticContext): Promise<NonNullable<DataProtectionExecution['completionNotice']>> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('staff.notice_reconcile', 'POST', `/api${adminBase}/:id/notice/reconcile`, { ...context, action: body.decision, expectedVersion: body.expectedVersion, stepUpState: 'completed' }, Boolean(challengeId)), () => api.post<{ notice: NonNullable<DataProtectionExecution['completionNotice']> }>(`${adminBase}/${encodeURIComponent(id)}/notice/reconcile`, body, { headers: { 'X-Step-Up-Challenge': challengeId } }));
    return response.data.notice;
  },

  async downloadExport(id: string, context?: DataProtectionDiagnosticContext): Promise<Blob> {
    const response = await runDataProtectionRequest(createDataProtectionDiagnostic('applicant.export_download', 'GET', `/api${base}/:id/export/download`, context), () => api.get<Blob>(`${base}/${encodeURIComponent(id)}/export/download`, {
      responseType: 'blob',
    }));
    const { data } = response;
    return data;
  },
};
