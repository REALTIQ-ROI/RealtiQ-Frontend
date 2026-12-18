import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ManageKyc from './KycManagement';

const mocks = vi.hoisted(() => ({
  profileId: 'staff-profile-1',
  refreshAdminAccess: vi.fn(),
  staffQueue: vi.fn(),
  staffCase: vi.fn(),
  staffHistory: vi.fn(),
  staffEvidenceContent: vi.fn(),
  claimCase: vi.fn(),
  decideCase: vi.fn(),
  begin: vi.fn(),
  complete: vi.fn(),
  cancel: vi.fn(),
  stepUpErrorCode: vi.fn(),
}));

vi.mock('../../../components/layout/AdminLayout', () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({
  activeProfile: { id: mocks.profileId, kind: 'staff', structure: 'individual' },
  adminAccess: { profileId: mocks.profileId, capabilities: ['verification.read', 'verification.review'], readOnly: false, isInternalAudit: false, staffDepartments: ['trust_safety'] },
  refreshAdminAccess: mocks.refreshAdminAccess,
}) }));
vi.mock('../../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => ({
  begin: mocks.begin,
  complete: mocks.complete,
  cancel: mocks.cancel,
  challenge: null,
  busy: false,
  error: null,
  errorCode: mocks.stepUpErrorCode(),
}) }));
vi.mock('../../../components/auth/StepUpDialog', () => ({ default: ({ onSubmit }: { onSubmit: (code: string) => Promise<boolean> }) => <button type="button" onClick={() => void onSubmit('123456')}>Complete decision step-up</button> }));
vi.mock('../../../services/verificationCaseService', () => ({
  verificationDecisionSources: ['original_document', 'official_registry', 'approved_provider'],
  documentFindingReasons: ['DOCUMENT_UNREADABLE', 'DOCUMENT_EXPIRED', 'DOCUMENT_MISMATCH', 'DOCUMENT_INCOMPLETE', 'DOCUMENT_INVALID', 'DOCUMENT_NOT_CURRENT', 'DOCUMENT_WRONG_TYPE', 'DOCUMENT_NOT_VERIFIABLE', 'DOCUMENT_EXPIRY_REACHED', 'DOCUMENT_EXPIRY_APPROACHING'],
  verificationCaseService: {
    staffQueue: mocks.staffQueue,
    staffCase: mocks.staffCase,
    staffHistory: mocks.staffHistory,
    staffEvidenceContent: mocks.staffEvidenceContent,
    claimCase: mocks.claimCase,
    decideCase: mocks.decideCase,
  },
}));

const queueCase = { id: 'case-1', kind: 'company_buyer', structure: 'company', state: 'under_review', version: 4, profileId: 'profile-1' };
const detail = {
  ...queueCase,
  draftVersion: 2,
  rejectionCodes: [],
  submittedAt: '2026-11-01T10:00:00.000Z',
  reviewedAt: null,
  expiresAt: null,
  snapshot: {
    values: { countryOfResidence: 'Nigeria' },
    people: [],
    applicant: { identityId: 'profile-1', name: 'Applicant Example' },
    identity: {
      route: 'nigerian',
      country: 'NG',
      evidence: [{ purpose: 'nin', evidenceId: 'nin-evidence-1' }],
    },
  },
  requiredChecks: ['evidence.company_registration', 'companyBuyer.scuml'],
  approvalBlockers: [],
};

const chooseCase = async () => {
  await userEvent.click(await screen.findByRole('button', { name: /company buyer/i }));
  await screen.findByRole('heading', { name: 'Applicant information' });
};

describe('ManageKyc current decision contract', () => {
  it('submits only the document findings the reviewer actually checked', async () => {
    const base = { purpose: 'proof_of_address', documentKind: 'utility_bill', version: 1, status: 'not_reviewed', reasonCode: null, message: null, checkedAt: null, expiresAt: null, expiryPassed: false, expiryMessage: null };
    mocks.staffCase.mockResolvedValue({ ...detail, documentReview: [
      { ...base, evidenceId: 'a' }, { ...base, evidenceId: 'b', purpose: 'additional_government_id' }, { ...base, evidenceId: 'c' },
    ] });
    render(<ManageKyc />);
    await chooseCase();
    const groups = screen.getAllByRole('group');
    const first = groups.find((group) => within(group).queryByLabelText('Review outcome'))!;
    const second = groups.filter((group) => within(group).queryByLabelText('Review outcome'))[1];
    fireEvent.change(within(first).getByLabelText('Review outcome'), { target: { value: 'needs_update' } });
    fireEvent.change(within(first).getByLabelText('Reason'), { target: { value: 'DOCUMENT_UNREADABLE' } });
    fireEvent.change(within(first).getByLabelText('Review source'), { target: { value: 'original_document' } });
    fireEvent.change(within(first).getByLabelText('Private review note'), { target: { value: 'Blurred scan' } });
    fireEvent.change(within(second).getByLabelText('Review outcome'), { target: { value: 'passed' } });
    fireEvent.change(within(second).getByLabelText('Review source'), { target: { value: 'approved_provider' } });
    fireEvent.change(within(second).getByLabelText('Private review note'), { target: { value: 'Confirmed' } });
    await userEvent.click(screen.getByRole('button', { name: /Reject after confirming/ }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({ body: {
      expectedVersion: 4, decision: 'rejected', reasonCodes: ['DOCUMENT_UNREADABLE'], documentFindings: [
        { evidenceId: 'a', outcome: 'needs_update', reasonCode: 'DOCUMENT_UNREADABLE', source: 'original_document', reference: 'Blurred scan' },
        { evidenceId: 'b', outcome: 'passed', source: 'approved_provider', reference: 'Confirmed' },
      ],
    } })));
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.profileId = 'staff-profile-1';
    mocks.refreshAdminAccess.mockResolvedValue({ profileId: mocks.profileId, capabilities: ['verification.read', 'verification.review'] });
    mocks.profileId = 'staff-profile-1';
    mocks.refreshAdminAccess.mockResolvedValue({ profileId: mocks.profileId, capabilities: ['verification.read', 'verification.review'] });
    mocks.staffQueue.mockResolvedValue({ cases: [queueCase], nextCursor: null });
    mocks.staffCase.mockResolvedValue(detail);
    mocks.staffHistory.mockResolvedValue({ events: [], nextCursor: null });
    mocks.staffEvidenceContent.mockResolvedValue(new Blob(['protected evidence'], { type: 'application/pdf' }));
    mocks.claimCase.mockResolvedValue({ ...detail, state: 'under_review', version: 5 });
    mocks.begin.mockResolvedValue(true);
    mocks.stepUpErrorCode.mockReturnValue(null);
    mocks.decideCase.mockResolvedValue({ ...detail, state: 'approved', version: 5 });
    mocks.complete.mockImplementation(async () => {
      const action = mocks.begin.mock.calls.at(-1)?.[0];
      return { ok: true, value: await action.execute('decision-challenge', action.body) };
    });
  });

  it('renders safe electronic metadata and binds the entered reference to the returned decision', async () => {
    const electronic = (kind: 'bvn' | 'nin', simulated: boolean) => ({
      checkId: `${kind}-check`, kind, status: 'verified', simulated, completedAt: '2026-12-18T10:30:00Z',
      reviewerAttestationRequired: true, furtherActionRequired: true, actionRequired: 'reviewer_attestation_before_approval',
      acceptedDecision: { field: `electronic.${kind}.${kind}-check`, source: 'approved_provider', referenceFormat: {
        type: 'string', minLength: 1, maxLength: 1000, nonWhitespaceRequired: true, controlCharactersAllowed: false,
      } },
    });
    mocks.staffCase.mockResolvedValue({ ...detail, requiredChecks: ['electronic.bvn.bvn-check', 'electronic.nin.nin-check'],
      electronicChecks: [{ ...electronic('bvn', false), number: 'private-number', dateOfBirth: 'private-birth', mobileNo: 'private-phone', providerDetails: 'private-response' }, electronic('nin', true)] });
    render(<ManageKyc />);
    await userEvent.click(await screen.findByRole('button', { name: /company buyer/i }));
    expect(await screen.findByRole('heading', { name: 'Electronic identity checks' })).toBeInTheDocument();
    expect(screen.getByText('Simulated test result')).toBeInTheDocument();
    expect(screen.getByText('Live result')).toBeInTheDocument();
    expect(screen.getAllByText('Completed')).toHaveLength(2);
    for (const value of ['private-number', 'private-birth', 'private-phone', 'private-response']) expect(screen.queryByText(value)).not.toBeInTheDocument();
    expect(screen.getByText('REALTIQ electronic BVN check bvn-check')).toBeInTheDocument();
    expect(screen.getByText('REALTIQ electronic NIN check nin-check')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /reviewed this BVN electronic result/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /reviewed this NIN simulated test result/i }));
    await userEvent.click(screen.getByRole('button', { name: /Approve KYC/ }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({ body: {
      expectedVersion: 4, decision: 'approved', checks: [
        { field: 'electronic.bvn.bvn-check', source: 'approved_provider', reference: 'REALTIQ electronic BVN check bvn-check' },
        { field: 'electronic.nin.nin-check', source: 'approved_provider', reference: 'REALTIQ electronic NIN check nin-check' },
      ],
    } })));
  }, 15000);

  it('blocks electronic attestation when the result is unavailable', async () => {
    mocks.staffCase.mockResolvedValue({ ...detail, requiredChecks: ['electronic.bvn.check-1'], electronicChecks: [{
      checkId: 'check-1', kind: 'bvn', status: 'unavailable', simulated: false, completedAt: null,
      reviewerAttestationRequired: false, furtherActionRequired: true, actionRequired: 'resolve_electronic_identity_check', acceptedDecision: null,
    } ] });
    render(<ManageKyc />);
    await userEvent.click(await screen.findByRole('button', { name: /company buyer/i }));
    expect(await screen.findByText(/This electronic check needs resolution/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /reviewed this BVN/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve KYC/ })).toBeDisabled();
  });

  it('uses fixed source choices, optional actual expiry, and server-required SCUML applicability in the bound decision body', async () => {
    render(<ManageKyc />);
    await chooseCase();
    const sourceSelects = screen.getAllByLabelText(/^Decision source for /);
    expect(sourceSelects).toHaveLength(2);
    expect(within(sourceSelects[0]).queryByRole('option', { name: 'original document' })).not.toBeInTheDocument();
    expect(within(sourceSelects[0]).getByRole('option', { name: 'Official registry' })).toBeInTheDocument();
    expect(within(sourceSelects[0]).getByRole('option', { name: 'Approved provider' })).toBeInTheDocument();
    await userEvent.selectOptions(sourceSelects[0], 'official_registry');
    await userEvent.type(screen.getAllByLabelText(/Reference used for this decision/)[0], 'registration-evidence-ref');

    await userEvent.click(screen.getByText(/Additional applicant and case checks/));
    await userEvent.selectOptions(sourceSelects[1], 'original_document');
    await userEvent.type(screen.getAllByLabelText(/Reference used for this decision/)[1], 'scuml-certificate-ref');
    await userEvent.selectOptions(screen.getByLabelText('SCUML certificate requirement'), 'required');
    expect(screen.getByText(/Enter a reference for either answer/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Approve KYC/ }));
    const expectedBody = {
      expectedVersion: 4,
      decision: 'approved',
      checks: [
        { field: 'evidence.company_registration', source: 'official_registry', reference: 'registration-evidence-ref' },
        { field: 'companyBuyer.scuml', source: 'original_document', reference: 'scuml-certificate-ref', applicability: 'required' },
      ],
    };
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/admin/verification-cases/case-1/decision', body: expectedBody,
    })));
    await userEvent.click(screen.getByRole('button', { name: 'Complete decision step-up' }));
    await waitFor(() => expect(mocks.decideCase).toHaveBeenCalledWith('case-1', expectedBody, 'decision-challenge'));
  }, 15000);

  it('explains the backend expiry-required response without offering a non-expiring field', async () => {
    mocks.complete.mockResolvedValue({ ok: false, error: 'Expiry is required. (REVIEW_VERIFICATION_EXPIRY_REQUIRED)' });
    mocks.staffCase.mockResolvedValue({ ...detail, requiredChecks: ['evidence.nin'] });
    render(<ManageKyc />);
    await chooseCase();
    expect(screen.getByLabelText(/Document expiry date/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/non-expiring/i)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/^Decision source for /), 'original_document');
    await userEvent.type(screen.getByLabelText(/Reference used for this decision/), 'nin-evidence-ref');
    await userEvent.click(screen.getByRole('button', { name: /Approve KYC/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Complete decision step-up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This document must have a future expiry date.');
  });

  it('shows applicant details and linked uploaded evidence in a readable form instead of raw JSON', async () => {
    render(<ManageKyc />);
    await chooseCase();

    expect(screen.getByRole('heading', { name: 'Applicant Example' })).toBeInTheDocument();
    expect(screen.getByText('Submitted country of residence')).toBeInTheDocument();
    expect(screen.getByText('Nigeria')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Private evidence' })).toHaveLength(2);
    expect(screen.getByText('National identity number (NIN)')).toBeInTheDocument();
    expect(screen.queryByText('Authorized case snapshot')).not.toBeInTheDocument();
    expect(screen.queryByText(/"countryOfResidence"/)).not.toBeInTheDocument();
  });

  it('opens case-linked evidence through the protected staff evidence route', async () => {
    const createObjectURL = vi.fn(() => 'blob:protected-case-file');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    render(<ManageKyc />);
    await chooseCase();

    await userEvent.click(screen.getAllByRole('button', { name: /View .* document/ })[0]);

    await waitFor(() => expect(mocks.staffEvidenceContent).toHaveBeenCalledWith('case-1', 'nin-evidence-1'));
    expect(await screen.findByRole('dialog', { name: 'Protected case evidence' })).toBeInTheDocument();
    expect(screen.getByText('This file is available only to authorised reviewers.')).toBeInTheDocument();
  });

  it('refreshes obsolete applicant-only checks and uses only the latest requiredChecks for approval', async () => {
    const staleDetail = {
      ...detail,
      requiredChecks: [
        'countryOfResidence',
        'applicant.identity_route',
        'applicant.country_of_residence',
        'evidence.nin-evidence-1',
      ],
    };
    const latestDetail = { ...detail, requiredChecks: ['evidence.nin-evidence-1'] };
    mocks.staffCase.mockResolvedValueOnce(staleDetail).mockResolvedValueOnce(latestDetail).mockResolvedValue(latestDetail);
    render(<ManageKyc />);
    await chooseCase();

    expect(screen.getByRole('heading', { name: 'Document checks' })).toBeInTheDocument();
    expect(screen.getByText('1 document')).toBeInTheDocument();
    expect(mocks.staffCase).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText('Decision source for countryOfResidence')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Decision source for applicant.identity_route')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Decision source for applicant.country_of_residence')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/^Decision source for /), 'original_document');
    await userEvent.type(screen.getByLabelText(/Reference used for this decision/), 'nin-evidence-reference');

    await userEvent.click(screen.getByRole('button', { name: /Approve KYC/ }));
    const expectedBody = {
      expectedVersion: 4,
      decision: 'approved',
      checks: [{ field: 'evidence.nin-evidence-1', source: 'original_document', reference: 'nin-evidence-reference' }],
    };
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/admin/verification-cases/case-1/decision', body: expectedBody,
    })));
    await userEvent.click(screen.getByRole('button', { name: 'Complete decision step-up' }));
    await waitFor(() => expect(mocks.decideCase).toHaveBeenCalledWith('case-1', expectedBody, 'decision-challenge'));
  });

  it('blocks approval and reports a contract mismatch if refreshed detail still returns removed applicant-only checks', async () => {
    mocks.staffCase.mockResolvedValue({
      ...detail,
      requiredChecks: [
        'countryOfResidence',
        'applicant.identity_route',
        'applicant.country_of_residence',
        'evidence.nin-evidence-1',
      ],
    });
    render(<ManageKyc />);
    await chooseCase();

    expect(mocks.staffCase).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('alert')).toHaveTextContent(/checks that reviewers should not be asked to complete/);
    expect(screen.queryByLabelText('Decision source for countryOfResidence')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Decision source for applicant.identity_route')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Decision source for applicant.country_of_residence')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve KYC/ })).toBeDisabled();
    expect(mocks.begin).not.toHaveBeenCalled();
  });

  it('shows the reviewer checklist only after a successful claim is confirmed by case detail', async () => {
    const submitted = { ...detail, state: 'submitted' };
    const claimed = { ...detail, state: 'under_review', version: 5 };
    mocks.staffCase.mockResolvedValueOnce(submitted).mockResolvedValue(claimed);
    render(<ManageKyc />);
    await chooseCase();

    expect(screen.queryByText('Reviewer checklist')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve KYC/ })).not.toBeInTheDocument();
    expect(screen.getByText('Start the review before completing checks')).toBeInTheDocument();
    const claimButton = screen.getByRole('button', { name: 'Claim case to begin review' });
    expect(claimButton).toBeEnabled();
    await userEvent.click(claimButton);

    expect(mocks.begin).not.toHaveBeenCalled();
    expect(mocks.claimCase).toHaveBeenCalledWith('case-1', { expectedVersion: 4 });
    expect(await screen.findByRole('heading', { name: 'Review submitted documents' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve KYC/ })).toBeDisabled();
  });

  it('explains when a document expiry entered by the reviewer is no longer in the future', async () => {
    mocks.staffCase.mockResolvedValue({ ...detail, requiredChecks: ['evidence.nin-evidence-1'] });
    render(<ManageKyc />);
    await chooseCase();
    await userEvent.selectOptions(screen.getByLabelText(/^Decision source for /), 'original_document');
    await userEvent.type(screen.getByLabelText(/Reference used for this decision/), 'nin-reference');
    fireEvent.change(screen.getByLabelText(/Document expiry date/), { target: { value: '2000-01-01T12:12' } });

    expect(screen.getByRole('button', { name: /Approve KYC/ })).toBeDisabled();
    expect(screen.getByText(/Enter a future expiry date from the document/)).toBeInTheDocument();
  });

  it('clears private case details and ignores a late response after the active staff profile changes', async () => {
    let resolveDetail: ((value: typeof detail) => void) | undefined;
    mocks.staffCase.mockImplementationOnce(() => new Promise((resolve) => { resolveDetail = resolve; }));
    const view = render(<ManageKyc />);
    const caseButton = await screen.findByRole('button', { name: /company buyer/i });
    await userEvent.click(caseButton);
    await waitFor(() => expect(mocks.staffCase).toHaveBeenCalledWith('case-1'));

    mocks.profileId = 'staff-profile-2';
    view.rerender(<ManageKyc />);
    expect(await screen.findByRole('heading', { name: 'Select a verification case' })).toBeInTheDocument();

    resolveDetail?.(detail);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Applicant information' })).not.toBeInTheDocument());
  });
});
