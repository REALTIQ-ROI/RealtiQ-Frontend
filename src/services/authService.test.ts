import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { authService } from './authService';

vi.mock('../lib/axios', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

describe('authService account security endpoints', () => {
  beforeEach(() => vi.clearAllMocks());

  it('starts one chosen phone channel with its idempotency key and account scope', async () => {
    const status = { id: 'challenge-1', state: 'queued', channel: 'whatsapp', expiresAt: '2026-12-10T12:05:00.000Z' };
    vi.mocked(api.post).mockResolvedValueOnce({ data: status } as never);
    await expect(authService.startPhoneVerification('operation-123', 'whatsapp')).resolves.toEqual(status);
    expect(api.post).toHaveBeenCalledWith('/auth/phone-verification', { channel: 'whatsapp' }, { skipProfile: true, headers: { 'Idempotency-Key': 'operation-123' } });
  });

  it('uses account-scoped consent and switches the existing challenge to SMS', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { enabled: false, updatedAt: null } } as never);
    vi.mocked(api.patch).mockResolvedValueOnce({ data: { enabled: true, updatedAt: 'now' } } as never);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { id: 'challenge-1', channel: 'sms' } } as never);
    await expect(authService.getWhatsAppConsent()).resolves.toMatchObject({ enabled: false });
    await expect(authService.setWhatsAppConsent(true)).resolves.toMatchObject({ enabled: true });
    await authService.smsPhoneFallback('challenge/1');
    expect(api.get).toHaveBeenCalledWith('/auth/whatsapp-consent', { skipProfile: true, headers: { 'Cache-Control': 'no-store' } });
    expect(api.patch).toHaveBeenCalledWith('/auth/whatsapp-consent', { enabled: true }, { skipProfile: true });
    expect(api.post).toHaveBeenCalledWith('/auth/phone-verification/challenge%2F1/sms-fallback', {}, { skipProfile: true });
  });

  it('uses only the documented phone code body and supports status refresh and cancellation', async () => {
    const status = { id: 'challenge/1', state: 'pending', expiresAt: '2026-10-25T12:05:00.000Z' };
    vi.mocked(api.get).mockResolvedValueOnce({ data: status } as never);
    vi.mocked(api.post).mockResolvedValueOnce({ data: status } as never);
    vi.mocked(api.delete).mockResolvedValueOnce({ data: status } as never);
    await authService.phoneVerification('challenge/1');
    await authService.verifyPhone('challenge/1', '123456');
    await authService.cancelPhoneVerification('challenge/1');
    expect(api.get).toHaveBeenCalledWith('/auth/phone-verification/challenge%2F1', { skipProfile: true, headers: { 'Cache-Control': 'no-store' } });
    expect(api.post).toHaveBeenCalledWith('/auth/phone-verification/challenge%2F1/verify', { code: '123456' }, { skipProfile: true });
    expect(api.delete).toHaveBeenCalledWith('/auth/phone-verification/challenge%2F1', { skipProfile: true });
  });

  it('submits the documented login challenge and code without logging or changing them', async () => {
    const response = { user: { _id: 'user-1' }, token: 'access-token' };
    vi.mocked(api.post).mockResolvedValueOnce({ data: response, status: 200 } as never);
    await expect(authService.completeLoginSecondFactor('challenge-1', '123456')).resolves.toEqual(response);
    expect(api.post).toHaveBeenCalledWith('/auth/login/second-factor', { challengeId: 'challenge-1', code: '123456' });
  });

  it('parses the documented 202 login challenge without treating it as an authenticated session', async () => {
    const challenge = {
      code: 'AUTH_SECOND_FACTOR_REQUIRED',
      challengeId: '66f100000000000000000001',
      expiresAt: '2026-10-27T12:05:00.000Z',
      method: 'totp',
    };
    vi.mocked(api.post).mockResolvedValueOnce({ data: challenge, status: 202 } as never);
    await expect(authService.login({ email: 'buyer@example.test', password: 'ExamplePass123!' })).resolves.toEqual(challenge);
    expect(api.post).toHaveBeenCalledWith('/auth/login', { email: 'buyer@example.test', password: 'ExamplePass123!' });
  });

  it('parses the normal 200 login response and rejects malformed challenge responses', async () => {
    const response = { user: { _id: 'user-1', role: 'buyer' }, token: 'Bearer jwt' };
    vi.mocked(api.post).mockResolvedValueOnce({ data: response, status: 200 } as never);
    await expect(authService.login({ email: 'buyer@example.test', password: 'ExamplePass123!' })).resolves.toEqual(response);
    vi.mocked(api.post).mockResolvedValueOnce({
      data: { code: 'AUTH_SECOND_FACTOR_REQUIRED', challengeId: 'challenge-1', method: 'totp' },
      status: 202,
    } as never);
    await expect(authService.login({ email: 'buyer@example.test', password: 'ExamplePass123!' })).rejects.toThrow('challenge response was incomplete');
  });

  it('registers an owner with the canonical role and consumes owner verification fields', async () => {
    const body = { name: 'Ada Example', email: 'ada@example.test', password: 'ExamplePass123!', role: 'owner' as const };
    const response = {
      message: 'Registration successful.',
      user: { _id: 'owner-1', id: 'owner-1', name: 'Ada Example', email: 'ada@example.test', role: 'owner', ownerVerified: false },
    };
    vi.mocked(api.post).mockResolvedValueOnce({ data: response, status: 201 } as never);

    await expect(authService.register(body)).resolves.toEqual(response);
    expect(api.post).toHaveBeenCalledWith('/auth/register', body);
  });

  it('requires the server-issued staff access projection on a successful admin login without contact-verification gating', async () => {
    const access = {
      accountId: 'admin-1', role: 'admin', profileId: 'staff-profile', staffDepartments: [],
      departmentAssignments: [], effectiveDepartments: [], capabilities: [], accessMode: 'unassigned',
      isExecutive: false, isInternalAudit: false, readOnly: false, canManageStaff: false, assignableDepartments: [],
    };
    vi.mocked(api.post).mockResolvedValueOnce({ data: {
      user: { _id: 'admin-1', role: 'admin', emailVerified: false, phoneVerified: false }, token: 'admin-token', adminAccess: access,
    }, status: 200 } as never);
    await expect(authService.login({ email: 'admin@example.test', password: 'password', role: 'admin' })).resolves.toMatchObject({ adminAccess: access });
  });

  it('sends only the documented email and password fields to the login endpoint', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      data: { user: { _id: 'user-1', role: 'buyer' }, token: 'Bearer jwt' },
      status: 200,
    } as never);
    await authService.login({ email: 'buyer@example.test', password: 'ExamplePass123!', role: 'buyer' });
    expect(api.post).toHaveBeenCalledWith('/auth/login', {
      email: 'buyer@example.test',
      password: 'ExamplePass123!',
    });
  });

  it('requests verification resend with only the email through the unauthenticated client mode', async () => {
    const response = {
      code: 'AUTH_EMAIL_REQUEST_ACCEPTED',
      message: 'If the account is eligible, instructions will be sent. Check your inbox or request another link later.',
    };
    vi.mocked(api.post).mockResolvedValueOnce({ data: response, status: 202 } as never);

    await expect(authService.resendVerificationEmail('person@example.com')).resolves.toEqual(response);
    expect(api.post).toHaveBeenCalledWith('/auth/resend-verification', { email: 'person@example.com' }, { skipAuth: true });
  });

  it('requires a 200 authenticated response after second-factor verification', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { status: 'pending' }, status: 202 } as never);
    await expect(authService.completeLoginSecondFactor('challenge-1', '123456')).rejects.toThrow('unsupported status');
  });

  it('completes an invited staff password change without bearer or selected-profile context', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { passwordUpdated: true, loginRequired: true }, status: 200 } as never);
    const body = { email: 'ada@example.test', temporaryPassword: '483920175', newPassword: 'SecureAdminPass9' };
    await expect(authService.completeStaffInvitation(body)).resolves.toEqual({ passwordUpdated: true, loginRequired: true });
    expect(api.post).toHaveBeenCalledWith('/auth/staff-invitations/complete', body, { skipAuth: true });
  });

  it('returns the documented safe phone verification history rows', async () => {
    const response = { events: [{ id: 'event-1', challengeId: 'challenge-1', action: 'sent', attempt: 1, at: '2026-10-25T12:00:00.000Z' }], nextCursor: null };
    vi.mocked(api.get).mockResolvedValueOnce({ data: response } as never);
    await expect(authService.phoneVerificationHistory(25)).resolves.toEqual(response);
    expect(api.get).toHaveBeenCalledWith('/auth/phone-verification/history', { skipProfile: true, headers: { 'Cache-Control': 'no-store' }, params: { limit: 25 } });
  });

  it('revokes other sessions through the mounted session endpoint', async () => {
    vi.mocked(api.delete).mockResolvedValueOnce({ data: { message: 'Sessions revoked' } } as never);
    await authService.revokeOtherSessions();
    expect(api.delete).toHaveBeenCalledWith('/auth/sessions/others');
  });

  it('lists the documented active session projection and revokes one encoded session id', async () => {
    const response = { sessions: [{ id: 'session/1', createdAt: '2026-10-01T00:00:00.000Z', expiresAt: '2026-11-01T00:00:00.000Z', current: false }] };
    vi.mocked(api.get).mockResolvedValueOnce({ data: response } as never);
    vi.mocked(api.delete).mockResolvedValueOnce({ data: { revoked: 1 } } as never);

    await expect(authService.sessions()).resolves.toEqual(response);
    await expect(authService.revokeSession('session/1')).resolves.toEqual({ revoked: 1 });
    expect(api.get).toHaveBeenCalledWith('/auth/sessions');
    expect(api.delete).toHaveBeenLastCalledWith('/auth/sessions/session%2F1');
  });
});
