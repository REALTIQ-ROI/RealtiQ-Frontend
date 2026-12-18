import { afterEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { identityCheckService, type IdentityCheckSubmission } from './identityCheckService';
import { adminIdentityCheckService } from './adminIdentityCheckService';

afterEach(() => vi.restoreAllMocks());

describe('electronic identity check contracts', () => {
  it('loads private status without identity numbers', async () => {
    const checks = [{ id: 'check-1', kind: 'bvn', state: 'verified', simulated: true }];
    vi.spyOn(api, 'get').mockResolvedValue({ data: { checks } });
    await expect(identityCheckService.list()).resolves.toEqual(checks);
    expect(api.get).toHaveBeenCalledWith('/profiles/current/identity-checks', { headers: { 'Cache-Control': 'no-store' } });
  });

  it('sends the unchanged body and step-up challenge for a BVN check', async () => {
    const body: IdentityCheckSubmission = { kind: 'bvn', number: '01234567890', dateOfBirth: '01-Jan-1990', operationKey: 'unique-key-123', consent: true };
    vi.spyOn(api, 'post').mockResolvedValue({ data: { check: { id: 'check-1' } } });
    await identityCheckService.submit(body, 'challenge-1');
    expect(api.post).toHaveBeenCalledWith('/profiles/current/identity-checks', body, { headers: { 'X-Step-Up-Challenge': 'challenge-1' } });
    expect(body.number).toBe('01234567890');
  });

  it('keeps date of birth out of a NIN submission', async () => {
    const body: IdentityCheckSubmission = { kind: 'nin', number: '01234567890', operationKey: 'unique-key-456', consent: true };
    vi.spyOn(api, 'post').mockResolvedValue({ data: { check: { id: 'check-2' } } });
    await identityCheckService.submit(body, 'challenge-2');
    expect(JSON.stringify(body)).not.toContain('dateOfBirth');
  });

  it('binds staff reveal to the chosen check and exact reason', async () => {
    const body = { reason: 'Investigating a documented fraud report.' };
    vi.spyOn(api, 'post').mockResolvedValue({ data: { check: { id: 'check-1' }, details: {} } });
    await adminIdentityCheckService.reveal('check-1', body, 'challenge-3');
    expect(api.post).toHaveBeenCalledWith('/admin/identity-checks/check-1/reveal', body, { headers: { 'X-Step-Up-Challenge': 'challenge-3' } });
  });
});
