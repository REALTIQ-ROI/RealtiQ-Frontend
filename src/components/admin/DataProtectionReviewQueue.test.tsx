import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DataProtectionReviewQueue from './DataProtectionReviewQueue';
import { confirmAction } from '../../utils/appDialog';

const mocks = vi.hoisted(() => ({ useAuth: vi.fn(), list: vi.fn(), detail: vi.fn(), history: vi.fn(), execution: vi.fn(), begin: vi.fn(), complete: vi.fn() }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: mocks.useAuth }));
vi.mock('../../services/dataProtectionService', () => ({ dataProtectionService: { adminList: mocks.list, adminDetail: mocks.detail, adminHistory: mocks.history, adminExecution: mocks.execution } }));
vi.mock('../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => ({ busy: false, challenge: null, error: null, begin: mocks.begin, complete: mocks.complete, cancel: vi.fn() }) }));
vi.mock('../auth/StepUpDialog', () => ({ default: ({ onSubmit, status }: { onSubmit: (code: string) => Promise<unknown>; status?: { title: string; message: string } | null }) => <>{status ? <div role="dialog"><h2>{status.title}</h2><p>{status.message}</p></div> : null}<button type="button" onClick={() => void onSubmit('123456')}>Finish security confirmation</button></> }));
vi.mock('../../utils/appDialog', () => ({ confirmAction: vi.fn().mockResolvedValue(true) }));

const review = { id: 'request-1', profileId: 'owner-1', requestType: 'correction', state: 'submitted', version: 2, submittedAt: '2026-12-13T10:00:00Z', reviewedAt: null, completedAt: null, resultCodes: [], scopes: ['profile_data'], correctionFields: ['profile_name'], assignment: null, queue: { deadlineState: 'scheduled', dueAt: '2026-12-14T10:00:00Z' } };
const access = { accountId: 'reviewer-1', profileId: 'staff-1', effectiveDepartments: ['compliance_data_protection'], capabilities: ['privacy.read', 'privacy.manage'], readOnly: false, isInternalAudit: false };

describe('privacy request review queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useAuth.mockReturnValue({ adminAccess: access });
    mocks.list.mockResolvedValue({ requests: [review], nextCursor: null, nextQueueCursor: 'queue-2' });
    mocks.detail.mockResolvedValue(review);
    mocks.history.mockResolvedValue({ events: [], nextCursor: null });
    mocks.execution.mockResolvedValue({ requestId: review.id, state: 'submitted', version: 2, completedAt: null, resultCodes: [], job: null, export: null, deletion: null });
    mocks.begin.mockResolvedValue(true);
    mocks.complete.mockResolvedValue({ ok: false });
  });

  it('keeps the queue unavailable without Data Protection authority', () => {
    mocks.useAuth.mockReturnValue({ adminAccess: { ...access, effectiveDepartments: ['executive'] } });
    render(<MemoryRouter><DataProtectionReviewQueue /></MemoryRouter>);
    expect(screen.getByText(/Select an authorized Compliance/)).toBeInTheDocument();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('uses the returned queue cursor and keeps correction values out of the list', async () => {
    render(<MemoryRouter><DataProtectionReviewQueue /></MemoryRouter>);
    await screen.findByText(/Correction · Submitted/);
    expect(mocks.list).toHaveBeenCalledWith({ limit: 25, state: 'submitted', cursor: undefined }, expect.objectContaining({ selectedProfileId: 'staff-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(mocks.list).toHaveBeenCalledWith({ limit: 25, state: 'submitted', cursor: 'queue-2' }, expect.objectContaining({ selectedProfileId: 'staff-1' })));
    expect(screen.queryByText('Requested profile name')).not.toBeInTheDocument();
  });

  it('offers a versioned claim only for a currently eligible request', async () => {
    render(<MemoryRouter><DataProtectionReviewQueue /></MemoryRouter>);
    fireEvent.click(await screen.findByText(/Correction · Submitted/));
    fireEvent.click(await screen.findByRole('button', { name: 'Claim request' }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({ path: '/api/admin/data-protection-requests/request-1/decision', body: { expectedVersion: 2, action: 'claim' } })));
  });

  it('opens confirmation before network checks and shows progress while preparing authenticator confirmation', async () => {
    let resolveConfirmation: (confirmed: boolean) => void = () => undefined;
    let resolveFreshRequest: (value: typeof review) => void = () => undefined;
    let resolveFreshExecution: (value: { requestId: string; state: string; version: number; completedAt: null; resultCodes: never[]; job: null; export: null; deletion: null }) => void = () => undefined;
    let resolveChallenge: () => void = () => undefined;
    render(<MemoryRouter><DataProtectionReviewQueue /></MemoryRouter>);
    fireEvent.click(await screen.findByText(/Correction · Submitted/));
    await waitFor(() => expect(mocks.detail).toHaveBeenCalledTimes(1));

    const freshRequest = new Promise<typeof review>((resolve) => { resolveFreshRequest = resolve; });
    const freshExecution = new Promise<{ requestId: string; state: string; version: number; completedAt: null; resultCodes: never[]; job: null; export: null; deletion: null }>((resolve) => { resolveFreshExecution = resolve; });
    const challengeStart = new Promise<void>((resolve) => { resolveChallenge = resolve; });
    mocks.detail.mockImplementationOnce(() => freshRequest);
    mocks.execution.mockImplementationOnce(() => freshExecution);
    mocks.begin.mockImplementationOnce(() => challengeStart);
    vi.mocked(confirmAction).mockImplementationOnce(() => new Promise<boolean>((resolve) => { resolveConfirmation = resolve; }));

    fireEvent.click(await screen.findByRole('button', { name: 'Claim request' }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalled());
    expect(mocks.detail).toHaveBeenCalledTimes(1);

    await act(async () => { resolveConfirmation(true); });
    expect(await screen.findByRole('heading', { name: 'Checking the latest request' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checking latest status…' })).toBeDisabled();

    await act(async () => {
      resolveFreshRequest(review);
      resolveFreshExecution({ requestId: review.id, state: 'submitted', version: 2, completedAt: null, resultCodes: [], job: null, export: null, deletion: null });
    });
    expect(await screen.findByRole('heading', { name: 'Preparing secure confirmation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preparing confirmation…' })).toBeDisabled();

    await act(async () => { resolveChallenge(); });
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledTimes(1));
  });

  it('does not start the claim when the reviewer closes the confirmation', async () => {
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    render(<MemoryRouter><DataProtectionReviewQueue /></MemoryRouter>);
    fireEvent.click(await screen.findByText(/Correction · Submitted/));
    fireEvent.click(await screen.findByRole('button', { name: 'Claim request' }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledWith(expect.stringContaining('assigned reviewer'), 'Claim request', 'Claim this privacy request?'));
    expect(mocks.begin).not.toHaveBeenCalled();
  });

  it('reloads the request and queue after a version conflict without repeating the action', async () => {
    mocks.complete.mockResolvedValueOnce({ ok: false, code: 'CONFLICT_DATA_PROTECTION_VERSION' });
    render(<MemoryRouter><DataProtectionReviewQueue /></MemoryRouter>);
    fireEvent.click(await screen.findByText(/Correction · Submitted/));
    await waitFor(() => expect(mocks.detail).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Claim request' }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Finish security confirmation' }));

    await waitFor(() => {
      expect(mocks.detail).toHaveBeenCalledTimes(3);
      expect(mocks.list).toHaveBeenCalledTimes(2);
    });
    expect(mocks.begin).toHaveBeenCalledTimes(1);
  });

  it('requires a separate claim before retry even when an old assignment matches', async () => {
    const failed = { ...review, state: 'failed', version: 11, assignment: { reviewerIdentityId: 'reviewer-1', reviewerProfileId: 'staff-1' } };
    const claimed = { ...failed, state: 'under_review', version: 12 };
    let latest = failed;
    mocks.list.mockResolvedValue({ requests: [failed], nextCursor: null, nextQueueCursor: null });
    mocks.detail.mockImplementation(async () => latest);
    mocks.execution.mockResolvedValue({ requestId: failed.id, state: 'failed', version: 11, completedAt: null, resultCodes: [], job: { state: 'failed', attempts: 1, dueAt: null, progress: { discovered: 0, completed: 0, preserved: 0, blocked: 0, processing: 0 }, resultCodes: [], lastErrorCode: null, completedAt: null }, export: null, deletion: null });
    mocks.complete.mockResolvedValueOnce({ ok: true, value: claimed });
    render(<MemoryRouter><DataProtectionReviewQueue /></MemoryRouter>);
    fireEvent.click(await screen.findByText(/Correction · Failed/));
    expect(await screen.findByRole('button', { name: 'Claim for review' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry processing' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Claim for review' }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({ body: { expectedVersion: 11, action: 'claim' } })));
    latest = claimed;
    fireEvent.click(screen.getByRole('button', { name: 'Finish security confirmation' }));
    const retry = await screen.findByRole('button', { name: 'Retry processing' });
    fireEvent.click(retry);
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({ body: { expectedVersion: 12, action: 'retry' } })));
    expect(mocks.begin).toHaveBeenCalledTimes(2);
  });
});
