import api from '../lib/axios';
import type { IdentityCheck, IdentityCheckKind } from './identityCheckService';

export interface StaffIdentityCheck extends IdentityCheck { profileId: string }
export interface IdentityCheckReveal { check: StaffIdentityCheck; details: { number: string; submitted: { name: string; dateOfBirth: string | null; mobileNo: string }; providerDetails: Record<string, unknown> } }
export interface KycReadiness { mode: 'sandbox' | 'live'; state: 'sandbox_simulation' | 'live_configured' | 'provider_auth_unavailable' | 'provider_temporarily_unavailable'; lastLiveVerifiedAt: string | null }

export const adminIdentityCheckService = {
  async readiness(): Promise<KycReadiness> {
    const { data } = await api.get<KycReadiness>('/admin/kyc-readiness', { headers: { 'Cache-Control': 'no-store' } });
    return data;
  },
  async unresolved(before?: string): Promise<{ checks: StaffIdentityCheck[]; nextCursor: string | null }> {
    const { data } = await api.get<{ checks: StaffIdentityCheck[]; nextCursor: string | null }>('/admin/identity-checks/unresolved', { params: { limit: 50, ...(before ? { before } : {}) }, headers: { 'Cache-Control': 'no-store' } });
    return data;
  },
  async closeUnknown(id: string, body: { reason: string }, challengeId: string): Promise<StaffIdentityCheck> {
    const { data } = await api.post<{ check: StaffIdentityCheck }>(`/admin/identity-checks/${encodeURIComponent(id)}/close-unknown`, body, { headers: { 'X-Step-Up-Challenge': challengeId } });
    return data.check;
  },
  async lookup(body: { kind: IdentityCheckKind; number: string }, challengeId: string): Promise<StaffIdentityCheck[]> {
    const { data } = await api.post<{ checks: StaffIdentityCheck[] }>('/admin/identity-checks/lookup', body, { headers: { 'X-Step-Up-Challenge': challengeId } });
    return data.checks;
  },
  async reveal(id: string, body: { reason: string }, challengeId: string): Promise<IdentityCheckReveal> {
    const { data } = await api.post<IdentityCheckReveal>(`/admin/identity-checks/${encodeURIComponent(id)}/reveal`, body, { headers: { 'X-Step-Up-Challenge': challengeId } });
    return data;
  },
};
