import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../../lib/axios';
import { adminPolicyRegistry, retentionPeriodFields } from '../../../services/adminPolicyRegistry';
import { createEmptyFeeSchedule, feeProductFor, serializeFeeScheduleDraft } from '../../../services/feeScheduleCatalog';
import AdminPolicies, { RetiredProfileSeatsPolicy } from './AdminPolicies';

const mocks = vi.hoisted(() => ({
  useAuth: vi.fn(),
  begin: vi.fn(),
  complete: vi.fn(),
  cancel: vi.fn(),
  clearError: vi.fn(),
  getError: vi.fn(),
  getErrorCode: vi.fn(),
  getPolicy: vi.fn(),
  getHistory: vi.fn(),
  prepareRevision: vi.fn(),
  decideRevision: vi.fn(),
  getGazetteerStates: vi.fn(),
  gazetteerStatus: vi.fn(),
  gazetteerNigeriaBaseline: vi.fn(),
  gazetteerRevisions: vi.fn(),
  gazetteerPrepare: vi.fn(),
  gazetteerEntries: vi.fn(),
  gazetteerDecision: vi.fn(),
}));

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: mocks.useAuth }));
vi.mock('../../../utils/appDialog', () => ({ confirmAction: vi.fn().mockResolvedValue(true) }));
vi.mock('../../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => ({
  begin: mocks.begin, complete: mocks.complete, cancel: mocks.cancel, clearError: mocks.clearError,
  getError: mocks.getError, challenge: null, busy: false, error: null, errorCode: mocks.getErrorCode(),
}) }));
vi.mock('../../../components/layout/AdminLayout', () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../../../components/auth/StepUpDialog', () => ({ default: ({ onSubmit, error }: { onSubmit: (code: string) => Promise<boolean>; error?: string | null }) => <>
  {error ? <p role="alert">{error}</p> : null}<button type="button" onClick={() => void onSubmit('123456')}>Complete mock step-up</button>
</> }));
vi.mock('../../../services/adminPolicyService', () => ({
  adminPolicyService: {
    getPolicy: mocks.getPolicy,
    getHistory: mocks.getHistory,
    prepareRevision: mocks.prepareRevision,
    decideRevision: mocks.decideRevision,
  },
}));
vi.mock('../../../services/adminGazetteerService', () => ({
  adminGazetteerService: {
    getStates: mocks.getGazetteerStates,
    getStatus: mocks.gazetteerStatus,
    getNigeriaBaseline: mocks.gazetteerNigeriaBaseline,
    getRevisions: mocks.gazetteerRevisions,
    prepareRevision: mocks.gazetteerPrepare,
    addEntries: mocks.gazetteerEntries,
    decideRevision: mocks.gazetteerDecision,
  },
}));
const currentPolicy = (key: string, revision = 0, state = 'unconfigured', value: unknown = null) => ({
  policy: { key, state, revision, value },
});

const identityValue = {
  verificationTtlSeconds: 7200, resetTtlSeconds: 1800, cooldownSeconds: 300, deliveryAttempts: 2, retrySeconds: [60, 300],
};

const effectiveRetentionPeriods = [
  { key: 'accountRetentionDays', environmentVariable: 'PRIVACY_ACCOUNT_RETENTION_DAYS', unit: 'days' as const, value: 1200, source: 'database' as const, environmentDefault: 1800 },
  { key: 'inactiveAccountRetentionDays', environmentVariable: 'PRIVACY_INACTIVE_ACCOUNT_RETENTION_DAYS', unit: 'days' as const, value: 365, source: 'environment' as const, environmentDefault: 365 },
  { key: 'kycRetentionDays', environmentVariable: 'PRIVACY_KYC_RETENTION_DAYS', unit: 'days' as const, value: 2555, source: 'environment' as const, environmentDefault: 2555 },
  { key: 'financialRecordRetentionDays', environmentVariable: 'PRIVACY_FINANCIAL_RECORD_RETENTION_DAYS', unit: 'days' as const, value: 2555, source: 'database' as const, environmentDefault: 2555 },
  { key: 'transactionRetentionDays', environmentVariable: 'PRIVACY_TRANSACTION_RETENTION_DAYS', unit: 'days' as const, value: 2555, source: 'environment' as const, environmentDefault: 2555 },
  { key: 'auditLogRetentionDays', environmentVariable: 'PRIVACY_AUDIT_LOG_RETENTION_DAYS', unit: 'days' as const, value: 3650, source: 'environment' as const, environmentDefault: 3650 },
  { key: 'supportRecordRetentionDays', environmentVariable: 'PRIVACY_SUPPORT_RECORD_RETENTION_DAYS', unit: 'days' as const, value: 730, source: 'environment' as const, environmentDefault: 730 },
  { key: 'notificationRetentionDays', environmentVariable: 'PRIVACY_NOTIFICATION_RETENTION_DAYS', unit: 'days' as const, value: 365, source: 'environment' as const, environmentDefault: 365 },
];

const openPolicy = async (key: string, label?: string) => {
  const found = await screen.findAllByRole('button', { name: /View and edit policy/ });
  const metadata = adminPolicyRegistry.find((item) => item.key === key);
  const card = found.find((button) => button.closest('li')?.textContent?.includes(label ?? metadata?.label ?? key));
  if (!card) throw new Error(`Policy ${key} was not listed`);
  await waitFor(() => expect(card).toBeEnabled());
  await userEvent.click(card);
};

const useCompliancePolicyAccess = () => mocks.useAuth.mockReturnValue({
  user: { _id: 'compliance-admin', name: 'Compliance Admin', role: 'admin' },
  activeProfile: { id: 'compliance-profile' }, token: 'token',
  adminAccess: { isExecutive: false, isInternalAudit: false, readOnly: false, staffDepartments: ['compliance_data_protection'], effectiveDepartments: ['compliance_data_protection'], capabilities: ['policies.read', 'policies.manage'] },
});

const stateOptions = () => ({
  bands: [
    { value: 1, key: 'digitised_registry', label: 'Digitised registry' },
    { value: 2, key: 'officers_based_in_state', label: 'Officers based in the state' },
    { value: 3, key: 'travel_required', label: 'Travel required' },
  ],
  travelCostModes: [
    { value: 'none', label: 'No travel charge' },
    { value: 'flat', label: 'Set travel amount' },
    { value: 'at_cost', label: 'Confirm travel amount before payment' },
  ],
});

const unconfiguredGazetteer = () => ({
  state: 'unconfigured', approved: false, revision: 0, expectedCount: 37, actualCount: 0,
  reasonCode: 'STATE_LIST_UNCONFIGURED', states: [], policyOptions: stateOptions(),
});

const readyGazetteer = () => ({
  state: 'ready', approved: true, revision: 4, expectedCount: 37, actualCount: 37, reasonCode: null,
  states: Array.from({ length: 37 }, (_, index) => ({ stateId: (index + 1).toString(16).padStart(24, '0'), name: `State ${String(index + 1).padStart(2, '0')}` })),
  policyOptions: stateOptions(),
});

describe('AdminPolicies', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useAuth.mockReturnValue({
      user: { _id: 'admin-current', name: 'Admin', role: 'admin' },
      activeProfile: { id: 'staff-profile' }, token: 'token',
      adminAccess: { isExecutive: true, isInternalAudit: false, readOnly: false, staffDepartments: ['executive'], effectiveDepartments: ['executive', 'compliance_data_protection'], capabilities: ['policies.read', 'policies.manage', 'policies.approve'] },
    });
    mocks.getPolicy.mockImplementation(async (key: string) => currentPolicy(key));
    mocks.getHistory.mockResolvedValue({ revisions: [], nextCursor: null });
    mocks.getGazetteerStates.mockResolvedValue(unconfiguredGazetteer());
    mocks.gazetteerStatus.mockResolvedValue({ state: 'unconfigured', revision: 0, activeDataset: null });
    mocks.gazetteerNigeriaBaseline.mockResolvedValue({
      state: 'candidate', approved: false, sourceKind: 'official_dataset', sourceReference: 'Complete Nigeria location candidate source.',
      sourceAttribution: { dataset: 'Nigeria location candidate', datasetDate: '2026-06-01', datasetUrl: 'https://example.test/dataset', license: 'CC BY 4.0', lineage: 'Source lineage', constitutionalReference: 'Constitution First Schedule', classificationNote: 'FCT Area Councils use the existing LGA selector level.' },
      expectedCounts: { states: 37, constitutionalLocalGovernmentAreas: 768, fctAreaCouncils: 6, lgaSelectorEntries: 774, totalEntries: 811 },
      actualCounts: { states: 0, constitutionalLocalGovernmentAreas: 0, fctAreaCouncils: 0, lgaSelectorEntries: 0, totalEntries: 0 }, entries: [],
    });
    mocks.gazetteerRevisions.mockResolvedValue({ revisions: [], nextCursor: null, current: { state: 'unconfigured', revision: 0, activeDataset: null } });
    mocks.gazetteerPrepare.mockResolvedValue({ revision: { id: 'gazetteer-revision', state: 'draft', rowCount: 0 } });
    mocks.gazetteerEntries.mockResolvedValue({ revisionId: 'gazetteer-revision', added: 37, idempotent: false, rowCount: 37 });
    mocks.gazetteerDecision.mockResolvedValue({ revision: { id: 'gazetteer-revision', state: 'approved', rowCount: 37 } });
    mocks.begin.mockResolvedValue(true);
    mocks.getError.mockReturnValue(null);
    mocks.getErrorCode.mockReturnValue(null);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('lists every registered policy grouped by category and loads current state from the API', async () => {
    expect(adminPolicyRegistry.some(({ key }) => String(key) === 'profile_seats')).toBe(false);
    expect(adminPolicyRegistry.some(({ key }) => key === 'profile_billing_catalogue')).toBe(true);
    expect(adminPolicyRegistry.some(({ key }) => key === 'revenue_tax')).toBe(true);
    render(<AdminPolicies />);
    expect(await screen.findByRole('heading', { name: 'Identity and profiles' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Notifications and delivery' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Verification, trust, and credentials' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Private files and custody' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Search and discovery' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Plans and payouts' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Listings and data' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Revenue and payments' })).toBeInTheDocument();
    await waitFor(() => expect(mocks.getPolicy).toHaveBeenCalledTimes(adminPolicyRegistry.length));
    expect(mocks.getPolicy).not.toHaveBeenCalledWith('profile_seats');
    for (const item of adminPolicyRegistry) expect(screen.getByText(item.key)).toBeInTheDocument();
    expect(adminPolicyRegistry.length).toBeGreaterThan(0);
    expect(screen.getAllByText('unconfigured')).toHaveLength(adminPolicyRegistry.length);
  }, 15000);

  it('shows a retired-policy message for stale profile_seats links without fetching a policy or history', () => {
    render(<MemoryRouter><RetiredProfileSeatsPolicy /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'This policy is no longer available' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return to policy list' })).toHaveAttribute('href', '/dashboard/admin/policies');
    expect(mocks.getPolicy).not.toHaveBeenCalled();
    expect(mocks.getHistory).not.toHaveBeenCalled();
    expect(mocks.prepareRevision).not.toHaveBeenCalled();
    expect(mocks.decideRevision).not.toHaveBeenCalled();
  });

  it('renders named, blank schema fields for an unconfigured policy without supplying guessed defaults', async () => {
    render(<AdminPolicies />);
    await openPolicy('identity_email', 'Identity email');
    expect(await screen.findByText('No approved value is configured. No default values are supplied here.')).toBeInTheDocument();
    expect(screen.getByLabelText('Verification TTL (seconds)')).toHaveValue(null);
    expect(screen.getByLabelText('Reset TTL (seconds)')).toHaveValue(null);
    expect(screen.getByLabelText('Cooldown (seconds)')).toHaveValue(null);
    expect(screen.getByLabelText('Delivery attempts')).toHaveValue(null);
    expect(screen.queryByLabelText(/JSON/i)).not.toBeInTheDocument();
    expect(mocks.getHistory).toHaveBeenCalledWith('identity_email', { limit: 25 });
  });

  it('offers product-specific payer choices and binds the complete schedule to the exact step-up request', async () => {
    const expectedDraft = createEmptyFeeSchedule();
    const expectedEntries = expectedDraft.entries as Array<Record<string, unknown>>;
    for (const entry of expectedEntries) {
      const product = feeProductFor(entry.code)!;
      if (product.payerRules.length > 1) entry.payerRule = product.payerRules[0];
    }
    const assign = (code: string, payer: string, mode?: string) => {
      const entry = expectedEntries.find((candidate) => candidate.code === code && (mode === undefined || candidate.mode === mode));
      if (entry) entry.payerRule = payer;
    };
    assign('FP-05', 'agency');
    assign('FP-06', 'buyer', 'standard');
    assign('FP-06', 'seller', 'protected');
    assign('FP-14', 'seller');
    assign('FP-15', 'agency');
    assign('FP-17', 'investor');
    const expectedValue = serializeFeeScheduleDraft(expectedDraft).value;
    if (!expectedValue || Array.isArray(expectedValue) || typeof expectedValue !== 'object') throw new Error('Test fee schedule should be valid.');
    const revision = { id: 'fee-rev-1', key: 'fee_schedule', basedOnRevision: 0, value: expectedValue, reason: 'Sandbox fee schedule test', state: 'approved', preparedBy: 'admin-current', preparedProfile: 'staff-profile', approvedBy: 'admin-current', approvedAt: '2026-12-05T10:00:00.000Z', createdAt: '2026-12-05T10:00:00.000Z' };
    mocks.prepareRevision.mockResolvedValue(revision);
    mocks.complete.mockImplementation(async () => {
      const action = mocks.begin.mock.calls.at(-1)?.[0];
      if (!action) throw new Error('Expected the fee schedule step-up action.');
      return { ok: true, value: await action.execute('fee-schedule-challenge', action.body) };
    });
    render(<AdminPolicies />);
    await openPolicy('fee_schedule', 'Fee schedule');
    const editor = screen.getByRole('region', { name: 'Fee schedule' });
    await within(editor).findByLabelText('Fee product row 1');

    const advancedPayer = within(editor).getByLabelText('FP-05 payer rule') as HTMLSelectElement;
    expect([...advancedPayer.options].map((option) => option.value)).toEqual(['', 'developer', 'agency']);
    fireEvent.change(advancedPayer, { target: { value: 'agency' } });
    const transactionPayers = within(editor).getAllByLabelText('FP-06 payer rule') as HTMLSelectElement[];
    expect([...transactionPayers[0].options].map((option) => option.value)).toEqual(['', 'buyer', 'seller', 'split']);
    fireEvent.change(transactionPayers[0], { target: { value: 'buyer' } });
    fireEvent.change(transactionPayers[1], { target: { value: 'seller' } });
    fireEvent.change(within(editor).getByLabelText('FP-14 payer rule'), { target: { value: 'seller' } });
    fireEvent.change(within(editor).getByLabelText('FP-15 payer rule'), { target: { value: 'agency' } });
    fireEvent.change(within(editor).getByLabelText('FP-17 payer rule'), { target: { value: 'investor' } });
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Sandbox fee schedule test');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy change' }));

    const expectedBody = { value: expectedValue, reason: 'Sandbox fee schedule test', expectedRevision: 0 };
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/admin/policies/fee_schedule/revisions', body: expectedBody,
    })));
    await userEvent.click(screen.getByRole('button', { name: 'Complete mock step-up' }));
    await waitFor(() => expect(mocks.prepareRevision).toHaveBeenCalledWith('fee_schedule', expectedBody, 'fee-schedule-challenge'));
  }, 15000);

  it('shows saved fee amounts as normal currency values with clear input guidance', async () => {
    const savedSchedule = { entries: [{
      code: 'FP-01', name: 'Developer plans', stream: 3, route: 'paystack', enabled: true,
      payerRule: 'developer', basis: 'flat', mode: null, vatTreatment: 'taxable',
      effectiveFrom: '2026-12-05T00:00:00.000Z',
      currencies: [{ currency: 'NGN', amountMinor: 10000, ratePercent: null, unitAmountMinor: null, bands: [], minimumMinor: null, maximumMinor: null }],
    }] };
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'fee_schedule'
      ? currentPolicy(key, 2, 'configured', savedSchedule)
      : currentPolicy(key));

    render(<AdminPolicies />);
    await openPolicy('fee_schedule', 'Fee schedule');
    expect(await screen.findByLabelText('FP-01 NGN flat amount')).toHaveValue(100);
    expect(screen.getAllByText('Enter a whole naira amount.')).toHaveLength(3);
    expect(screen.getByLabelText('Fee schedule current values')).toHaveTextContent('100');
    expect(screen.queryByText(/minor units/i)).not.toBeInTheDocument();
  });

  it('blocks title pricing until the full approved location dataset has all 37 states', async () => {
    render(<AdminPolicies />);
    await openPolicy('title_verification_state_bands', 'Title-verification state bands');
    const policy = screen.getByRole('region', { name: 'Title-verification state bands' });
    expect(await within(policy).findByText(/approved Nigeria location dataset is not set up/i)).toBeInTheDocument();
    expect(within(policy).getByRole('button', { name: 'Review Nigeria location dataset' })).toBeInTheDocument();
    expect(within(policy).queryAllByRole('combobox').filter((element) => element.tagName === 'INPUT')).toHaveLength(0);
    expect(within(policy).getByRole('button', { name: 'Submit policy change' })).toBeDisabled();
    expect(mocks.getGazetteerStates).toHaveBeenCalled();
  });

  it('presents one Nigeria location dataset workflow instead of a separate state-list setup', async () => {
    render(<AdminPolicies />);
    expect(screen.queryByText('State list for title-verification costs')).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Review Nigeria location dataset' }));
    expect(await screen.findByRole('heading', { name: 'Nigeria location dataset' })).toBeInTheDocument();
    await waitFor(() => expect(mocks.gazetteerNigeriaBaseline).toHaveBeenCalled());
    expect(screen.getByText(/Nigeria location candidate/)).toBeInTheDocument();
    expect(screen.getByText('The candidate does not contain all 811 entries.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload batch 1 of 9' })).not.toBeInTheDocument();
  });

  it('builds one immutable state row per approved state without showing or asking for IDs', async () => {
    mocks.getGazetteerStates.mockResolvedValue(readyGazetteer());
    render(<AdminPolicies />);
    await openPolicy('title_verification_state_bands', 'Title-verification state bands');
    const policy = screen.getByRole('region', { name: 'Title-verification state bands' });
    const table = await within(policy).findByRole('region', { name: 'State pricing table' });
    expect(table.querySelectorAll('article')).toHaveLength(37);
    expect(within(policy).getByLabelText('Effective from')).toHaveAttribute('type', 'datetime-local');
    expect(within(table).getByText('State 01', { selector: 'summary span' })).toBeInTheDocument();
    expect(within(table).queryByText('000000000000000000000001')).not.toBeInTheDocument();
    const bandSelectors = within(table).getAllByLabelText(/State \d+ band/) as HTMLSelectElement[];
    expect(bandSelectors).toHaveLength(1);
    expect(bandSelectors.every((selector) => selector.value === '')).toBe(true);
    expect([...bandSelectors[0].options].map((option) => option.textContent)).toEqual([
      'Choose',
      '1 — Digitised registry',
      '2 — Officers based in the state',
      '3 — Travel required',
    ]);
  }, 60000);

  it('uses the returned travel choices and shows only fields allowed by the selected mode', async () => {
    mocks.getGazetteerStates.mockResolvedValue(readyGazetteer());
    render(<AdminPolicies />);
    await openPolicy('title_verification_state_bands', 'Title-verification state bands');
    const policy = screen.getByRole('region', { name: 'Title-verification state bands' });
    const mode = await within(policy).findByLabelText('State 01 travel cost mode');
    expect([...((mode as HTMLSelectElement).options)].map((option) => option.value)).toEqual(['', 'none', 'flat', 'at_cost']);
    expect([...((mode as HTMLSelectElement).options)].map((option) => option.textContent)).toEqual([
      'Choose', 'No travel charge', 'Set travel amount', 'Confirm travel amount before payment',
    ]);
    fireEvent.change(mode, { target: { value: 'none' } });
    expect(within(policy).queryByLabelText('State 01 travel amount in whole naira')).not.toBeInTheDocument();
    expect(within(policy).queryByLabelText('State 01 travel reference')).not.toBeInTheDocument();
    fireEvent.change(within(policy).getByLabelText('State 01 travel cost mode'), { target: { value: 'at_cost' } });
    expect(within(policy).getByText(/quote cannot be paid until the actual travel amount is known/i)).toBeInTheDocument();
    expect(within(policy).queryByLabelText('State 01 travel amount in whole naira')).not.toBeInTheDocument();
    expect(within(policy).getByLabelText('State 01 travel reference')).toBeInTheDocument();
    fireEvent.change(within(policy).getByLabelText('State 01 travel cost mode'), { target: { value: 'flat' } });
    expect(within(policy).getByLabelText('State 01 travel amount in whole naira')).toBeInTheDocument();
    expect(within(policy).getByLabelText('State 01 travel reference')).toBeInTheDocument();
  }, 60000);

  it('copies entered values only to the selected states and preserves each state choice', async () => {
    mocks.getGazetteerStates.mockResolvedValue(readyGazetteer());
    render(<AdminPolicies />);
    await openPolicy('title_verification_state_bands', 'Title-verification state bands');
    const policy = screen.getByRole('region', { name: 'Title-verification state bands' });
    const table = await within(policy).findByRole('region', { name: 'State pricing table' });
    await userEvent.selectOptions(within(table).getByLabelText('State 01 band'), '2');
    await userEvent.type(within(table).getByLabelText('State 01 registry search cost in whole naira'), '1500');
    await userEvent.type(within(table).getByLabelText('State 01 registry reference'), 'Finance approved reference');
    await userEvent.selectOptions(within(table).getByLabelText('State 01 travel cost mode'), 'none');
    await userEvent.selectOptions(within(table).getByLabelText('Copy values from'), '000000000000000000000001');
    await userEvent.click(within(table).getByLabelText('Select State 02 to receive copied values'));
    await userEvent.click(within(table).getByLabelText('Select State 03 to receive copied values'));
    await userEvent.click(within(table).getByRole('button', { name: 'Copy values to 2 selected states' }));

    await userEvent.click(within(table).getByText('State 02', { selector: 'summary span' }));
    await userEvent.click(within(table).getByText('State 03', { selector: 'summary span' }));

    expect(within(table).getByLabelText('State 02 band')).toHaveValue('2');
    expect(within(table).getByLabelText('State 02 registry search cost in whole naira')).toHaveValue(1500);
    expect(within(table).getByLabelText('State 03 registry reference')).toHaveValue('Finance approved reference');
    expect(within(table).getByLabelText('State 02 travel cost mode')).toHaveValue('none');
    expect(within(table).queryByText('000000000000000000000002')).not.toBeInTheDocument();
    fireEvent.change(within(table).getByLabelText('Find a state'), { target: { value: 'State 02' } });
    expect(table.querySelectorAll('article')).toHaveLength(1);
    fireEvent.change(within(table).getByLabelText('Find a state'), { target: { value: '' } });
    expect(table.querySelectorAll('article')).toHaveLength(37);
    expect(within(table).getByLabelText('State 03 registry reference')).toHaveValue('Finance approved reference');

  }, 60000);

  it('shows the current company schema and separately explains deferred expiry reminders', async () => {
    render(<AdminPolicies />);
    await waitFor(() => expect(mocks.getPolicy).toHaveBeenCalledTimes(adminPolicyRegistry.length));
    expect(screen.getAllByRole('heading', { name: 'Evidence upload policy' })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'Accepted international identity documents' })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Accepted international identity documents' }).closest('li')).toHaveTextContent('Compliance Data Protection');

    await openPolicy('private_evidence', 'Evidence upload policy');
    const evidenceEditor = screen.getByRole('region', { name: 'Evidence upload policy' });
    expect(await within(evidenceEditor).findByText(/This setting has not been set up yet/)).toBeInTheDocument();
    expect(within(evidenceEditor).getByLabelText('Maximum file size (bytes)')).toHaveValue(null);
    expect(within(evidenceEditor).getAllByRole('spinbutton')).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Back to settings' }));
    await openPolicy('company_verification', 'Accepted international identity documents');
    const identityEditor = screen.getByRole('region', { name: 'Accepted international identity documents' });
    expect(await within(identityEditor).findByText(/International identity document choices have not been set up yet/)).toBeInTheDocument();
    expect(within(identityEditor).queryByLabelText('Legal policy reference')).not.toBeInTheDocument();
    expect(within(identityEditor).queryByLabelText('Manual review sources item 1')).not.toBeInTheDocument();
    expect(within(identityEditor).queryByLabelText('Non-expiring evidence purposes item 1')).not.toBeInTheDocument();
    expect(within(identityEditor).queryByLabelText('Corporate buyer SCUML policy')).not.toBeInTheDocument();
    expect(within(identityEditor).queryByLabelText('Reminder interval (days)')).not.toBeInTheDocument();
    await userEvent.click(within(identityEditor).getByLabelText('Add Accepted documents item'));
    expect(within(identityEditor).getByLabelText('Accepted documents item 1 Country code')).toHaveValue('');

    await userEvent.click(screen.getByRole('button', { name: 'Back to settings' }));
    await openPolicy('verification_expiry_reminders', 'Verification expiry reminders');
    const reminderEditor = screen.getByRole('region', { name: 'Verification expiry reminders' });
    expect(await within(reminderEditor).findByText(/Expiry reminders are not available/)).toBeInTheDocument();
    expect(within(reminderEditor).getByLabelText('Reminder lead time (days)')).toHaveValue(null);
  });

  it('uses a date picker for approved-until and serializes the selected day as an ISO timestamp', async () => {
    useCompliancePolicyAccess();
    const value = {
      legalPolicyReference: 'PARTNER-CREDENTIAL-POLICY-1',
      approvedUntil: '2026-12-01T16:30:00.000Z',
      requirements: [],
    };
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'partner_credential_requirements'
      ? currentPolicy(key, 2, 'configured', value)
      : currentPolicy(key));
    render(<AdminPolicies />);
    await openPolicy('partner_credential_requirements', 'Partner credential requirements');

    const editor = screen.getByRole('region', { name: 'Partner credential requirements' });
    const approvedUntil = await within(editor).findByLabelText('Approved until');
    expect(approvedUntil).toHaveAttribute('type', 'date');
    expect(approvedUntil).toHaveValue('2026-12-01');
    fireEvent.change(approvedUntil, { target: { value: '2027-01-15' } });
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Update credential approval expiry');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));

    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      path: '/api/admin/policies/partner_credential_requirements/revisions',
      body: {
        value: { ...value, approvedUntil: '2027-01-15T00:00:00.000Z' },
        reason: 'Update credential approval expiry',
        expectedRevision: 2,
      },
    })));
  });

  it('replaces a stalled-policy error with a retryable state instead of leaving the card loading', async () => {
    let expiryRequest = 0;
    mocks.getPolicy.mockImplementation(async (key: string) => {
      if (key === 'verification_expiry_reminders' && expiryRequest++ === 0) {
        throw new ApiRequestError('The request timed out. Check the latest server status before retrying; the request may have been processed.');
      }
      return currentPolicy(key);
    });
    render(<AdminPolicies />);
    const card = screen.getByText('verification_expiry_reminders').closest('li');
    expect(card).not.toBeNull();
    expect(await within(card as HTMLElement).findByRole('alert')).toHaveTextContent('The request timed out.');
    expect(within(card as HTMLElement).queryByText('Loading current policy…')).not.toBeInTheDocument();
    await userEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(within(card as HTMLElement).getByText('Approved revision:').parentElement).toHaveTextContent('0'));
  });

  it('uses the configured evidence upload limit and submits only its supported value', async () => {
    const value = { maxBytes: 10485760 };
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'private_evidence'
      ? currentPolicy(key, 3, 'configured', value)
      : currentPolicy(key));
    const revision = {
      id: 'evidence-approved-4', key: 'private_evidence', basedOnRevision: 3, value,
      reason: 'Set the approved upload size limit', state: 'approved', preparedBy: 'admin-current',
      preparedProfile: 'staff-profile', approvedBy: 'admin-current', approvedAt: '2026-10-30T12:00:00.000Z',
      createdAt: '2026-10-30T12:00:00.000Z',
    };
    mocks.prepareRevision.mockResolvedValue(revision);
    mocks.complete.mockImplementation(async () => {
      const action = mocks.begin.mock.calls.at(-1)?.[0];
      return { ok: true, value: await action.execute('fresh-evidence-challenge', action.body) };
    });
    render(<AdminPolicies />);
    await openPolicy('private_evidence', 'Evidence upload policy');
    const editor = screen.getByRole('region', { name: 'Evidence upload policy' });
    expect(await within(editor).findByLabelText('Maximum file size (bytes)')).toHaveValue(10485760);
    expect(within(editor).getAllByRole('spinbutton')).toHaveLength(1);
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Set the approved upload size limit');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));

    const expectedBody = { value, reason: 'Set the approved upload size limit', expectedRevision: 3 };
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/admin/policies/private_evidence/revisions', body: expectedBody,
    })));
    await userEvent.click(screen.getByRole('button', { name: 'Complete mock step-up' }));
    await waitFor(() => expect(mocks.prepareRevision).toHaveBeenCalledWith('private_evidence', expectedBody, 'fresh-evidence-challenge'));
    expect(await within(editor).findByRole('status')).toHaveTextContent('The server reports its state as “approved”.');
  });

  it('renders environment-backed effective periods without inventing required retention policy values', async () => {
    useCompliancePolicyAccess();
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'retention'
      ? { policy: { key, state: 'unconfigured', revision: 0, value: null, effectiveRetentionPeriods } }
      : currentPolicy(key));
    render(<AdminPolicies />);
    await openPolicy('retention', 'Retention');
    const editor = screen.getByRole('region', { name: 'Retention' });

    expect(await within(editor).findByRole('region', { name: 'Effective retention periods' })).toBeInTheDocument();
    expect((await within(editor).findAllByText('1200 days')).length).toBeGreaterThan(0);
    expect((within(editor).getAllByText(/Environment default: 1800 days/)).length).toBeGreaterThan(0);
    expect((within(editor).getAllByText('PRIVACY_ACCOUNT_RETENTION_DAYS')).length).toBeGreaterThan(0);
    expect(within(editor).getByLabelText('Transaction retention (years)')).toHaveValue(null);
    expect(within(editor).getByLabelText('Unused personal-data retention (days)')).toHaveValue(null);
    expect(within(editor).getByLabelText('Legal policy reference')).toHaveValue('');
    expect(within(editor).getByLabelText('Inactive account review period source')).toHaveValue('environment');
    expect(within(editor).getByText(/inactive-account period triggers an administrator review suggestion/i)).toBeInTheDocument();
    expect(retentionPeriodFields).toHaveLength(8);
  });

  it('keeps retention edits unavailable to staff profiles outside Compliance and Data Protection', async () => {
    mocks.useAuth.mockReturnValue({
      user: { _id: 'technical-admin', name: 'Technical Admin', role: 'admin' },
      activeProfile: { id: 'technical-profile' }, token: 'token',
      adminAccess: { isExecutive: true, isInternalAudit: false, readOnly: false, staffDepartments: ['executive'], effectiveDepartments: ['executive'], capabilities: ['policies.read', 'policies.manage'] },
    });
    render(<AdminPolicies />);
    await openPolicy('retention', 'Retention');
    const editor = screen.getByRole('region', { name: 'Retention' });
    expect(await within(editor).findByRole('heading', { name: 'Read-only policy access' })).toBeInTheDocument();
    expect(within(editor).queryByRole('button', { name: 'Submit policy revision' })).not.toBeInTheDocument();
  });

  it('submits retention overrides by Console mode, omits environment defaults, and preserves required fields and schedule version', async () => {
    useCompliancePolicyAccess();
    const currentValue = {
      transactionYears: 7,
      unusedPersonalDataDays: 3650,
      legalPolicyReference: 'PRIVACY-SCHEDULE-2026',
      retentionScheduleVersion: 'schedule-v3',
      accountRetentionDays: 1200,
      financialRecordRetentionDays: 2555,
    };
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'retention'
      ? { policy: { key, state: 'configured', revision: 5, value: currentValue, effectiveRetentionPeriods } }
      : currentPolicy(key));
    const submittedValue = {
      transactionYears: 7,
      unusedPersonalDataDays: 3650,
      legalPolicyReference: 'PRIVACY-SCHEDULE-2026',
      retentionScheduleVersion: 'schedule-v3',
      inactiveAccountRetentionDays: 450,
      financialRecordRetentionDays: 2555,
    };
    const revision = { id: 'retention-revision-6', key: 'retention', basedOnRevision: 5, value: submittedValue, reason: 'Update approved retention periods', state: 'approved', preparedBy: 'admin-current', preparedProfile: 'staff-profile', approvedBy: 'admin-current', approvedAt: '2026-11-30T12:00:00.000Z', createdAt: '2026-11-30T12:00:00.000Z' };
    mocks.prepareRevision.mockResolvedValue(revision);
    mocks.complete.mockImplementation(async () => {
      const action = mocks.begin.mock.calls.at(-1)?.[0];
      return { ok: true, value: await action.execute('retention-policy-challenge', action.body) };
    });
    render(<AdminPolicies />);
    await openPolicy('retention', 'Retention');
    const editor = screen.getByRole('region', { name: 'Retention' });
    await within(editor).findByLabelText('General account/profile data period source');
    await waitFor(() => expect(within(editor).getByRole('button', { name: 'Submit policy revision' })).toBeEnabled());
    await userEvent.selectOptions(within(editor).getByLabelText('General account/profile data period source'), 'environment');
    await userEvent.selectOptions(within(editor).getByLabelText('Inactive account review period source'), 'console');
    const inactiveValue = within(editor).getByLabelText('Inactive account review Console value in days');
    expect(inactiveValue).toHaveValue(365);
    await userEvent.clear(inactiveValue);
    await userEvent.type(inactiveValue, '450');
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Update approved retention periods');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));

    const expectedBody = { value: submittedValue, reason: 'Update approved retention periods', expectedRevision: 5 };
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/admin/policies/retention/revisions', body: expectedBody,
    })));
    await userEvent.click(screen.getByRole('button', { name: 'Complete mock step-up' }));
    await waitFor(() => expect(mocks.prepareRevision).toHaveBeenCalledWith('retention', expectedBody, 'retention-policy-challenge'));
  }, 15000);

  it('loads configured identity verification values without replacing them with examples', async () => {
    const value = { internationalIds: [{ country: 'GB', key: 'residence_card', label: 'Residence card' }] };
    mocks.getHistory.mockImplementation(async (key: string) => key === 'company_verification'
      ? { revisions: [{ id: 'legacy-company-revision', key, basedOnRevision: 1, value: { internationalIds: [], legalPolicyReference: 'LEGACY-POLICY-REFERENCE', manualSources: ['legacy-source'], reminderDays: 365 }, reason: 'Old schema', state: 'rejected', preparedBy: 'staff-1', preparedProfile: 'profile-1', approvedBy: null, approvedAt: null, rejectedAt: '2026-10-30T12:00:00.000Z', createdAt: '2026-10-30T12:00:00.000Z' }], nextCursor: null }
      : { revisions: [], nextCursor: null });
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'company_verification'
      ? currentPolicy(key, 8, 'configured', value)
      : currentPolicy(key));
    render(<AdminPolicies />);
    await openPolicy('company_verification', 'Accepted international identity documents');
    const editor = screen.getByRole('region', { name: 'Accepted international identity documents' });
    expect(await within(editor).findByLabelText('Accepted documents item 1 Country code')).toHaveValue('GB');
    expect(within(editor).getByLabelText('Accepted documents item 1 Identifier key')).toHaveValue('residence_card');
    expect(within(editor).getByLabelText('Accepted documents item 1 Label')).toHaveValue('Residence card');
    expect(within(editor).queryByLabelText('Legal policy reference')).not.toBeInTheDocument();
    expect(within(editor).queryByLabelText('Manual review sources item 1')).not.toBeInTheDocument();
    expect(within(editor).queryByText('LEGACY-POLICY-REFERENCE')).not.toBeInTheDocument();
    expect(within(editor).queryByText('legacy-source')).not.toBeInTheDocument();
  });

  it('shows company verification read-only to Internal Audit and loads its history cursor', async () => {
    mocks.useAuth.mockReturnValue({
      user: { _id: 'audit-user', role: 'admin' }, activeProfile: { id: 'audit-profile' }, token: 'token',
      adminAccess: { isExecutive: false, isInternalAudit: true, readOnly: true, staffDepartments: ['internal_audit'], effectiveDepartments: ['internal_audit'], capabilities: ['policies.read'] },
    });
    mocks.getHistory.mockImplementation(async (key: string, options?: { before?: string }) => key === 'company_verification' && !options?.before
      ? { revisions: [], nextCursor: 'older-company-revision' } : { revisions: [], nextCursor: null });
    render(<AdminPolicies />);
    await openPolicy('company_verification', 'Accepted international identity documents');
    const editor = screen.getByRole('region', { name: 'Accepted international identity documents' });
    expect(within(editor).getByText('View only')).toBeInTheDocument();
    expect(within(editor).queryByRole('button', { name: 'Submit policy change' })).not.toBeInTheDocument();
    await userEvent.click(await within(editor).findByRole('button', { name: 'Load more history' }));
    await waitFor(() => expect(mocks.getHistory).toHaveBeenCalledWith('company_verification', { limit: 25, before: 'older-company-revision' }, undefined));
  });

  it('submits an empty international ID list with the exact company policy revision body', async () => {
    const revision = { id: 'company-revision-1', key: 'company_verification', basedOnRevision: 0, value: { internationalIds: [] }, reason: 'Keep international routes unavailable pending approval', state: 'approved', preparedBy: 'admin-current', preparedProfile: 'staff-profile', approvedBy: 'admin-current', approvedAt: '2026-11-01T12:00:00.000Z', createdAt: '2026-11-01T12:00:00.000Z' };
    mocks.prepareRevision.mockResolvedValue(revision);
    mocks.complete.mockImplementation(async () => {
      const action = mocks.begin.mock.calls.at(-1)?.[0];
      return { ok: true, value: await action.execute('company-policy-challenge', action.body) };
    });
    render(<AdminPolicies />);
    await openPolicy('company_verification', 'Accepted international identity documents');
    const editor = screen.getByRole('region', { name: 'Accepted international identity documents' });
    await within(editor).findByRole('button', { name: 'Submit policy change' });
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Keep international routes unavailable pending approval');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy change' }));

    const expectedBody = { expectedRevision: 0, reason: 'Keep international routes unavailable pending approval', value: { internationalIds: [] } };
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/admin/policies/company_verification/revisions', body: expectedBody,
    })));
    await userEvent.click(screen.getByRole('button', { name: 'Complete mock step-up' }));
    await waitFor(() => expect(mocks.prepareRevision).toHaveBeenCalledWith('company_verification', expectedBody, 'company-policy-challenge', undefined));
    expect(await within(editor).findByText(/Policy settings were submitted. Current status: approved/)).toBeInTheDocument();
  });

  it('keeps company verification edits for review after a stale revision', async () => {
    mocks.prepareRevision.mockRejectedValue(new ApiRequestError('Policy version changed', { status: 409, code: 'CONFLICT_POLICY_VERSION' }));
    render(<AdminPolicies />);
    await openPolicy('company_verification', 'Accepted international identity documents');
    const editor = screen.getByRole('region', { name: 'Accepted international identity documents' });
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Review the approved document list');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy change' }));
    const action = mocks.begin.mock.calls[0][0];
    await expect(action.execute('step-up', action.body)).rejects.toThrow('Policy version changed');
    expect(await within(editor).findByRole('checkbox', { name: /I reviewed the latest policy settings and change history/ })).toBeInTheDocument();
    expect(within(editor).getByLabelText('Reason')).toHaveValue('Review the approved document list');
    expect(within(editor).getByRole('button', { name: 'Submit policy change' })).toBeDisabled();
  });

  it('binds the exact structured revision body to step-up and displays the server returned state', async () => {
    mocks.getPolicy.mockImplementation(async (key: string) => currentPolicy(key, 4, 'configured', identityValue));
    const revision = { id: 'approved-1', key: 'identity_email', basedOnRevision: 4, value: identityValue, reason: 'Approved change', state: 'approved', preparedBy: 'admin-current', preparedProfile: 'staff-profile', approvedBy: 'admin-current', approvedAt: '2026-10-27T12:00:00.000Z', createdAt: '2026-10-27T12:00:00.000Z' };
    mocks.prepareRevision.mockResolvedValue(revision);
    mocks.complete.mockImplementation(async () => {
      const action = mocks.begin.mock.calls[0][0];
      return { ok: true, value: await action.execute('step-up-id', action.body) };
    });
    render(<AdminPolicies />);
    await openPolicy('identity_email', 'Identity email');
    const editor = screen.getByRole('region', { name: 'Identity email' });
    await within(editor).findByLabelText('Verification TTL (seconds)');
    await userEvent.clear(within(editor).getByLabelText('Verification TTL (seconds)'));
    await userEvent.type(within(editor).getByLabelText('Verification TTL (seconds)'), '7200');
    await userEvent.clear(within(editor).getByLabelText('Reset TTL (seconds)'));
    await userEvent.type(within(editor).getByLabelText('Reset TTL (seconds)'), '1800');
    await userEvent.clear(within(editor).getByLabelText('Cooldown (seconds)'));
    await userEvent.type(within(editor).getByLabelText('Cooldown (seconds)'), '300');
    const firstRetry = within(editor).getByLabelText('Retry delays (seconds) item 1');
    await userEvent.clear(firstRetry);
    await userEvent.type(firstRetry, '60');
    const secondRetry = within(editor).getByLabelText('Retry delays (seconds) item 2');
    await userEvent.clear(secondRetry);
    await userEvent.type(secondRetry, '300');
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Approved change');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));

    const expectedBody = { value: identityValue, reason: 'Approved change', expectedRevision: 4 };
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/admin/policies/identity_email/revisions', body: expectedBody,
    })));
    await userEvent.click(screen.getByRole('button', { name: 'Complete mock step-up' }));
    expect(mocks.prepareRevision).toHaveBeenCalledWith('identity_email', expectedBody, 'step-up-id');
    expect(await within(editor).findByRole('status')).toHaveTextContent('The server reports its state as “approved”.');
    expect(within(editor).queryByText(/not active|must be approved by another/i)).not.toBeInTheDocument();
  });

  it('creates exactly one retry-delay input per selected delivery attempt', async () => {
    render(<AdminPolicies />);
    await openPolicy('contact_verification', 'Contact verification');
    const editor = screen.getByRole('region', { name: 'Contact verification' });
    expect(await within(editor).findByLabelText('Code length')).toHaveValue(null);
    await userEvent.type(within(editor).getByLabelText('Delivery attempts'), '2');
    expect(within(editor).getByLabelText('Retry delays (seconds) item 1')).toBeInTheDocument();
    expect(within(editor).getByLabelText('Retry delays (seconds) item 2')).toBeInTheDocument();
    expect(within(editor).queryByLabelText(/JSON/i)).not.toBeInTheDocument();
    expect(within(editor).getByRole('button', { name: 'Submit policy revision' })).toBeInTheDocument();
    expect(mocks.begin).not.toHaveBeenCalled();
  });

  it('keeps backend authorization and bound step-up authoritative when challenge setup fails', async () => {
    mocks.begin.mockResolvedValue(false);
    mocks.getError.mockReturnValue('Protected challenge could not be started.');
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'owner_listing_cap'
      ? currentPolicy(key, 1, 'configured', { activeListings: 10 })
      : currentPolicy(key));
    render(<AdminPolicies />);
    await openPolicy('owner_listing_cap', 'Owner listing cap');
    const editor = screen.getByRole('region', { name: 'Owner listing cap' });
    await within(editor).findByLabelText('Maximum active listings');
    await userEvent.clear(within(editor).getByLabelText('Maximum active listings'));
    await userEvent.type(within(editor).getByLabelText('Maximum active listings'), '25');
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Approved value');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));
    expect(await within(editor).findByRole('status')).toHaveTextContent('Protected challenge could not be started.');
    expect(mocks.prepareRevision).not.toHaveBeenCalled();
  });

  it('disables policy writes after the backend denies the selected staff profile', async () => {
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'identity_email'
      ? currentPolicy(key, 2, 'configured', identityValue)
      : currentPolicy(key));
    mocks.getErrorCode.mockReturnValue('PERMISSION_DEPARTMENT_REQUIRED');
    mocks.complete.mockResolvedValue({ ok: false, error: 'Policy authority denied (PERMISSION_DEPARTMENT_REQUIRED)' });
    render(<AdminPolicies />);
    await openPolicy('identity_email', 'Identity email');
    const editor = screen.getByRole('region', { name: 'Identity email' });
    await within(editor).findByLabelText('Verification TTL (seconds)');
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Review requested policy update');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));
    await userEvent.click(screen.getByRole('button', { name: 'Complete mock step-up' }));
    expect(await within(editor).findByRole('alert')).toHaveTextContent('backend denied policy write access');
    expect(within(editor).getByRole('button', { name: 'Policy editing unavailable' })).toBeDisabled();
    expect(mocks.prepareRevision).not.toHaveBeenCalled();
  });

  it('renders backend policy validation details without discarding typed field edits', async () => {
    mocks.prepareRevision.mockRejectedValue(new ApiRequestError('Policy values are invalid', {
      status: 422, code: 'CONTENT_POLICY_INVALID',
      fieldErrors: [{ path: 'value.retrySeconds', msg: 'Must contain one delay per attempt.' }],
    }));
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'identity_email'
      ? currentPolicy(key, 2, 'configured', identityValue)
      : currentPolicy(key));
    render(<AdminPolicies />);
    await openPolicy('identity_email', 'Identity email');
    const editor = screen.getByRole('region', { name: 'Identity email' });
    const retry = await within(editor).findByLabelText('Retry delays (seconds) item 1');
    await userEvent.clear(retry);
    await userEvent.type(retry, '60');
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Approved value');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));
    const action = mocks.begin.mock.calls.at(-1)?.[0];
    await expect(action.execute('challenge', action.body)).rejects.toThrow('Policy values are invalid');
    expect(await within(editor).findByRole('alert', { name: 'Server validation errors' })).toHaveTextContent('value.retrySeconds: Must contain one delay per attempt.');
    expect(within(editor).getByLabelText('Retry delays (seconds) item 1')).toHaveValue(60);
  });

  it('shows immediate approval only when returned by the server and refreshes active state', async () => {
    let submitted = false;
    const initialValue = identityValue;
    const approvedRevision = { id: 'approved-rev', key: 'identity_email', basedOnRevision: 0, value: identityValue, reason: 'Approved', state: 'approved', preparedBy: 'admin-current', preparedProfile: 'staff-profile', approvedBy: 'admin-current', approvedAt: '2026-10-27T12:00:00.000Z', createdAt: '2026-10-27T12:00:00.000Z' };
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'identity_email'
      ? submitted ? currentPolicy(key, 1, 'configured', { ...initialValue }) : currentPolicy(key, 0, 'configured', initialValue)
      : currentPolicy(key));
    mocks.prepareRevision.mockImplementation(async () => { submitted = true; return approvedRevision; });
    mocks.getHistory.mockImplementation(async (key: string) => key === 'identity_email' && submitted
      ? { revisions: [approvedRevision], nextCursor: null }
      : { revisions: [], nextCursor: null });
    mocks.complete.mockImplementation(async () => {
      const action = mocks.begin.mock.calls[0][0];
      return { ok: true, value: await action.execute('step-up-id', action.body) };
    });
    render(<AdminPolicies />);
    await openPolicy('identity_email', 'Identity email');
    const editor = screen.getByRole('region', { name: 'Identity email' });
    await within(editor).findByLabelText('Verification TTL (seconds)');
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Approved change');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));
    await userEvent.click(screen.getByRole('button', { name: 'Complete mock step-up' }));
    expect(await within(editor).findByRole('status')).toHaveTextContent('state as “approved”');
    expect(await within(editor).findByText('Approved revision:')).toBeInTheDocument();
    expect(within(editor).getByText('Approved revision:').parentElement).toHaveTextContent('1');
    expect(within(editor).getByText('approved')).toBeInTheDocument();
  });

  it('retains the draft and requires review after a server version conflict', async () => {
    mocks.getPolicy.mockImplementation(async (key: string) => key === 'identity_email'
      ? currentPolicy(key, 4, 'configured', identityValue)
      : currentPolicy(key));
    mocks.prepareRevision.mockRejectedValue(new ApiRequestError('Policy version changed', { status: 409, code: 'CONFLICT_POLICY_VERSION' }));
    render(<AdminPolicies />);
    await openPolicy('identity_email', 'Identity email');
    const editor = screen.getByRole('region', { name: 'Identity email' });
    await within(editor).findByLabelText('Verification TTL (seconds)');
    await userEvent.type(within(editor).getByLabelText('Reason'), 'Keep this draft');
    await userEvent.click(within(editor).getByRole('button', { name: 'Submit policy revision' }));
    const action = mocks.begin.mock.calls[0][0];
    await expect(action.execute('step-up', action.body)).rejects.toThrow('Policy version changed');
    expect(await within(editor).findByRole('checkbox', { name: /I reviewed the refreshed current policy/ })).toBeInTheDocument();
    expect(within(editor).getByLabelText('Reason')).toHaveValue('Keep this draft');
    expect(within(editor).getByRole('button', { name: 'Submit policy revision' })).toBeDisabled();
    expect(mocks.getHistory).toHaveBeenCalledWith('identity_email', { limit: 25 });
  });

  it('preserves bodyless decision endpoint, distinct preparer restriction, and server denial handling', async () => {
    const revision = {
      id: 'revision-7', key: 'notification_delivery', basedOnRevision: 0,
      value: { email: false, sms: false, whatsapp: false, push: false, maxAttempts: 1, retrySeconds: [60] },
      reason: 'Approved settings', state: 'pending', preparedBy: 'another-admin', preparedProfile: 'other-profile',
      approvedBy: null, approvedAt: null, rejectedAt: null, createdAt: '2026-10-27T12:00:00.000Z',
    };
    mocks.getHistory.mockImplementation(async (key: string) => key === 'notification_delivery' ? { revisions: [revision], nextCursor: null } : { revisions: [], nextCursor: null });
    mocks.decideRevision.mockRejectedValue(new ApiRequestError('Decision permission is denied', { status: 403, code: 'PERMISSION_DEPARTMENT_REQUIRED' }));
    render(<AdminPolicies />);
    await openPolicy('notification_delivery', 'Notification delivery');
    const editor = screen.getByRole('region', { name: 'Notification delivery' });
    await within(editor).findByRole('button', { name: 'Approve revision' });
    await userEvent.click(within(editor).getByRole('button', { name: 'Approve revision' }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/admin/policies/notification_delivery/revisions/revision-7/approved', body: {},
    })));
    const action = mocks.begin.mock.calls.at(-1)?.[0];
    await expect(action.execute('decision-challenge', {})).rejects.toThrow('Decision permission is denied');
    expect(mocks.decideRevision).toHaveBeenCalledWith('notification_delivery', 'revision-7', 'approved', 'decision-challenge');
    expect(await within(editor).findByRole('status')).toHaveTextContent('Decision permission is denied');
  });

  it('loads history using the opaque cursor and deduplicates rows', async () => {
    const first = { id: 'rev-1', key: 'identity_email', basedOnRevision: 0, value: identityValue, reason: 'First', state: 'rejected', preparedBy: 'staff-2', preparedProfile: 'profile-2', createdAt: '2026-10-27T12:00:00.000Z' };
    const second = { ...first, id: 'rev-2', reason: 'Second' };
    let firstPage = true;
    mocks.getHistory.mockImplementation(async (key: string, options?: { before?: string }) => {
      if (key !== 'identity_email') return { revisions: [], nextCursor: null };
      if (!options?.before && firstPage) { firstPage = false; return { revisions: [first], nextCursor: 'opaque-next-revision' }; }
      return { revisions: [first, second], nextCursor: null };
    });
    render(<AdminPolicies />);
    await openPolicy('identity_email', 'Identity email');
    const editor = screen.getByRole('region', { name: 'Identity email' });
    await within(editor).findByText('First');
    await userEvent.click(within(editor).getByRole('button', { name: 'Load more history' }));
    await waitFor(() => expect(editor.querySelectorAll('ol > li')).toHaveLength(2));
    expect(mocks.getHistory).toHaveBeenCalledWith('identity_email', { limit: 25, before: 'opaque-next-revision' });
  });
});
