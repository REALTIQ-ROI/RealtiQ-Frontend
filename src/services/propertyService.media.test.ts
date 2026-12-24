import { describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { propertyService } from './propertyService';

vi.mock('../lib/axios', () => ({ default: { post: vi.fn(), delete: vi.fn() } }));

describe('listing media upload', () => {
  it('posts files and the optional section through the shared client', async () => {
    const media = [{ assetId: 'asset-1', versionId: 'version-1', url: 'https://example.test/photo', type: 'image', public_id: 'provider' }];
    vi.mocked(api.post).mockResolvedValue({ data: { profileId: 'profile-1', media } } as never);
    const file = new File(['image'], 'photo.jpg', { type: 'image/jpeg' });
    await expect(propertyService.uploadMedia([file], undefined, 'Photos', 'profile-1')).resolves.toEqual({ profileId: 'profile-1', media });
    const [path, body, config] = vi.mocked(api.post).mock.calls[0];
    expect(path).toBe('/media/upload');
    expect((body as FormData).getAll('files')).toEqual([file]);
    expect((body as FormData).get('section')).toBe('Photos');
    expect(config).toMatchObject({ headers: { 'X-Profile-ID': 'profile-1' } });
  });

  it('deletes using only the asset ID and selected profile', async () => {
    vi.mocked(api.delete).mockResolvedValue({ data: { asset: { assetId: 'asset-1', state: 'cleanup_pending' } } } as never);
    await propertyService.removeUnusedMedia('asset-1', 'profile-1');
    expect(api.delete).toHaveBeenCalledWith('/media/assets/asset-1', { headers: { 'X-Profile-ID': 'profile-1' } });
  });
});
