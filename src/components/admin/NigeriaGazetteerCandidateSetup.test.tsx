import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../lib/axios';
import type { NigeriaGazetteerCandidate, GazetteerRevision } from '../../services/adminGazetteerService';
import NigeriaGazetteerCandidateSetup from './NigeriaGazetteerCandidateSetup';

const mocks = vi.hoisted(() => ({
  action: null as any,
  stepUpErrorCode: null as string | null,
  stepUpErrorRequestId: null as string | null,
  begin: vi.fn(),
  complete: vi.fn(),
  cancel: vi.fn(),
  getStatus: vi.fn(),
  getNigeriaBaseline: vi.fn(),
  getRevisions: vi.fn(),
  prepareRevision: vi.fn(),
  addEntries: vi.fn(),
  decideRevision: vi.fn(),
  getTwoStep: vi.fn(),
  enrollTwoStep: vi.fn(),
  confirmTwoStep: vi.fn(),
}));

vi.mock('../../hooks/useBoundStepUp', () => ({
  useBoundStepUp: () => ({
    begin: mocks.begin,
    complete: mocks.complete,
    cancel: mocks.cancel,
    challenge: null,
    busy: false,
    error: null,
    getError: () => null,
    getErrorCode: () => mocks.stepUpErrorCode,
    getErrorRequestId: () => mocks.stepUpErrorRequestId,
  }),
}));
vi.mock('../../services/authService', async () => {
  const actual = await vi.importActual<typeof import('../../services/authService')>('../../services/authService');
  return { ...actual, authService: {
    ...actual.authService,
    getTwoStep: mocks.getTwoStep,
    enrollTwoStep: mocks.enrollTwoStep,
    confirmTwoStep: mocks.confirmTwoStep,
  } };
});
vi.mock('../auth/StepUpDialog', () => ({ default: ({ onSubmit, error, retryAfterSeconds = 0 }: { onSubmit: (code: string) => Promise<boolean>; error?: string | null; retryAfterSeconds?: number }) => <>
  {error ? <p role="alert">{error}</p> : null}{retryAfterSeconds > 0 ? <p role="status">Wait {retryAfterSeconds} seconds before trying another code.</p> : null}<button type="button" disabled={retryAfterSeconds > 0} onClick={() => void onSubmit('123456')}>Confirm action</button>
</> }));
vi.mock('../../services/adminGazetteerService', async () => {
  const actual = await vi.importActual<typeof import('../../services/adminGazetteerService')>('../../services/adminGazetteerService');
  return { ...actual, adminGazetteerService: {
    getStatus: mocks.getStatus,
    getNigeriaBaseline: mocks.getNigeriaBaseline,
    getRevisions: mocks.getRevisions,
    prepareRevision: mocks.prepareRevision,
    addEntries: mocks.addEntries,
    decideRevision: mocks.decideRevision,
  } };
});

const status = { state: 'unconfigured', revision: 0, activeDataset: null };

const candidate = (): NigeriaGazetteerCandidate => {
  const states = Array.from({ length: 37 }, (_, index) => ({
    externalId: `realtiq:test:state:${String(index + 1).padStart(2, '0')}`,
    level: 'state' as const,
    name: index === 36 ? 'Federal Capital Territory' : `State ${index + 1}`,
    parentExternalId: null,
  }));
  const lgas = [
    ...states.slice(0, 36).flatMap((state, index) => Array.from({ length: index < 12 ? 22 : 21 }, (_, offset) => ({
      externalId: `open-admin-test:${index}-${offset}`,
      level: 'lga' as const,
      name: `Area ${index}-${offset}`,
      parentExternalId: state.externalId,
    }))),
    ...Array.from({ length: 6 }, (_, index) => ({
      externalId: `open-admin-test:fct-${index}`,
      level: 'lga' as const,
      name: `Council ${index + 1}`,
      parentExternalId: states[36].externalId,
    })),
  ];
  const counts = { states: 37, constitutionalLocalGovernmentAreas: 768, fctAreaCouncils: 6, lgaSelectorEntries: 774, totalEntries: 811 };
  return {
    state: 'candidate', approved: false, sourceKind: 'official_dataset',
    sourceReference: 'Nigeria Constitution; Open Admin Data test source.',
    sourceAttribution: {
      dataset: 'Open Admin Data — Nigeria Administrative Divisions', datasetDate: '2026-06-01',
      datasetUrl: 'https://openadmindata.org/api/ng/', license: 'CC BY 4.0', lineage: 'OCHA COD-AB + INEC Nigeria',
      constitutionalReference: 'Constitution First Schedule', classificationNote: 'FCT Area Councils use the existing LGA selector level.',
    },
    expectedCounts: counts,
    actualCounts: counts,
    entries: [...states, ...lgas],
  };
};

let revisionRows: GazetteerRevision[];
let currentStatus: { state: string; revision: number; activeDataset: Record<string, unknown> | null };

describe('Nigeria gazetteer candidate setup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.action = null;
    mocks.stepUpErrorCode = null;
    mocks.stepUpErrorRequestId = null;
    revisionRows = [];
    currentStatus = { ...status };
    mocks.getStatus.mockImplementation(async () => currentStatus);
    mocks.getNigeriaBaseline.mockResolvedValue(candidate());
    mocks.getRevisions.mockImplementation(async () => ({ revisions: revisionRows, nextCursor: null, current: { ...currentStatus } }));
    mocks.getTwoStep.mockResolvedValue({ enabled: false });
    mocks.enrollTwoStep.mockResolvedValue({ secret: 'TEST-SECRET', provisioningUri: 'otpauth://totp/REALTIQ:reviewer%40example.test?secret=TEST-SECRET&issuer=REALTIQ', expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    mocks.confirmTwoStep.mockResolvedValue({ enabled: true });
    mocks.begin.mockImplementation(async (action: unknown) => { mocks.stepUpErrorCode = null; mocks.action = action; return true; });
    mocks.complete.mockImplementation(async () => {
      const action = mocks.action;
      try {
        return { ok: true, value: await action.execute('challenge-id', action.body) };
      } catch (error) {
        const caught = error as { message?: string; code?: string; status?: number };
        return { ok: false, error: caught.message, code: caught.code, status: caught.status };
      }
    });
    mocks.prepareRevision.mockImplementation(async (body: Record<string, unknown>) => {
      const revision = {
        id: 'complete-draft', state: 'draft', baseRevision: body.expectedRevision as number,
        sourceKind: body.sourceKind as string, sourceReference: body.sourceReference as string, rowCount: 0,
        digest: null, preparedBy: 'preparer-account', preparedProfile: 'dmi-profile', approvedBy: null,
        approvedProfile: null, decidedAt: null, reason: body.reason as string, decisionReason: null,
        createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
      } satisfies GazetteerRevision;
      revisionRows = [revision];
      return { revision };
    });
    mocks.addEntries.mockImplementation(async (revisionId: string, body: { entries: unknown[] }) => {
      const rowCount = (revisionRows[0]?.rowCount ?? 0) + body.entries.length;
      revisionRows = [{ ...revisionRows[0], rowCount }];
      return { revisionId, added: body.entries.length, idempotent: false, rowCount };
    });
    mocks.decideRevision.mockImplementation(async (_revisionId: string, body: { decision: string }) => {
      const revision = { ...revisionRows[0], state: body.decision === 'approved' ? 'approved' : 'rejected' } as GazetteerRevision;
      revisionRows = [revision];
      if (body.decision === 'approved') currentStatus = { state: 'configured', revision: revision.baseRevision + 1, activeDataset: { rowCount: 811 } };
      return { revision };
    });
  });

  it('shows the attributed candidate and keeps it clearly separate from active location IDs', async () => {
    const user = userEvent.setup();
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare currentIdentityId="preparer-account" canApprove={false} onBack={() => {}} />);
    expect(await screen.findByText(/Open Admin Data/)).toBeInTheDocument();
    expect(screen.getByText('37 / 37')).toBeInTheDocument();
    expect(screen.getByText('768 / 768')).toBeInTheDocument();
    expect(screen.getByText('6 / 6')).toBeInTheDocument();
    expect(screen.getByText('811 / 811')).toBeInTheDocument();
    expect(screen.getByText(/temporary references, not the location codes used on listings or projects/)).toBeInTheDocument();
    await user.click(screen.getByText('Review all 811 candidate entries'));
    expect(screen.getByText(/6 Area Councils/)).toBeInTheDocument();
    expect(screen.getAllByText(/FCT Area Council · listed with local government areas/)).toHaveLength(6);
    expect(mocks.prepareRevision).not.toHaveBeenCalled();
    expect(mocks.addEntries).not.toHaveBeenCalled();
  }, 30000);

  it('prepares only with the exact returned source, current revision, and a bound challenge', async () => {
    const user = userEvent.setup();
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare currentIdentityId="preparer-account" canApprove={false} onBack={() => {}} />);
    await screen.findByText(/Open Admin Data/);
    await user.click(screen.getByLabelText(/I have reviewed the source, counts, and location hierarchy/));
    await user.type(screen.getByLabelText('Reason for preparing complete Nigeria location list'), 'Prepare the complete location list for review.');
    await user.click(screen.getByRole('button', { name: 'Prepare location list' }));
    const bound = mocks.begin.mock.calls[0][0];
    expect(bound).toMatchObject({
      method: 'POST', path: '/api/admin/gazetteer/revisions',
      body: {
        sourceKind: 'official_dataset',
        sourceReference: 'Nigeria Constitution; Open Admin Data test source.',
        reason: 'Prepare the complete location list for review.',
        expectedRevision: 0,
        operationKey: expect.stringMatching(/^[A-Za-z0-9_-]{8,100}$/),
      },
    });
    expect(bound.body).not.toHaveProperty('sourceAttribution');
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await waitFor(() => expect(mocks.prepareRevision).toHaveBeenCalledWith(bound.body, 'challenge-id'));
    expect(await screen.findByText('Upload batch 1 of 9')).toBeInTheDocument();
  }, 30000);

  it('starts a fresh authenticator check after a challenge expires without sending the write early', async () => {
    const user = userEvent.setup();
    mocks.complete.mockResolvedValueOnce({ ok: false, error: 'Expired challenge', code: 'AUTH_CHALLENGE_INVALID', status: 403 });
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare currentIdentityId="preparer-account" canApprove={false} onBack={() => {}} />);
    await screen.findByText(/Open Admin Data/);
    await user.click(screen.getByLabelText(/I have reviewed the source, counts, and location hierarchy/));
    await user.type(screen.getByLabelText('Reason for preparing complete Nigeria location list'), 'Prepare for review.');
    await user.click(screen.getByRole('button', { name: 'Prepare location list' }));
    const originalBody = mocks.begin.mock.calls[0][0].body;
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    expect(await screen.findByText(/security confirmation expired or could not be used/i)).toBeInTheDocument();
    expect(mocks.prepareRevision).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Retry the same request' }));
    expect(mocks.begin).toHaveBeenCalledTimes(2);
    expect(mocks.begin.mock.calls[1][0].body).toEqual(originalBody);
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await waitFor(() => expect(mocks.prepareRevision).toHaveBeenCalledTimes(1));
  }, 30000);

  it('uploads original-order batches and retries an uncertain batch with its same key and entries', async () => {
    const user = userEvent.setup();
    mocks.addEntries.mockRejectedValueOnce(Object.assign(new Error('Temporary issue'), { status: 503, code: 'FEATURE_GAZETTEER_SOURCE_UNAVAILABLE' }));
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare currentIdentityId="preparer-account" canApprove={false} onBack={() => {}} />);
    await screen.findByText(/Open Admin Data/);
    await user.click(screen.getByLabelText(/I have reviewed the source, counts, and location hierarchy/));
    await user.type(screen.getByLabelText('Reason for preparing complete Nigeria location list'), 'Prepare for review.');
    await user.click(screen.getByRole('button', { name: 'Prepare location list' }));
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await user.click(await screen.findByRole('button', { name: 'Upload batch 1 of 9' }));
    const originalBatch = mocks.begin.mock.calls[1][0];
    expect(originalBatch).toMatchObject({ method: 'POST', path: '/api/admin/gazetteer/revisions/complete-draft/entries' });
    expect(originalBatch.body.entries).toHaveLength(100);
    expect(originalBatch.body.entries[0].externalId).toBe('realtiq:test:state:01');
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await screen.findByText(/We could not confirm whether this batch was added/);
    await user.click(screen.getByRole('button', { name: 'Retry batch 1 with the same details' }));
    const retriedBatch = mocks.begin.mock.calls[2][0];
    expect(retriedBatch.body).toEqual(originalBatch.body);
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await waitFor(() => expect(mocks.addEntries).toHaveBeenCalledTimes(2));
    expect(mocks.addEntries).toHaveBeenLastCalledWith('complete-draft', originalBatch.body, 'challenge-id');
    expect(await screen.findByRole('button', { name: 'Upload batch 2 of 9' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Location-list draft progress')).getByText(/100 of 811 entries/)).toBeInTheDocument();
  }, 30000);

  it('requires confirming the same batch when the saved count shows that an uncertain batch may already have landed', async () => {
    const user = userEvent.setup();
    let acceptedOnce = false;
    mocks.addEntries.mockImplementation(async (revisionId: string, body: { entries: unknown[] }) => {
      if (!acceptedOnce) {
        acceptedOnce = true;
        revisionRows = [{ ...revisionRows[0], rowCount: body.entries.length }];
        throw Object.assign(new Error('Connection ended before the reply arrived.'), { status: 503, code: 'FEATURE_GAZETTEER_SOURCE_UNAVAILABLE' });
      }
      return { revisionId, added: body.entries.length, idempotent: true, rowCount: revisionRows[0].rowCount };
    });
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare currentIdentityId="preparer-account" canApprove={false} onBack={() => {}} />);
    await screen.findByText(/Open Admin Data/);
    await user.click(screen.getByLabelText(/I have reviewed the source, counts, and location hierarchy/));
    await user.type(screen.getByLabelText('Reason for preparing complete Nigeria location list'), 'Prepare for review.');
    await user.click(screen.getByRole('button', { name: 'Prepare location list' }));
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await user.click(await screen.findByRole('button', { name: 'Upload batch 1 of 9' }));
    const originalBatch = mocks.begin.mock.calls[1][0];
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    expect(await screen.findByText(/outcome is uncertain/)).toBeInTheDocument();
    expect(screen.getByText(/100 of 811 entries/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload batch 2 of 9' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Retry batch 1 with the same details' }));
    expect(mocks.begin.mock.calls[2][0].body).toEqual(originalBatch.body);
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await waitFor(() => expect(mocks.addEntries).toHaveBeenCalledTimes(2));
    expect(mocks.addEntries).toHaveBeenLastCalledWith('complete-draft', originalBatch.body, 'challenge-id');
    expect(await screen.findByRole('button', { name: 'Upload batch 2 of 9' })).toBeInTheDocument();
  }, 30000);

  it('requires a fresh progress review after the active revision changes', async () => {
    const user = userEvent.setup();
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare currentIdentityId="preparer-account" canApprove={false} onBack={() => {}} />);
    await screen.findByText(/Open Admin Data/);
    await user.click(screen.getByLabelText(/I have reviewed the source, counts, and location hierarchy/));
    await user.type(screen.getByLabelText('Reason for preparing complete Nigeria location list'), 'Prepare for review.');
    await user.click(screen.getByRole('button', { name: 'Prepare location list' }));
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    currentStatus = { state: 'configured', revision: 1, activeDataset: { rowCount: 37 } };
    mocks.addEntries.mockRejectedValueOnce(Object.assign(new Error('The active list changed.'), { status: 409, code: 'CONFLICT_GAZETTEER_VERSION' }));
    await user.click(await screen.findByRole('button', { name: 'Upload batch 1 of 9' }));
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    expect(await screen.findByText(/active location list changed while you were reviewing it/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Current active Nigeria location dataset')).toHaveTextContent('Dataset revision: 1');
    expect(screen.getByRole('button', { name: 'Upload batch 1 of 9' })).toBeDisabled();
    await user.click(screen.getByLabelText(/I have reviewed the current list number and batch progress/));
    expect(screen.getByRole('button', { name: 'Upload batch 1 of 9' })).toBeEnabled();
  }, 30000);

  it('reloads the review history when a saved draft is no longer available', async () => {
    const user = userEvent.setup();
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare currentIdentityId="preparer-account" canApprove={false} onBack={() => {}} />);
    await screen.findByText(/Open Admin Data/);
    await user.click(screen.getByLabelText(/I have reviewed the source, counts, and location hierarchy/));
    await user.type(screen.getByLabelText('Reason for preparing complete Nigeria location list'), 'Prepare for review.');
    await user.click(screen.getByRole('button', { name: 'Prepare location list' }));
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    mocks.addEntries.mockImplementationOnce(async () => {
      revisionRows = [];
      throw Object.assign(new Error('The saved draft is no longer available.'), { status: 404, code: 'CONTENT_GAZETTEER_REVISION_UNAVAILABLE' });
    });
    await user.click(await screen.findByRole('button', { name: 'Upload batch 1 of 9' }));
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    expect(await screen.findByText(/draft is no longer available/i)).toBeInTheDocument();
    expect(mocks.getRevisions).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('button', { name: 'Retry batch 1 with the same details' })).not.toBeInTheDocument();
  }, 30000);

  it('lets Finance review the candidate without calling status or history routes it cannot read', async () => {
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement={false} canPrepare={false} currentIdentityId="finance-user" canApprove={false} onBack={() => {}} />);
    expect(await screen.findByText(/can review the candidate list, but cannot view the saved list or its review history/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Candidate source and attribution' })).toBeInTheDocument();
    expect(mocks.getNigeriaBaseline).toHaveBeenCalledTimes(1);
    expect(mocks.getStatus).not.toHaveBeenCalled();
    expect(mocks.getRevisions).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Prepare location list' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve complete location list' })).not.toBeInTheDocument();
  }, 30000);

  it('requires independent Executive review and warns that active IDs are not remapped', async () => {
    const user = userEvent.setup();
    const fullDraft = {
      id: 'complete-draft', state: 'draft', baseRevision: 2, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: 'digest', preparedBy: 'preparer-account',
      preparedProfile: 'dmi-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision;
    revisionRows = [fullDraft];
    currentStatus = { state: 'configured', revision: 2, activeDataset: { rowCount: 500 } };
    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    expect(await screen.findByText('Awaiting Executive review')).toBeInTheDocument();
    expect(screen.getAllByText(/will not be updated automatically/)).toHaveLength(2);
    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the complete candidate.');
    const approve = screen.getByRole('button', { name: 'Approve complete location list' });
    expect(approve).toBeDisabled();
    await user.click(screen.getByLabelText(/I understand existing location references will not be updated automatically/));
    expect(approve).toBeEnabled();
    await user.click(approve);
    expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      path: '/api/admin/gazetteer/revisions/complete-draft/decision',
      body: { decision: 'approved', reason: 'Reviewed the complete candidate.' },
    }));
  }, 30000);

  it('sets up the authenticator after AUTH_FACTOR_REQUIRED, refreshes the draft, and waits for a new approval confirmation', async () => {
    const user = userEvent.setup();
    const fullDraft = {
      id: 'complete-draft', state: 'draft', baseRevision: 0, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: 'digest', preparedBy: 'preparer-account',
      preparedProfile: 'dmi-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision;
    revisionRows = [fullDraft];
    mocks.begin.mockImplementationOnce(async () => {
      mocks.stepUpErrorCode = 'AUTH_FACTOR_REQUIRED';
      mocks.stepUpErrorRequestId = 'factor-ref-1';
      return false;
    }).mockImplementation(async (action: unknown) => {
      mocks.stepUpErrorCode = null;
      mocks.action = action;
      return true;
    });
    mocks.getTwoStep.mockResolvedValueOnce({ enabled: false }).mockResolvedValueOnce({ enabled: true });

    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    await screen.findByText('Awaiting Executive review');
    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the complete candidate.');
    await user.click(screen.getByRole('button', { name: 'Approve complete location list' }));

    expect(await screen.findByRole('dialog', { name: 'Set up an authenticator' })).toBeInTheDocument();
    expect(screen.getByText(/Your location-list draft is saved\. Approval has not been submitted/)).toBeInTheDocument();
    expect(screen.queryByText('Support details')).not.toBeInTheDocument();
    expect(screen.queryByText('Reference: factor-ref-1')).not.toBeInTheDocument();
    expect(mocks.decideRevision).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Current account password'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: 'Continue setup' }));
    expect(await screen.findByRole('img', { name: 'Authenticator setup QR code' })).toBeInTheDocument();
    expect(screen.getByText('reviewer@example.test')).toBeInTheDocument();
    await user.click(screen.getByText('Set up manually with a key'));
    expect(screen.getByLabelText('Authenticator setup key')).toHaveTextContent('TEST-SECRET');

    await user.type(screen.getByLabelText('Six-digit authenticator code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Confirm authenticator' }));
    expect(await screen.findByText('Authenticator set up. Review the location list and confirm approval to continue.')).toBeInTheDocument();
    expect(mocks.getTwoStep).toHaveBeenCalledTimes(2);
    expect(mocks.confirmTwoStep).toHaveBeenCalledWith('123456');
    expect(mocks.getStatus).toHaveBeenCalledTimes(2);
    expect(mocks.getRevisions).toHaveBeenCalledTimes(2);
    expect(mocks.decideRevision).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Approve complete location list' })).toBeDisabled();

    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the refreshed location list.');
    await user.click(screen.getByRole('button', { name: 'Approve complete location list' }));
    expect(mocks.begin).toHaveBeenCalledTimes(2);
    expect(mocks.begin.mock.calls[1][0]).toMatchObject({
      method: 'POST',
      path: '/api/admin/gazetteer/revisions/complete-draft/decision',
      body: { decision: 'approved', reason: 'Reviewed the refreshed location list.' },
    });
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await waitFor(() => expect(mocks.decideRevision).toHaveBeenCalledWith('complete-draft', {
      decision: 'approved', reason: 'Reviewed the refreshed location list.',
    }, 'challenge-id'));
  }, 30000);

  it('keeps authenticator setup open for an invalid code and does not submit approval', async () => {
    const user = userEvent.setup();
    revisionRows = [{
      id: 'complete-draft', state: 'draft', baseRevision: 0, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: null, preparedBy: 'preparer-account',
      preparedProfile: 'dmi-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision];
    mocks.begin.mockImplementationOnce(async () => { mocks.stepUpErrorCode = 'AUTH_FACTOR_REQUIRED'; return false; });
    mocks.confirmTwoStep.mockRejectedValueOnce(new ApiRequestError('Invalid code', { status: 403, code: 'AUTH_FACTOR_CODE_INVALID' }));

    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    await screen.findByText('Awaiting Executive review');
    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the candidate.');
    await user.click(screen.getByRole('button', { name: 'Approve complete location list' }));
    await user.type(screen.getByLabelText('Current account password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Continue setup' }));
    await user.type(screen.getByLabelText('Six-digit authenticator code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Confirm authenticator' }));

    expect(await screen.findByText(/That code was not accepted/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Set up an authenticator' })).toBeInTheDocument();
    expect(mocks.decideRevision).not.toHaveBeenCalled();
  }, 30000);

  it('uses a fresh normal step-up challenge when the account already has an authenticator', async () => {
    const user = userEvent.setup();
    revisionRows = [{
      id: 'complete-draft', state: 'draft', baseRevision: 0, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: null, preparedBy: 'preparer-account',
      preparedProfile: 'dmi-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision];
    mocks.begin.mockImplementationOnce(async () => { mocks.stepUpErrorCode = 'AUTH_FACTOR_REQUIRED'; return false; })
      .mockImplementationOnce(async (action: unknown) => { mocks.stepUpErrorCode = null; mocks.action = action; return true; });
    mocks.getTwoStep.mockResolvedValueOnce({ enabled: true });

    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    await screen.findByText('Awaiting Executive review');
    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the candidate.');
    await user.click(screen.getByRole('button', { name: 'Approve complete location list' }));

    await waitFor(() => expect(mocks.begin).toHaveBeenCalledTimes(2));
    expect(mocks.getTwoStep).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Set up an authenticator' })).not.toBeInTheDocument();
    expect(mocks.decideRevision).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));
    await waitFor(() => expect(mocks.decideRevision).toHaveBeenCalledWith('complete-draft', {
      decision: 'approved', reason: 'Reviewed the candidate.',
    }, 'challenge-id'));
  }, 30000);

  it('does not verify an expired authenticator setup', async () => {
    const user = userEvent.setup();
    revisionRows = [{
      id: 'complete-draft', state: 'draft', baseRevision: 0, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: null, preparedBy: 'preparer-account',
      preparedProfile: 'dmi-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision];
    mocks.begin.mockImplementationOnce(async () => { mocks.stepUpErrorCode = 'AUTH_FACTOR_REQUIRED'; return false; });
    mocks.enrollTwoStep.mockResolvedValueOnce({ secret: 'OLD-SECRET', provisioningUri: 'otpauth://totp/REALTIQ:reviewer%40example.test?secret=OLD-SECRET', expiresAt: '2020-01-01T00:00:00.000Z' });

    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    await screen.findByText('Awaiting Executive review');
    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the candidate.');
    await user.click(screen.getByRole('button', { name: 'Approve complete location list' }));
    await user.type(screen.getByLabelText('Current account password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Continue setup' }));

    expect(await screen.findByText(/authenticator setup has expired/i)).toBeInTheDocument();
    expect(mocks.confirmTwoStep).not.toHaveBeenCalled();
    expect(mocks.decideRevision).not.toHaveBeenCalled();
  }, 30000);

  it('stops when authenticator setup is unavailable and does not retry approval', async () => {
    const user = userEvent.setup();
    revisionRows = [{
      id: 'complete-draft', state: 'draft', baseRevision: 0, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: null, preparedBy: 'preparer-account',
      preparedProfile: 'dmi-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision];
    mocks.begin.mockImplementationOnce(async () => { mocks.stepUpErrorCode = 'AUTH_FACTOR_REQUIRED'; return false; });
    mocks.enrollTwoStep.mockRejectedValueOnce(new ApiRequestError('Setup unavailable', { status: 503, code: 'FEATURE_AUTH_FACTOR_CONFIGURATION_REQUIRED' }));

    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    await screen.findByText('Awaiting Executive review');
    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the candidate.');
    await user.click(screen.getByRole('button', { name: 'Approve complete location list' }));

    expect(await screen.findByRole('dialog', { name: 'Set up an authenticator' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Current account password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Continue setup' }));
    expect(await screen.findByText('Authenticator setup is temporarily unavailable. Try again later.')).toBeInTheDocument();
    expect(mocks.begin).toHaveBeenCalledTimes(1);
    expect(mocks.confirmTwoStep).not.toHaveBeenCalled();
    expect(mocks.decideRevision).not.toHaveBeenCalled();
  }, 30000);

  it('waits through authenticator rate limiting instead of allowing repeated code attempts', async () => {
    const user = userEvent.setup();
    revisionRows = [{
      id: 'complete-draft', state: 'draft', baseRevision: 0, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: null, preparedBy: 'preparer-account',
      preparedProfile: 'dmi-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision];
    mocks.begin.mockImplementationOnce(async () => { mocks.stepUpErrorCode = 'AUTH_FACTOR_REQUIRED'; return false; });
    mocks.confirmTwoStep.mockRejectedValueOnce(new ApiRequestError('Rate limited', { status: 429, code: 'AUTH_FACTOR_RATE_LIMITED', retryAfter: '60' }));

    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    await screen.findByText('Awaiting Executive review');
    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the candidate.');
    await user.click(screen.getByRole('button', { name: 'Approve complete location list' }));
    await user.type(screen.getByLabelText('Current account password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Continue setup' }));
    await user.type(screen.getByLabelText('Six-digit authenticator code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Confirm authenticator' }));

    expect(await screen.findByText(/Wait 60 seconds before trying another code/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm authenticator' })).toBeDisabled();
    expect(mocks.confirmTwoStep).toHaveBeenCalledTimes(1);
    expect(mocks.decideRevision).not.toHaveBeenCalled();
  }, 30000);

  it('disables approval-code submission during the server retry wait', async () => {
    const user = userEvent.setup();
    revisionRows = [{
      id: 'complete-draft', state: 'draft', baseRevision: 0, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: null, preparedBy: 'preparer-account',
      preparedProfile: 'dmi-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision];
    mocks.complete.mockResolvedValueOnce({ ok: false, error: 'Too many codes. Wait at least 60 seconds.', code: 'AUTH_FACTOR_RATE_LIMITED', status: 403, retryAfter: '60' });

    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    await screen.findByText('Awaiting Executive review');
    await user.type(screen.getByLabelText('Decision reason for complete Nigeria location list'), 'Reviewed the candidate.');
    await user.click(screen.getByRole('button', { name: 'Approve complete location list' }));
    await user.click(screen.getByRole('button', { name: 'Confirm action' }));

    expect(await screen.findByText('Wait 60 seconds before trying another code.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm action' })).toBeDisabled();
    expect(mocks.decideRevision).not.toHaveBeenCalled();
  }, 30000);

  it('requires another Executive when the preparer tries to approve their own draft', async () => {
    revisionRows = [{
      id: 'complete-draft', state: 'draft', baseRevision: 0, sourceKind: 'official_dataset',
      sourceReference: candidate().sourceReference, rowCount: 811, digest: null, preparedBy: 'executive-reviewer',
      preparedProfile: 'executive-profile', approvedBy: null, approvedProfile: null, decidedAt: null,
      reason: 'Ready for review.', decisionReason: null, createdAt: '2026-12-06T12:00:00.000Z', updatedAt: '2026-12-06T12:00:00.000Z',
    } satisfies GazetteerRevision];

    render(<NigeriaGazetteerCandidateSetup canRead canReadManagement canPrepare={false} currentIdentityId="executive-reviewer" canApprove onBack={() => {}} />);
    await screen.findByText('Awaiting Executive review');
    expect(screen.getByText('A different authorized Executive account must review this draft.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Decision reason for complete Nigeria location list')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve complete location list' })).not.toBeInTheDocument();
    expect(mocks.begin).not.toHaveBeenCalled();
  }, 30000);
});
