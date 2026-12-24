import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { protectedMediaService } from './protectedMediaService';

vi.mock('../lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

describe('protectedMediaService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('loads server-selected access levels without caching', async () => {
    const response = { levels: [], freeModels: [], buyerPassDurationHours: null, grantDurationHours: null, prices: { paidItem: { state: 'unavailable' }, buyerPass: { state: 'unavailable' }, sellerSponsored: { state: 'unavailable' } }, readiness: { policy: { state: 'unconfigured' }, collection: { state: 'unavailable' }, privateStorage: { state: 'configured' }, privateEnvelope: { state: 'configured' }, videoRenderer: { state: 'not_required' }, purchases: { paidItem: { state: 'unavailable', usableToAttempt: false, reasonCodes: ['FEATURE_MEDIA_PRICE_UNCONFIGURED'] } } } };
    vi.mocked(api.get).mockResolvedValue({ data: response });
    await expect(protectedMediaService.getAccessOptions()).resolves.toMatchObject({ readiness: { policy: { state: 'unconfigured' }, purchases: { paidItem: { usableToAttempt: false } } } });
    expect(api.get).toHaveBeenCalledWith('/media/access-options', { headers: { 'Cache-Control': 'no-store' } });
  });

  it('binds inventory to the selected profile and preserves opaque pagination', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { items: [], nextCursor: 'opaque/cursor' } });
    await expect(protectedMediaService.listItems('unit_type', 'project-1', {
      unitTypeId: 'type-1', limit: 25, after: 'previous/cursor',
    }, 'staff-profile')).resolves.toEqual({ items: [], nextCursor: 'opaque/cursor' });
    expect(api.get).toHaveBeenCalledWith('/media/resources/unit_type/project-1/items', {
      headers: { 'Cache-Control': 'no-store', 'X-Profile-ID': 'staff-profile' },
      params: { unitTypeId: 'type-1', limit: 25, after: 'previous/cursor' },
    });
  });

  it('uses an anonymous request for public inventory without a selected profile', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { items: [], nextCursor: null } });
    await protectedMediaService.listItems('property', 'property-1', { limit: 25 }, null);
    expect(api.get).toHaveBeenCalledWith('/media/resources/property/property-1/items', {
      headers: { 'Cache-Control': 'no-store' }, skipAuth: true, params: { limit: 25 },
    });
  });

  it('posts one multipart request without step-up or a file digest and leaves boundary ownership to the browser', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { item: { id: 'item-1' } } });
    const form = new FormData();
    form.append('file', new File(['x'], 'view.pdf', { type: 'application/pdf' }));
    form.append('mediaKind', 'floor_plan');
    await protectedMediaService.uploadItem('property', 'property-1', form);
    expect(api.post).toHaveBeenCalledWith('/media/resources/property/property-1/items', form);
    expect(form.getAll('file')).toHaveLength(1);
    expect(form.has('__stepUpFileSha256')).toBe(false);
  });

  it('fetches protected bytes through the authenticated API client and captures the view audit ID', async () => {
    const blob = new Blob(['safe'], { type: 'application/pdf' });
    vi.mocked(api.get).mockResolvedValue({ data: blob, headers: { 'content-type': 'application/pdf', 'x-media-view-id': 'view-1' } });
    const result = await protectedMediaService.getContent('item-1');
    expect(api.get).toHaveBeenCalledWith('/media/items/item-1/content', { headers: { 'Cache-Control': 'no-store' }, responseType: 'blob', params: undefined });
    expect(result).toEqual({ blob, contentType: 'application/pdf', viewId: 'view-1' });
  });
});
