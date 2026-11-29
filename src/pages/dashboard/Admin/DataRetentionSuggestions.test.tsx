import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DataRetentionSuggestions from './DataRetentionSuggestions';

const mocks = vi.hoisted(() => ({
  useAuth: vi.fn(),
  list: vi.fn(),
  detail: vi.fn(),
  decide: vi.fn(),
  begin: vi.fn(),
  complete: vi.fn(),
  refreshAdminAccess: vi.fn(),
}));

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: mocks.useAuth }));
vi.mock('../../../components/layout/AdminLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../../services/dataRetentionSuggestionService', () => ({
  dataRetentionSuggestionService: { list: mocks.list, detail: mocks.detail, decide: mocks.decide },
}));
vi.mock('../../../hooks/useBoundStepUp', () => ({
  useBoundStepUp: () => ({
    challenge: null,
    busy: false,
    error: null,
    errorCode: null,
    begin: mocks.begin,
    complete: mocks.complete,
    cancel: vi.fn(),
    getError: vi.fn(() => null),
  }),
}));

const access = {
  profileId: 'staff-profile',
  capabilities: ['privacy.read', 'privacy.manage'],
  readOnly: false,
  isInternalAudit: false,
  staffDepartments: ['compliance_data_protection'],
};
const summary = {
  id: 'suggestion-1', state: 'pending', cycle: 1, version: 4,
  account: { id: 'account-private-id', name: 'Ada Example', email: 'ada@example.test', accountStatus: 'active' },
  activityAt: '2025-10-01T00:00:00.000Z', eligibleAt: '2026-10-01T00:00:00.000Z',
  reasons: ['inactive_account'], maturedFinancialRecordCount: 1, profileCount: 2, nextReviewAt: null,
};
const detail = {
  suggestion: { ...summary, account: undefined, profileCount: undefined, reviewedAt: null },
  account: { ...summary.account, lastSuccessfulLoginAt: null },
  profiles: [], deletionRequests: [],
  policy: { version: 2, approved: false, executionEnabled: true, legalHoldEnforcementEnabled: true },
  deleteAllowed: false,
  records: [{ id: 'record-secret-id', requestId: null, recordKind: 'payment_ledger', recordId: null, category: 'financial', triggerAt: null, eligibleAt: null, proposedAction: 'retain_ledger_redact_personal_data', state: 'eligible', reasonCode: 'retention_period_elapsed', details: { safeCount: 2, providerPayload: 'do not render' } }],
  inventoryErrorCode: null, history: [], nextCursor: null,
};

const renderRoute = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/admin/data-retention-suggestions" element={<DataRetentionSuggestions />} /><Route path="/admin/data-retention-suggestions/:id" element={<DataRetentionSuggestions />} /></Routes>
  </MemoryRouter>,
);

describe('Admin data-retention reviews', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useAuth.mockReturnValue({
      activeProfile: { id: 'staff-profile' }, adminAccess: access,
      refreshAdminAccess: mocks.refreshAdminAccess,
    });
    mocks.list.mockResolvedValue({ suggestions: [summary], nextCursor: null });
    mocks.detail.mockResolvedValue(detail);
    mocks.begin.mockResolvedValue(true);
  });

  it('shows the paginated queue summary and labels activityAt as tracking start', async () => {
    renderRoute('/admin/data-retention-suggestions');

    expect((await screen.findAllByText('Ada Example')).length).toBeGreaterThan(0);
    expect(screen.getByText('Tracking started')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /review account/i })).toHaveAttribute('href', '/admin/data-retention-suggestions/suggestion-1');
    expect(mocks.list).toHaveBeenCalledWith({ limit: 25 });
  });

  it('shows policy blockers and hides private detail fields from the inventory', async () => {
    renderRoute('/admin/data-retention-suggestions/suggestion-1');

    expect((await screen.findAllByText('Ada Example')).length).toBeGreaterThan(0);
    expect(screen.getByText('The retention policy is not approved.')).toBeInTheDocument();
    expect(screen.getByText(/Financial record retention:/)).toBeInTheDocument();
    expect(screen.queryByText('do not render')).not.toBeInTheDocument();
    expect(screen.queryByText('record-secret-id')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeDisabled();
  });

  it('binds preserve to the latest version, decision route, and current staff profile step-up flow', async () => {
    renderRoute('/admin/data-retention-suggestions/suggestion-1');
    await screen.findAllByText('Ada Example');

    fireEvent.click(screen.getByRole('button', { name: 'Preserve for now' }));

    await waitFor(() => expect(mocks.begin).toHaveBeenCalledTimes(1));
    const action = mocks.begin.mock.calls[0][0];
    expect(action).toMatchObject({
      method: 'POST',
      path: '/api/admin/data-retention-suggestions/suggestion-1/decision',
      body: { expectedVersion: 4, decision: 'preserve' },
    });
    await action.execute('verified-challenge', action.body);
    expect(mocks.decide).toHaveBeenCalledWith('suggestion-1', { expectedVersion: 4, decision: 'preserve' }, 'verified-challenge');
  });
});
