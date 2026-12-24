import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { toast } from 'sonner';
import { featuredPropertyAction, handleFeaturedChangeFailure } from './featuredProperty';

vi.mock('../lib/axios', () => ({ default: { patch: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

describe('featured property requests', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([false, true])('binds the Mongo ID and explicit boolean when featured is %s', async (featured) => {
    const property = { _id: '66c0f5f4c1a1e8a0d1a1a111', publicReference: 'RTQ-PROP-00000001', title: 'House', featured };
    const updated = { _id: property._id, featured: !featured };
    vi.mocked(api.patch).mockResolvedValue({ data: { property: updated } } as never);
    const action = featuredPropertyAction(property);
    expect(action.method).toBe('PATCH');
    expect(action.path).toBe(`/api/properties/${property._id}/featured`);
    expect(action.body).toEqual({ featured: !featured });
    await expect(action.execute('challenge-1', action.body)).resolves.toEqual(updated);
    expect(api.patch).toHaveBeenCalledWith(`/properties/${property._id}/featured`, { featured: !featured }, {
      headers: { 'X-Step-Up-Challenge': 'challenge-1' },
    });
  });

  it('refreshes the record after an invalid ID without retrying the protected request', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const cancel = vi.fn();
    const reset = vi.fn();
    await handleFeaturedChangeFailure({ code: 'INPUT_LISTING_ID_INVALID' }, refresh, cancel, reset);
    expect(refresh).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledOnce();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('keeps the challenge available for an incorrect authenticator code', async () => {
    const refresh = vi.fn();
    const cancel = vi.fn();
    const reset = vi.fn();
    await handleFeaturedChangeFailure({ code: 'AUTH_FACTOR_CODE_INVALID' }, refresh, cancel, reset);
    expect(cancel).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('rejects non-boolean values before sending a PATCH', async () => {
    const { propertyService } = await import('../services/propertyService');
    await expect(propertyService.toggleFeatured('id', 'true' as never, 'challenge')).rejects.toThrow();
    expect(api.patch).not.toHaveBeenCalled();
  });
});
