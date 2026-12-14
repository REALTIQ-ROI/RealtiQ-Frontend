import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LandlordSettings from './LandlordSettings';

const mocks = vi.hoisted(() => ({
  profileId: 'owner-profile-1',
  account: { _id: 'owner-1', name: 'Owner Example', email: 'owner@example.test', role: 'owner', ownerVerified: false, kyc: { status: 'pending' } },
  refreshUser: vi.fn(),
  listHolderCases: vi.fn(),
}));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: mocks.account, activeProfile: { id: mocks.profileId }, refreshUser: mocks.refreshUser }) }));
vi.mock('../../../services/verificationCaseService', () => ({ verificationCaseService: { listHolderCases: mocks.listHolderCases } }));
vi.mock('../../../components/layout/LandlordPortalLayout', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../../../components/profile/AccountSecuritySettings', () => ({ default: () => null }));
vi.mock('../../../components/profile/DataProtectionRequests', () => ({ default: () => null }));
vi.mock('../../../components/escrow/SellerPayoutAccountSettings', () => ({ default: () => null }));

const renderSettings = () => render(<MemoryRouter><LandlordSettings /></MemoryRouter>);
const caseRow = (profileId: string, state: string) => ({
  id: 'case-1', profileId, kind: 'owner', structure: 'individual', draftVersion: 1,
  state, version: 1, rejectionCodes: [], submittedAt: '2026-12-10T12:00:00.000Z', reviewedAt: null, expiresAt: null,
});

describe('owner verification summary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.profileId = 'owner-profile-1';
    mocks.account.ownerVerified = false;
    mocks.account.kyc = { status: 'pending' };
    mocks.refreshUser.mockResolvedValue(mocks.account);
    mocks.listHolderCases.mockResolvedValue({ cases: [], nextCursor: null });
  });

  it('does not call an unsubmitted account record a document review', async () => {
    renderSettings();
    expect(await screen.findByText(/No verification request has been submitted for this profile/)).toBeInTheDocument();
    expect(screen.queryByText('Your documents are being reviewed.')).not.toBeInTheDocument();
    expect(mocks.listHolderCases).toHaveBeenCalledWith({ limit: 25 });
  });

  it('shows review only when the current profile has a submitted review case', async () => {
    mocks.listHolderCases.mockResolvedValue({ cases: [caseRow('owner-profile-1', 'under_review')], nextCursor: null });
    renderSettings();
    expect(await screen.findByText('Your submitted verification request is being reviewed.')).toBeInTheDocument();
  });

  it('ignores another profile’s case and distinguishes an unavailable case list', async () => {
    mocks.listHolderCases.mockResolvedValueOnce({ cases: [caseRow('another-profile', 'under_review')], nextCursor: null });
    const view = renderSettings();
    expect(await screen.findByText(/No verification request has been submitted for this profile/)).toBeInTheDocument();
    view.unmount();
    mocks.listHolderCases.mockRejectedValueOnce(new Error('Request unavailable'));
    renderSettings();
    await waitFor(() => expect(screen.getByText(/We could not check your latest verification request/)).toBeInTheDocument());
  });
});
