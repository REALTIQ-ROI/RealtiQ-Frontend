import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { adminPolicyService, type AdminPolicyRevision } from './adminPolicyService';

vi.mock('../lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

describe('adminPolicyService', () => {
  beforeEach(() => vi.clearAllMocks());
  it('reads the current identity and expiry-reminder policies through their mounted routes', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { policy: { key: 'company_verification', state: 'configured', revision: 2, value: { internationalIds: [] } } } } as never);
    vi.mocked(api.get).mockResolvedValueOnce({ data: { revisions: [], nextCursor: null } } as never);
    vi.mocked(api.get).mockResolvedValueOnce({ data: { policy: { key: 'verification_expiry_reminders', state: 'unconfigured', revision: 0, value: null } } } as never);
    vi.mocked(api.get).mockResolvedValueOnce({ data: { revisions: [], nextCursor: null } } as never);
    await expect(adminPolicyService.getPolicy('company_verification')).resolves.toMatchObject({ policy: { state: 'configured', revision: 2, value: { internationalIds: [] } } });
    await adminPolicyService.getHistory('company_verification');
    await expect(adminPolicyService.getPolicy('verification_expiry_reminders')).resolves.toMatchObject({ policy: { state: 'unconfigured', revision: 0, value: null } });
    await adminPolicyService.getHistory('verification_expiry_reminders');
    expect(api.get).toHaveBeenNthCalledWith(1, '/admin/policies/company_verification', { timeout: 30_000 });
    expect(api.get).toHaveBeenNthCalledWith(2, '/admin/policies/company_verification/history', { params: { limit: 25 } });
    expect(api.get).toHaveBeenNthCalledWith(3, '/admin/policies/verification_expiry_reminders', { timeout: 30_000 });
    expect(api.get).toHaveBeenNthCalledWith(4, '/admin/policies/verification_expiry_reminders/history', { params: { limit: 25 } });
  });

  it('reads only the supported policy keys and preserves the history cursor', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { policy: { key: 'identity_email', state: 'unconfigured', revision: 0, value: null } } } as never);
    vi.mocked(api.get).mockResolvedValueOnce({ data: { revisions: [], nextCursor: 'opaque-cursor' } } as never);
    vi.mocked(api.get).mockResolvedValueOnce({ data: { policy: { key: 'retention', state: 'configured', revision: 2, value: { periods: [30, null, 90] } } } } as never);
    await expect(adminPolicyService.getPolicy('identity_email')).resolves.toMatchObject({ policy: { key: 'identity_email', state: 'unconfigured', revision: 0, value: null } });
    await expect(adminPolicyService.getHistory('identity_email', { limit: 25, before: 'prior-cursor' })).resolves.toEqual({ revisions: [], nextCursor: 'opaque-cursor' });
    await expect(adminPolicyService.getPolicy('retention')).resolves.toMatchObject({ policy: { key: 'retention', value: { periods: [30, null, 90] } } });
    expect(api.get).toHaveBeenNthCalledWith(1, '/admin/policies/identity_email', { timeout: 30_000 });
    expect(api.get).toHaveBeenNthCalledWith(2, '/admin/policies/identity_email/history', { params: { limit: 25, before: 'prior-cursor' } });
    expect(api.get).toHaveBeenNthCalledWith(3, '/admin/policies/retention', { timeout: 30_000 });
  });

  it('prepares the exact supplied policy body with a bound challenge header', async () => {
    const input = {
      value: { verificationTtlSeconds: 7200, resetTtlSeconds: 1800, cooldownSeconds: 300, deliveryAttempts: 2, retrySeconds: [60, 300] },
      reason: 'Policy owner approval REF-17', expectedRevision: 4,
    };
    const revision = { id: 'revision-1', key: 'identity_email', state: 'pending' } as AdminPolicyRevision;
    vi.mocked(api.post).mockResolvedValueOnce({ data: { revision } } as never);
    await expect(adminPolicyService.prepareRevision('identity_email', input, 'challenge-1')).resolves.toBe(revision);
    expect(api.post).toHaveBeenCalledWith('/admin/policies/identity_email/revisions', input, { headers: { 'X-Step-Up-Challenge': 'challenge-1' } });
  });

  it('posts expiry-reminder revisions using the exact value, reason, revision, and step-up header', async () => {
    const input = { expectedRevision: 0, reason: 'Set evidence-expiry reminder lead time', value: { reminderDays: 30 } };
    const revision: AdminPolicyRevision = { id: 'expiry-reminder-revision', key: 'verification_expiry_reminders', basedOnRevision: 0, value: input.value, reason: input.reason, state: 'approved', preparedBy: 'staff-account', preparedProfile: 'staff-profile', createdAt: '2026-11-01T12:00:00.000Z' };
    vi.mocked(api.post).mockResolvedValueOnce({ data: { revision } } as never);
    await expect(adminPolicyService.prepareRevision('verification_expiry_reminders', input, 'expiry-challenge')).resolves.toBe(revision);
    expect(api.post).toHaveBeenCalledWith('/admin/policies/verification_expiry_reminders/revisions', input, { headers: { 'X-Step-Up-Challenge': 'expiry-challenge' } });
  });

  it('submits approval and rejection without a request body and binds each challenge', async () => {
    const revision = { id: 'revision/1', key: 'notification_delivery', state: 'approved' } as AdminPolicyRevision;
    vi.mocked(api.post).mockResolvedValue({ data: { revision } } as never);
    await adminPolicyService.decideRevision('notification_delivery', 'revision/1', 'approved', 'approve-challenge');
    await adminPolicyService.decideRevision('notification_delivery', 'revision/1', 'rejected', 'reject-challenge');
    expect(api.post).toHaveBeenNthCalledWith(1, '/admin/policies/notification_delivery/revisions/revision%2F1/approved', {}, { headers: { 'X-Step-Up-Challenge': 'approve-challenge' } });
    expect(api.post).toHaveBeenNthCalledWith(2, '/admin/policies/notification_delivery/revisions/revision%2F1/rejected', {}, { headers: { 'X-Step-Up-Challenge': 'reject-challenge' } });
  });

  it('requires a nonempty challenge for protected policy mutations', async () => {
    await expect(adminPolicyService.decideRevision('identity_email', 'revision-1', 'approved', ' ')).rejects.toThrow(/step-up challenge is required/);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('logs policy read and update diagnostics without policy or profile data values', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    localStorage.setItem('token', 'private-session-token');
    localStorage.setItem('activeProfileId', 'different-staff-profile');
    const context = { selectedProfileId: 'private-staff-profile' };
    vi.mocked(api.get).mockResolvedValueOnce({ data: { policy: { key: 'data_protection_review', state: 'unconfigured', revision: 0, value: null } } } as never);
    await adminPolicyService.getPolicy('data_protection_review', context);
    const readEvent = info.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(readEvent).toMatchObject({
      event: 'data_protection_api_success',
      operation: 'policy.read',
      route: '/api/admin/policies/data_protection_review',
      policyKey: 'data_protection_review',
      profileHeaderPresent: true,
      selectedProfileMatchesSession: false,
    });
    expect(JSON.stringify(readEvent)).not.toContain('private-staff-profile');

    const input = { value: { reviewDeadlineMinutes: 120 }, reason: 'Approved schedule', expectedRevision: 0 };
    vi.mocked(api.post).mockResolvedValueOnce({ data: { revision: { id: 'private-revision', key: 'data_protection_review', state: 'approved', basedOnRevision: 0 } } } as never);
    await adminPolicyService.prepareRevision('data_protection_review', input, 'private-step-up-challenge', context);
    const updateEvent = info.mock.calls[1]?.[0] as Record<string, unknown>;
    expect(updateEvent).toMatchObject({
      event: 'data_protection_api_success',
      operation: 'policy.update',
      route: '/api/admin/policies/data_protection_review/revisions',
      policyKey: 'data_protection_review',
      expectedRevision: 0,
      stepUpHeaderPresent: true,
      state: 'approved',
    });
    const serialized = JSON.stringify(updateEvent);
    expect(serialized).not.toContain('private-staff-profile');
    expect(serialized).not.toContain('private-step-up-challenge');
    expect(serialized).not.toContain('Approved schedule');
    info.mockRestore();
  });
});
