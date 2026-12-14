import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { dataProtectionService } from './dataProtectionService';

vi.mock('../lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

describe('dataProtectionService', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('posts a field-scoped correction with the bound challenge', async () => {
    const request = { id: 'request-1', profileId: 'profile-1', requestType: 'correction', state: 'submitted', version: 0, submittedAt: '2026-10-26T09:00:00Z', reviewedAt: null, completedAt: null, resultCodes: [], scopes: ['account_identity'], correctionFields: ['account_phone'] };
    vi.mocked(api.post).mockResolvedValue({ data: { request } } as never);
    const payload = {
      requestType: 'correction' as const,
      scopes: ['account_identity' as const],
      correctionFields: ['account_phone' as const],
      corrections: { account_phone: '+2348012345678' },
      operationKey: 'privacy_correction_12345678',
      expectedProfileVersion: 4,
    };

    await expect(dataProtectionService.create(payload, 'challenge-1')).resolves.toEqual(request);
    expect(api.post).toHaveBeenCalledWith('/profiles/current/data-protection-requests', payload, { headers: { 'X-Step-Up-Challenge': 'challenge-1' } });
  });

  it('withdraws with the request version and a bound challenge', async () => {
    const request = { id: 'request-2', profileId: 'profile-1', requestType: 'access', state: 'withdrawn', version: 5, submittedAt: '2026-10-26T09:00:00Z', reviewedAt: null, completedAt: null, resultCodes: [] };
    vi.mocked(api.post).mockResolvedValue({ data: { request } } as never);

    await expect(dataProtectionService.withdraw('request/2', { expectedVersion: 4 }, 'challenge-2')).resolves.toEqual(request);
    expect(api.post).toHaveBeenCalledWith('/profiles/current/data-protection-requests/request%2F2/withdraw', { expectedVersion: 4 }, { headers: { 'X-Step-Up-Challenge': 'challenge-2' } });
  });

  it('loads the staff queue in server order with its deadline cursor', async () => {
    const page = { requests: [], nextCursor: null, nextQueueCursor: 'queue-cursor' };
    vi.mocked(api.get).mockResolvedValue({ data: page } as never);
    await expect(dataProtectionService.adminList({ state: 'submitted', cursor: 'previous-cursor' })).resolves.toEqual(page);
    expect(api.get).toHaveBeenCalledWith('/admin/data-protection-requests', { params: { limit: 25, state: 'submitted', cursor: 'previous-cursor' } });
  });

  it('binds a reviewer decision to its exact request body and selected request path', async () => {
    const request = { id: 'request/3', state: 'under_review', version: 2 };
    vi.mocked(api.post).mockResolvedValue({ data: { request } } as never);
    const body = { expectedVersion: 1, action: 'claim' as const };
    await expect(dataProtectionService.adminDecision('request/3', body, 'challenge-3')).resolves.toEqual(request);
    expect(api.post).toHaveBeenCalledWith('/admin/data-protection-requests/request%2F3/decision', body, { headers: { 'X-Step-Up-Challenge': 'challenge-3' } });
  });

  it('logs admin execution outcomes with the normalized route and omits the private request ID', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const execution = {
      requestId: 'private-request-id', state: 'processing', version: 3, completedAt: null,
      resultCodes: [], job: null, export: null, deletion: null,
    };
    vi.mocked(api.get).mockResolvedValue({ status: 200, headers: { 'x-request-id': 'server-correlation-id' }, data: execution } as never);

    await expect(dataProtectionService.adminExecution('private-request-id')).resolves.toEqual(execution);

    expect(api.get).toHaveBeenCalledWith('/admin/data-protection-requests/private-request-id/execution');
    const event = info.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(event).toMatchObject({
      event: 'data_protection_api_success',
      operation: 'staff.execution',
      route: '/api/admin/data-protection-requests/:id/execution',
      serverRequestId: 'server-correlation-id',
      state: 'processing',
      version: 3,
    });
    expect(JSON.stringify(event)).not.toContain('private-request-id');
    info.mockRestore();
  });

  it('reconciles a deletion notice with the exact versioned body and separate challenge', async () => {
    const body = { expectedVersion: 4, decision: 'not_accepted' as const, providerReference: 'provider:ref-1' };
    const notice = { state: 'pending', outcome: 'unknown', attempts: 1, lastErrorCode: null, acceptedAt: null };
    vi.mocked(api.post).mockResolvedValue({ data: { notice } } as never);
    await expect(dataProtectionService.adminReconcileNotice('request/1', body, 'fresh-challenge')).resolves.toEqual(notice);
    expect(api.post).toHaveBeenCalledWith('/admin/data-protection-requests/request%2F1/notice/reconcile', body, { headers: { 'X-Step-Up-Challenge': 'fresh-challenge' } });
  });

  it('loads applicant list, detail, history, progress and a private ready export through profile routes', async () => {
    const summary = { id: 'request-1', profileId: 'profile-1', requestType: 'access', state: 'completed', version: 2, submittedAt: '', reviewedAt: null, completedAt: null, resultCodes: [] };
    const page = { requests: [summary], nextCursor: 'next-page' };
    const history = { events: [{ id: 'event-1', action: 'completed', at: '2026-12-13T10:00:00Z' }], nextCursor: null };
    const execution = { requestId: 'request-1', state: 'completed', version: 2, completedAt: null, resultCodes: [], job: null, export: { id: 'export-1', state: 'ready' }, deletion: null };
    const blob = new Blob(['private bytes']);
    vi.mocked(api.get).mockResolvedValueOnce({ data: page } as never).mockResolvedValueOnce({ data: { request: summary } } as never).mockResolvedValueOnce({ data: history } as never).mockResolvedValueOnce({ data: execution } as never).mockResolvedValueOnce({ data: blob } as never);
    await expect(dataProtectionService.list()).resolves.toBe(page);
    await expect(dataProtectionService.detail('request-1')).resolves.toBe(summary);
    await expect(dataProtectionService.history('request-1')).resolves.toBe(history);
    await expect(dataProtectionService.execution('request-1')).resolves.toBe(execution);
    await expect(dataProtectionService.downloadExport('request-1')).resolves.toBe(blob);
    expect(api.get).toHaveBeenNthCalledWith(1, '/profiles/current/data-protection-requests', { params: { limit: 25 } });
    expect(api.get).toHaveBeenNthCalledWith(2, '/profiles/current/data-protection-requests/request-1');
    expect(api.get).toHaveBeenNthCalledWith(3, '/profiles/current/data-protection-requests/request-1/history', { params: { limit: 25 } });
    expect(api.get).toHaveBeenNthCalledWith(4, '/profiles/current/data-protection-requests/request-1/execution');
    expect(api.get).toHaveBeenNthCalledWith(5, '/profiles/current/data-protection-requests/request-1/export/download', { responseType: 'blob' });
  });
});
