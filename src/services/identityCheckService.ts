import api from '../lib/axios';

export type IdentityCheckKind = 'bvn' | 'nin';
export interface IdentityCheck {
  id: string;
  kind: IdentityCheckKind;
  state: 'processing' | 'verified' | 'rejected' | 'review_required' | 'failed' | 'outcome_unknown';
  simulated: boolean;
  reasonCode: string | null;
  submittedAt: string;
  completedAt: string | null;
  documentRequired: boolean;
  canRetry: boolean;
}
export interface IdentityCheckSubmission {
  kind: IdentityCheckKind;
  number: string;
  dateOfBirth?: string;
  operationKey: string;
  consent: true;
}

const base = '/profiles/current/identity-checks';
export const identityCheckService = {
  async list(): Promise<IdentityCheck[]> {
    const { data } = await api.get<{ checks: IdentityCheck[] }>(base, { headers: { 'Cache-Control': 'no-store' } });
    return data.checks;
  },
  async submit(body: IdentityCheckSubmission, challengeId: string): Promise<IdentityCheck> {
    const { data } = await api.post<{ check: IdentityCheck }>(base, body, { headers: { 'X-Step-Up-Challenge': challengeId } });
    return data.check;
  },
};
