import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { titleUploadService } from './titleUploadService';
import { buildBoundTitleUploadFormData, buildTitleUploadStepUpBody, validateTitleUploadFile } from '../utils/titleUploadStepUp';

vi.mock('../lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

describe('private title uploads', () => {
  beforeEach(() => vi.clearAllMocks());
  it('scopes capability and recovery to the selected profile', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: {} });
    await titleUploadService.contract('profile-1');
    await titleUploadService.assets('profile-1');
    expect(api.get).toHaveBeenCalledWith('/documents/title-upload-contract', { headers: { 'X-Profile-ID': 'profile-1', 'Cache-Control': 'no-store' } });
    expect(api.get).toHaveBeenCalledWith('/documents/title-assets', { headers: { 'X-Profile-ID': 'profile-1', 'Cache-Control': 'no-store' } });
  });
  it('sends only the file and matching digest for staging after confirmation', async () => {
    const file = new File(['bytes'], 'title.pdf', { type: 'application/pdf' });
    vi.mocked(api.post).mockResolvedValue({ data: { titleDocumentAsset: { assetId: 'asset-1' } } });
    await titleUploadService.stage(file, 'a'.repeat(64), 'challenge-1', 'profile-1');
    const [path, form, config] = vi.mocked(api.post).mock.calls[0];
    expect(path).toBe('/documents/title-asset-upload');
    expect(Array.from((form as FormData).keys())).toEqual(['file', '__stepUpFileSha256']);
    expect((form as FormData).get('file')).toBe(file);
    expect((form as FormData).get('__stepUpFileSha256')).toBe('a'.repeat(64));
    expect(config?.headers).toEqual({ 'X-Profile-ID': 'profile-1', 'X-Step-Up-Challenge': 'challenge-1' });
  });
  it('binds direct upload metadata exactly and validates server limits', () => {
    const file = new File(['bytes'], 'title.pdf', { type: 'application/pdf' });
    const body = buildTitleUploadStepUpBody({ documentType: 'c_of_o', title: 'Certificate', accessPolicy: { mode: 'private' } }, 'b'.repeat(64));
    const form = buildBoundTitleUploadFormData(file, body);
    expect(body.accessPolicy).toBe('{"mode":"private"}');
    expect(form.get('accessPolicy')).toBe(body.accessPolicy);
    expect(form.get('documentType')).toBe('c_of_o');
    expect(validateTitleUploadFile(file, { maxBytes: 4, allowedMimeTypes: ['application/pdf'] })).toMatch(/no larger/);
    expect(validateTitleUploadFile(file, { maxBytes: 10, allowedMimeTypes: ['image/png'] })).toBeTruthy();
  });
  it('attaches a staged asset with a body-bound challenge', async () => {
    const body = { propertyId: 'p', documentType: 'c_of_o', assetId: 'a', accessPolicy: { mode: 'private' } };
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    await titleUploadService.attach(body, 'challenge', 'profile');
    expect(api.post).toHaveBeenCalledWith('/documents', body, { headers: { 'X-Profile-ID': 'profile', 'X-Step-Up-Challenge': 'challenge' } });
  });
});
