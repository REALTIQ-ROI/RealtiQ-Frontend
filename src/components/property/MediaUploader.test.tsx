import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { propertyService } from '../../services/propertyService';
import MediaUploader from './MediaUploader';
import { useState } from 'react';
import type { MediaItem } from '../../types';
import { ApiRequestError } from '../../lib/axios';

const auth = vi.hoisted(() => ({ profileId: 'profile-1' as string | null }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ activeProfile: auth.profileId ? { id: auth.profileId } : null }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../services/propertyService', () => ({ propertyService: { uploadMedia: vi.fn(), removeUnusedMedia: vi.fn() } }));

describe('MediaUploader', () => {
  beforeEach(() => { vi.resetAllMocks(); auth.profileId = 'profile-1'; });

  it('lets an owner change the ordered media list without losing media records', () => {
    const media = [
      { url: 'https://cdn.test/one.jpg', public_id: 'one', type: 'image' as const },
      { url: 'https://cdn.test/two.jpg', public_id: 'two', type: 'image' as const },
    ];
    const onChange = vi.fn();
    render(<MediaUploader value={media} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Move media 2 earlier' }));

    expect(onChange).toHaveBeenCalledWith([media[1], media[0]]);
  });

  it('withholds media upload batches larger than the documented ten-file limit', async () => {
    render(<MediaUploader value={[]} onChange={vi.fn()} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const files = Array.from({ length: 11 }, (_, index) => new File([String(index)], `image-${index}.jpg`, { type: 'image/jpeg' }));
    fireEvent.change(input, { target: { files } });

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Upload no more than 10 media files at a time.'));
    expect(propertyService.uploadMedia).not.toHaveBeenCalled();
  });

  it('opens the media picker from the keyboard-accessible drop zone', () => {
    render(<MediaUploader value={[]} onChange={vi.fn()} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');

    fireEvent.keyDown(screen.getByRole('button', { name: 'Select image or video files' }), { key: 'Enter' });

    expect(click).toHaveBeenCalledOnce();
  });

  it('keeps uploaded identifiers and sends the property section', async () => {
    const uploaded = { url: 'https://example.test/image', public_id: 'provider', type: 'image' as const, assetId: 'asset', versionId: 'version', uploadSection: null };
    vi.mocked(propertyService.uploadMedia).mockResolvedValue({ profileId: 'profile-1', media: [uploaded] });
    const onChange = vi.fn();
    const onBusyChange = vi.fn();
    render(<MediaUploader value={[]} onChange={onChange} section="Photos" onBusyChange={onBusyChange} />);
    const file = new File(['image'], 'photo.jpg', { type: 'image/jpeg' });
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([{ ...uploaded, uploadProfileId: 'profile-1' }]));
    expect(propertyService.uploadMedia).toHaveBeenCalledWith([file], expect.any(Function), 'Photos', 'profile-1');
    expect(onBusyChange.mock.calls).toEqual([[true], [false]]);
  });

  it('shows the error beside the affected media item', () => {
    const media = [
      { url: 'https://example.test/1', public_id: '1', type: 'image' as const },
      { url: 'https://example.test/2', public_id: '2', type: 'image' as const },
    ];
    render(<MediaUploader value={media} onChange={vi.fn()} itemErrors={{ 1: 'Upload this file again.' }} />);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('Upload this file again.');
  });

  const uploaded: MediaItem = { url: 'https://example.test/photo', public_id: 'provider', type: 'image', assetId: 'asset-1', versionId: 'version-1', uploadProfileId: 'profile-1' };
  const Harness = ({ saved = false }: { saved?: boolean }) => {
    const [media, setMedia] = useState([uploaded]);
    return <MediaUploader value={media} onChange={setMedia} savedMedia={saved ? [uploaded] : undefined} />;
  };

  it.each(['cleanup_pending', 'deleted'] as const)('removes an unused upload after %s', async state => {
    vi.mocked(propertyService.removeUnusedMedia).mockResolvedValue({ asset: { assetId: 'asset-1', state } });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove media 1' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove media 1' })).not.toBeInTheDocument());
    expect(propertyService.removeUnusedMedia).toHaveBeenCalledWith('asset-1', 'profile-1');
  });

  it('keeps an uncertain removal and retries the same asset and profile', async () => {
    vi.mocked(propertyService.removeUnusedMedia)
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({ asset: { assetId: 'asset-1', state: 'cleanup_pending' } });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove media 1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry removal' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove media 1' })).not.toBeInTheDocument());
    expect(vi.mocked(propertyService.removeUnusedMedia).mock.calls).toEqual([['asset-1', 'profile-1'], ['asset-1', 'profile-1']]);
  });

  it('keeps an asset in use and allows cancelling the rejected removal', async () => {
    vi.mocked(propertyService.removeUnusedMedia).mockRejectedValue(new ApiRequestError('In use', { status: 409, code: 'CONFLICT_MEDIA_ASSET_IN_USE' }));
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove media 1' }));
    expect(await screen.findByText(/used by saved content/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep media' }));
    expect(screen.getByRole('button', { name: 'Remove media 1' })).toBeEnabled();
  });

  it('stages saved media removal without deleting the asset and can restore it', () => {
    render(<Harness saved />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove media 1' }));
    expect(screen.getByText(/Removal will take effect when you save/)).toBeInTheDocument();
    expect(propertyService.removeUnusedMedia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Remove media 1' })).toBeInTheDocument();
  });

  it('clears draft uploads on profile change and does not delete them under the new profile', () => {
    const view = render(<Harness />);
    auth.profileId = 'profile-2';
    view.rerender(<Harness />);
    expect(screen.queryByRole('button', { name: 'Remove media 1' })).not.toBeInTheDocument();
    expect(propertyService.removeUnusedMedia).not.toHaveBeenCalled();
  });

  it('requires a selected profile for uploads', () => {
    auth.profileId = null;
    render(<MediaUploader value={[]} onChange={vi.fn()} />);
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] } });
    expect(propertyService.uploadMedia).not.toHaveBeenCalled();
  });

  it('ignores an upload that completes after the selected profile changes', async () => {
    let finish!: (value: Awaited<ReturnType<typeof propertyService.uploadMedia>>) => void;
    vi.mocked(propertyService.uploadMedia).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const onChange = vi.fn();
    const view = render(<MediaUploader value={[]} onChange={onChange} />);
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] } });
    auth.profileId = 'profile-2';
    view.rerender(<MediaUploader value={[]} onChange={onChange} />);
    finish({ profileId: 'profile-1', media: [uploaded] });
    await waitFor(() => expect(propertyService.uploadMedia).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(/Uploading…/)).not.toBeInTheDocument());
    expect(onChange).not.toHaveBeenCalled();
  });
});
