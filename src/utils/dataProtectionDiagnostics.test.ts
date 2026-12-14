import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../lib/axios';
import { createDataProtectionDiagnostic, runDataProtectionRequest } from './dataProtectionDiagnostics';

describe('data protection request diagnostics', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('token', 'private-session-token');
    localStorage.setItem('activeProfileId', 'private-profile-id');
  });

  afterEach(() => vi.restoreAllMocks());

  it('logs the safe server code, request ID and authorization booleans for a failed decision', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = new ApiRequestError('Private server message', {
      status: 403,
      code: 'AUTH_STEP_UP_REQUIRED',
      requestId: 'server-request-123',
    });
    const diagnostic = createDataProtectionDiagnostic('staff.decision', 'POST', '/api/admin/data-protection-requests/:id/decision', {
      selectedProfileId: 'private-profile-id',
      action: 'retry',
      expectedVersion: 4,
      staff: {
        isAdmin: true,
        hasComplianceDataProtection: true,
        isInternalAudit: false,
        readOnly: false,
        isExecutive: false,
        reviewerAssignmentMatchesActor: true,
      },
      stepUpState: 'expired',
    }, true);

    await expect(runDataProtectionRequest(diagnostic, () => Promise.reject(error))).rejects.toBe(error);

    const event = warn.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(event).toMatchObject({
      event: 'data_protection_api_failure',
      operation: 'staff.decision',
      method: 'POST',
      route: '/api/admin/data-protection-requests/:id/decision',
      status: 403,
      code: 'AUTH_STEP_UP_REQUIRED',
      serverRequestId: 'server-request-123',
      serverResponse: { status: 403, code: 'AUTH_STEP_UP_REQUIRED', requestId: 'server-request-123' },
      action: 'retry',
      expectedVersion: 4,
      profileHeaderPresent: true,
      selectedProfileMatchesSession: true,
      stepUpHeaderPresent: true,
      stepUpState: 'expired',
      hasComplianceDataProtection: true,
      isInternalAudit: false,
      readOnly: false,
      reviewerAssignmentMatchesActor: true,
    });
    const serialized = JSON.stringify(event);
    for (const secret of ['private-session-token', 'private-profile-id', 'Private server message', 'challenge-secret']) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('keeps distinct server authorization codes distinguishable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const codes = ['AUTH_STEP_UP_REQUIRED', 'PERMISSION_CASE_REVIEWER_REQUIRED', 'PERMISSION_SEPARATION_OF_DUTIES'];

    for (const code of codes) {
      const error = new ApiRequestError('Not logged', { status: 403, code });
      await expect(runDataProtectionRequest(
        createDataProtectionDiagnostic('staff.decision', 'POST', '/api/admin/data-protection-requests/:id/decision'),
        () => Promise.reject(error),
      )).rejects.toBe(error);
    }

    expect(warn.mock.calls.map(([event]) => (event as Record<string, unknown>).code)).toEqual(codes);
  });

  it('logs only normalized route and safe state/version metadata on success', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const response = {
      status: 200,
      headers: { 'x-request-id': 'server-request-456' },
      data: {
        requestId: 'private-request-id',
        state: 'processing',
        version: 4,
        resultCodes: ['EXPORT_READY'],
        job: { state: 'failed', attempts: 2, resultCodes: ['EXPORT_FAILED'], lastErrorCode: 'FEATURE_PRIVATE_ENVELOPE_UNAVAILABLE' },
        export: { state: 'failed', errorCode: 'FEATURE_EXPORT_STORAGE_UNCONFIGURED', id: 'private-export-id' },
        profileId: 'private-profile-id',
        correctionReview: { fields: [{ proposedValue: 'private correction value' }] },
      },
    };

    await expect(runDataProtectionRequest(
      createDataProtectionDiagnostic('staff.execution', 'GET', '/api/admin/data-protection-requests/:id/execution'),
      async () => response,
    )).resolves.toBe(response);

    const event = info.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(event).toMatchObject({
      event: 'data_protection_api_success',
      operation: 'staff.execution',
      route: '/api/admin/data-protection-requests/:id/execution',
      status: 200,
      serverRequestId: 'server-request-456',
      state: 'processing',
      version: 4,
      resultCodes: ['EXPORT_READY'],
      jobState: 'failed',
      jobAttempts: 2,
      jobLastErrorCode: 'FEATURE_PRIVATE_ENVELOPE_UNAVAILABLE',
      exportState: 'failed',
      exportErrorCode: 'FEATURE_EXPORT_STORAGE_UNCONFIGURED',
    });
    const serialized = JSON.stringify(event);
    for (const secret of ['private-request-id', 'private-profile-id', 'private-export-id', 'private correction value']) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('does not change request success or failure when console logging throws', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => { throw new Error('console unavailable'); });
    vi.spyOn(console, 'warn').mockImplementation(() => { throw new Error('console unavailable'); });
    const response = { status: 200, data: { request: { state: 'completed', version: 2 } } };
    await expect(runDataProtectionRequest(
      createDataProtectionDiagnostic('staff.execution', 'GET', '/api/admin/data-protection-requests/:id/execution'),
      async () => response,
    )).resolves.toBe(response);

    const error = new ApiRequestError('Safe message', { status: 409, code: 'CONFLICT_DATA_PROTECTION_VERSION' });
    await expect(runDataProtectionRequest(
      createDataProtectionDiagnostic('staff.decision', 'POST', '/api/admin/data-protection-requests/:id/decision'),
      () => Promise.reject(error),
    )).rejects.toBe(error);
  });
});
