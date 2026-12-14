import { describe, expect, it } from 'vitest';
import { applicantCanDownload, applicantCanWithdraw, privacySetupBlocked, staffPrivacyActions } from './dataProtectionActions';
import type { DataProtectionExecution, StaffDataProtectionRequest } from '../services/dataProtectionService';

const request = (state: string, assigned = true): StaffDataProtectionRequest => ({
  id: 'request', profileId: 'profile', requestType: 'access', state, version: 4,
  submittedAt: '', reviewedAt: null, completedAt: null, resultCodes: [],
  assignment: assigned ? { reviewerIdentityId: 'reviewer', reviewerProfileId: 'staff' } : null,
});
const execution = (jobState: string | null): DataProtectionExecution => ({
  requestId: 'request', state: jobState ?? 'under_review', version: 4, completedAt: null, resultCodes: [],
  job: jobState ? { state: jobState, attempts: 1, dueAt: null, progress: { discovered: 0, completed: 0, preserved: 0, blocked: 0, processing: 0 }, resultCodes: [], lastErrorCode: null, completedAt: null } : null,
  export: null, deletion: null,
});

describe('privacy review action eligibility', () => {
  it.each(['submitted', 'under_review', 'waiting_for_policy', 'failed', 'partially_blocked'])('lets applicants request withdrawal in %s', (state) => {
    expect(applicantCanWithdraw(state)).toBe(true);
  });
  it.each(['queued', 'processing', 'completed', 'rejected', 'withdrawn'])('hides withdrawal in %s', (state) => {
    expect(applicantCanWithdraw(state)).toBe(false);
  });
  it('shows an access download only for a ready export', () => {
    const result = execution(null);
    expect(applicantCanDownload('access', result)).toBe(false);
    result.export = { id: 'private-export', state: 'ready' };
    expect(applicantCanDownload('access', result)).toBe(true);
    expect(applicantCanDownload('deletion', result)).toBe(false);
    result.export.state = 'expired';
    expect(applicantCanDownload('access', result)).toBe(false);
  });
  it.each(['failed', 'partially_blocked', 'waiting_for_policy'])('requires a new claim for %s despite an old assignment', (state) => {
    expect(staffPrivacyActions(request(state), execution(state), true, true)).toEqual(['claim']);
  });
  it('offers retry only after a claim returned under_review and a waiting or failed job exists', () => {
    expect(staffPrivacyActions(request('under_review'), execution('failed'), true, true)).toContain('retry');
    expect(staffPrivacyActions(request('under_review'), execution(null), true, true)).toContain('approve');
    expect(staffPrivacyActions(request('under_review'), execution('failed'), false, true)).toEqual([]);
  });
  it.each(['queued', 'processing', 'completed', 'rejected', 'withdrawn'])('offers no decision in %s', (state) => {
    expect(staffPrivacyActions(request(state), execution(state), true, true)).toEqual([]);
  });
  it('holds repeated retries when the returned job reports missing setup', () => {
    const failed = execution('failed');
    failed.job!.lastErrorCode = 'FEATURE_PRIVATE_ENVELOPE_UNAVAILABLE';
    expect(privacySetupBlocked(failed)).toBe(true);
  });
});
