import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TitleDocumentStaging } from './TitleDocumentStaging';
import { titleUploadService } from '../../services/titleUploadService';

const context = vi.hoisted(() => ({ profile: 'profile-1', maxBytes: 10485760 as unknown, mimeTypes: ['application/pdf'] }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ activeProfile: { id: context.profile } }) }));
vi.mock('../../hooks/useTitleUploadContract', () => ({
  titleUploadBlocker: () => 'Unavailable',
  useTitleUploadContract: () => ({ profileId: context.profile, loading: false, refresh: vi.fn(),
    contract: { stagedUpload: { available: true, authenticatorEnabled: true,
      file: { maxBytes: context.maxBytes, allowedMimeTypes: context.mimeTypes },
      documentTypes: [{ key: 'c_of_o', label: 'Certificate of Occupancy' }],
      accessPolicy: { allowedModes: ['private'] } } } }),
}));
vi.mock('../../services/titleUploadService', () => ({ titleUploadService: { assets: vi.fn(), stage: vi.fn(), attach: vi.fn() } }));
vi.mock('../../utils/titleUploadStepUp', async (original) => ({
  ...await original<typeof import('../../utils/titleUploadStepUp')>(), digestTitleUpload: vi.fn().mockResolvedValue('a'.repeat(64)),
}));
vi.mock('../../hooks/useBoundStepUp', async () => {
  const React = await import('react');
  return { useBoundStepUp: () => {
    const action = React.useRef<{ body: object; execute: (id: string, body: object) => Promise<unknown> } | null>(null);
    const [challenge, setChallenge] = React.useState<object | null>(null);
    return { challenge, busy: false, error: '', cancel: () => setChallenge(null),
      begin: async (a: NonNullable<typeof action.current>) => { action.current = a; setChallenge({}); return true; },
      complete: async () => { setChallenge(null); try { await action.current!.execute('proof', action.current!.body); return { ok: true }; } catch { return { ok: false }; } },
    };
  } };
});
vi.mock('../auth/StepUpDialog', () => ({ default: ({ challenge, onSubmit }: { challenge: object | null; onSubmit: (code: string) => void }) =>
  challenge ? <button onClick={() => void onSubmit('123456')}>Confirm</button> : null }));

const asset = { assetId: 'asset-1', originalFileName: 'title.pdf', mimeType: 'application/pdf', fileSizeBytes: 4,
  expiresAt: new Date(Date.now() + 60000).toISOString(), contentValidation: { state: 'valid' } };
const select = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Add document' }));
  fireEvent.change(screen.getByLabelText(/Document type/), { target: { value: 'c_of_o' } });
  fireEvent.change(screen.getByLabelText(/Restricted file/), { target: { files: [new File(['file'], 'title.pdf', { type: 'application/pdf' })] } });
};
describe('title document staging', () => {
  beforeEach(() => {
    vi.clearAllMocks(); context.profile = 'profile-1'; context.maxBytes = 10485760; context.mimeTypes = ['application/pdf'];
    vi.mocked(titleUploadService.assets).mockResolvedValue({ assets: [], truncated: false });
  });
  it('updates the displayed limit and accepted formats when the profile changes', () => {
    const { rerender } = render(<TitleDocumentStaging onChange={vi.fn()} />);
    expect(screen.getByText(/Maximum 10 MiB/)).toBeInTheDocument();
    context.profile = 'profile-2'; context.maxBytes = 2097152; context.mimeTypes = ['image/png'];
    rerender(<TitleDocumentStaging onChange={vi.fn()} />);
    expect(screen.getByText(/PNG · Maximum 2 MiB/)).toBeInTheDocument();
    expect(screen.queryByText(/Maximum 10 MiB/)).not.toBeInTheDocument();
  });
  it.each([null, undefined, 0, '10485760', NaN, Infinity, -1, 1.5])('disables upload for invalid limit %s', (value) => {
    context.maxBytes = value;
    render(<TitleDocumentStaging onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Add document' })).toBeDisabled();
    expect(screen.queryByText(/Maximum 0 MiB/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh upload settings' })).toBeInTheDocument();
  });
  it('stages only after confirmation and clears the workspace on profile switch', async () => {
    vi.mocked(titleUploadService.stage).mockResolvedValue(asset);
    const change = vi.fn();
    const busy = vi.fn();
    const { rerender } = render(<TitleDocumentStaging onChange={change} onBusyChange={busy} />);
    select();
    expect(screen.getByLabelText(/Restricted file/)).toHaveAttribute('aria-required', 'true');
    expect(screen.getByLabelText(/Document type/)).not.toHaveAttribute('aria-required', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Stage securely' }));
    await screen.findByRole('button', { name: 'Confirm' });
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(true));
    expect(titleUploadService.stage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText(/Staged · title.pdf/);
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(false));
    expect(titleUploadService.stage).toHaveBeenCalledWith(expect.any(File), 'a'.repeat(64), 'proof', 'profile-1');
    await waitFor(() => expect(change).toHaveBeenLastCalledWith([expect.objectContaining({ assetId: 'asset-1', documentType: 'c_of_o' })], false));
    context.profile = 'profile-2'; rerender(<TitleDocumentStaging onChange={change} />);
    expect(screen.queryByText(/Staged · title.pdf/)).not.toBeInTheDocument();
    await waitFor(() => expect(change).toHaveBeenLastCalledWith([], false));
  });
  it('recovers an uncertain upload without sending it again', async () => {
    vi.mocked(titleUploadService.stage).mockRejectedValue(new Error('Network error'));
    render(<TitleDocumentStaging onChange={vi.fn()} />);
    select(); fireEvent.click(screen.getByRole('button', { name: 'Stage securely' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await screen.findByRole('button', { name: 'Refresh staged uploads' });
    vi.mocked(titleUploadService.assets).mockResolvedValue({ assets: [asset], truncated: false });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh staged uploads' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use title.pdf' }));
    await screen.findByText(/Staged · title.pdf/);
    expect(titleUploadService.stage).toHaveBeenCalledTimes(1);
  });
  it('removes consumed assets from the staged list after reconciliation', async () => {
    vi.mocked(titleUploadService.stage).mockResolvedValue(asset);
    const change = vi.fn();
    const { rerender } = render(<TitleDocumentStaging onChange={change} />);
    select();
    fireEvent.click(screen.getByRole('button', { name: 'Stage securely' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await screen.findByText(/Staged · title.pdf/);
    rerender(<TitleDocumentStaging onChange={change} recovery={{ availableAssetIds: [], revision: 1 }} />);
    await waitFor(() => expect(change).toHaveBeenLastCalledWith([], false));
    expect(screen.queryByText(/Staged · title.pdf/)).not.toBeInTheDocument();
  });
});
