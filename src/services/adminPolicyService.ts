import api from '../lib/axios';
import { adminPolicyKeys, type AdminPolicyKey } from './adminPolicyRegistry';
import { createDataProtectionDiagnostic, runDataProtectionRequest, type DataProtectionDiagnosticContext } from '../utils/dataProtectionDiagnostics';

// Policy cards are loaded independently. Bound stalled reads so a single
// unresponsive policy route cannot leave its card spinning indefinitely.
const POLICY_READ_TIMEOUT_MS = 30_000;

export { adminPolicyKeys };
export type { AdminPolicyKey };

export interface IdentityEmailPolicyValue {
  verificationTtlSeconds: number;
  resetTtlSeconds: number;
  cooldownSeconds: number;
  deliveryAttempts: number;
  retrySeconds: number[];
}

export interface NotificationDeliveryPolicyValue {
  email: boolean;
  sms: boolean;
  whatsapp: boolean;
  push: boolean;
  maxAttempts: number;
  retrySeconds: number[];
}

export type AdminPolicyJsonValue =
  | null
  | boolean
  | number
  | string
  | AdminPolicyJsonValue[]
  | { [key: string]: AdminPolicyJsonValue }
  | IdentityEmailPolicyValue
  | NotificationDeliveryPolicyValue;

export type AdminPolicyValue = AdminPolicyJsonValue;

export interface EffectiveRetentionPeriod {
  key: string;
  environmentVariable: string;
  unit: 'days';
  value: number;
  source: 'database' | 'environment';
  environmentDefault: number;
}

export interface AdminPolicySnapshot {
  key: AdminPolicyKey;
  state: string;
  revision: number;
  value: AdminPolicyValue | null;
  approvedAt?: string | null;
  effectiveRetentionPeriods?: EffectiveRetentionPeriod[];
}

export interface AdminPolicyRevision {
  id: string;
  key: AdminPolicyKey;
  basedOnRevision: number;
  value: AdminPolicyValue;
  reason: string;
  state: string;
  preparedBy?: string | null;
  preparedProfile?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  rejectedAt?: string | null;
  createdAt?: string | null;
}

export interface PrepareAdminPolicyRevisionInput {
  value: AdminPolicyValue;
  reason: string;
  expectedRevision: number;
}

export const adminPolicyService = {
  async getPolicy(key: AdminPolicyKey, context?: DataProtectionDiagnosticContext): Promise<{ policy: AdminPolicySnapshot }> {
    const response = key === 'data_protection_review'
      ? await runDataProtectionRequest(createDataProtectionDiagnostic('policy.read', 'GET', '/api/admin/policies/data_protection_review', { ...context, policyKey: key }), () => api.get<{ policy: AdminPolicySnapshot }>(`/admin/policies/${key}`, { timeout: POLICY_READ_TIMEOUT_MS }))
      : await api.get<{ policy: AdminPolicySnapshot }>(`/admin/policies/${key}`, { timeout: POLICY_READ_TIMEOUT_MS });
    const { data } = response;
    return data;
  },

  async getHistory(
    key: AdminPolicyKey,
    options: { limit?: number; before?: string } = {},
    context?: DataProtectionDiagnosticContext,
  ): Promise<{ revisions: AdminPolicyRevision[]; nextCursor: string | null }> {
    const limit = options.limit ?? 25;
    const request = () => api.get<{ revisions: AdminPolicyRevision[]; nextCursor: string | null }>(`/admin/policies/${key}/history`, {
      params: { limit, ...(options.before ? { before: options.before } : {}) },
    });
    const response = key === 'data_protection_review'
      ? await runDataProtectionRequest(createDataProtectionDiagnostic('policy.history', 'GET', '/api/admin/policies/data_protection_review/history', { ...context, policyKey: key, limit, cursorPresent: Boolean(options.before) }), request)
      : await request();
    const { data } = response;
    return data;
  },

  async prepareRevision(
    key: AdminPolicyKey,
    input: PrepareAdminPolicyRevisionInput,
    challengeId: string,
    context?: DataProtectionDiagnosticContext,
  ): Promise<AdminPolicyRevision> {
    if (!challengeId.trim()) throw new Error('A step-up challenge is required to prepare a policy revision.');
    const path = `/admin/policies/${key}/revisions`;
    const request = () => api.post<{ revision: AdminPolicyRevision }>(path, input, { headers: { 'X-Step-Up-Challenge': challengeId } });
    const response = key === 'data_protection_review'
      ? await runDataProtectionRequest(createDataProtectionDiagnostic('policy.update', 'POST', '/api/admin/policies/data_protection_review/revisions', { ...context, policyKey: key, expectedRevision: input.expectedRevision, stepUpState: 'completed' }, Boolean(challengeId)), request)
      : await request();
    const { data } = response;
    return data.revision;
  },

  async decideRevision(
    key: AdminPolicyKey,
    revisionId: string,
    decision: 'approved' | 'rejected',
    challengeId: string,
  ): Promise<AdminPolicyRevision> {
    if (!challengeId.trim()) throw new Error('A step-up challenge is required to decide a policy revision.');
    const { data } = await api.post<{ revision: AdminPolicyRevision }>(
      `/admin/policies/${key}/revisions/${encodeURIComponent(revisionId)}/${decision}`,
      {},
      { headers: { 'X-Step-Up-Challenge': challengeId } },
    );
    return data.revision;
  },

};
