import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileTrust from './ProfileTrust';
import { group07Service } from '../../services/group07Service';
import { ApiRequestError } from '../../lib/axios';

const auth = vi.hoisted(() => ({ profile: { id: 'profile-1', kind: 'owner', name: 'Owner' } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ activeProfile: auth.profile }) }));
vi.mock('../../components/layout/PublicLayout', () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock('../../services/group07Service', () => ({ group07Service: { trustProfile: vi.fn(), trustAppeals: vi.fn(), createTrustAppeal: vi.fn() } }));
vi.mock('../../services/documentManagerService', () => ({ documentManagerService: { getContent: vi.fn() } }));

describe('selected profile trust', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.profile = { id: 'profile-1', kind: 'owner', name: 'Owner' };
    vi.mocked(group07Service.trustAppeals).mockResolvedValue({ appeals: [], nextCursor: null });
  });
  it('clears old trust and ignores a late response after switching profiles', async () => {
    let resolveOld!: (value: Awaited<ReturnType<typeof group07Service.trustProfile>>) => void;
    vi.mocked(group07Service.trustProfile)
      .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ profileId: 'profile-2', trust: { state: 'new', tier: 'new', score: null } });
    const view = render(<ProfileTrust />);
    auth.profile = { id: 'profile-2', kind: 'owner', name: 'Second owner' };
    view.rerender(<ProfileTrust />);
    expect(await screen.findByText('New to REALTIQ')).toBeInTheDocument();
    resolveOld({ profileId: 'profile-1', trust: { state: 'established', tier: 'gold', score: 90 } });
    await waitFor(() => expect(screen.queryByText('Gold trust tier')).not.toBeInTheDocument());
  });
  it('shows the specific missing scoring policy without a tier', async () => {
    vi.mocked(group07Service.trustProfile).mockResolvedValue({ profileId: 'profile-1', trust: { state: 'unavailable', unavailableCode: 'FEATURE_PROFILE_TRUST_POLICY_UNCONFIGURED' } });
    render(<ProfileTrust />);
    expect(await screen.findByText('Profile trust scoring has not been configured yet.')).toBeInTheDocument();
  });
  it('shows a returned score for a new tier without inferring a higher tier', async () => {
    vi.mocked(group07Service.trustProfile).mockResolvedValue({ profileId: 'profile-1', trust: { state: 'new', tier: 'new', score: 22, components: { identity: 20 } } });
    render(<ProfileTrust />);
    expect(await screen.findByText('Trust score: 22')).toBeInTheDocument();
    expect(screen.getByText('20')).toBeInTheDocument();
  });
  it('only offers appeals for established trust with current evidence', async () => {
    vi.mocked(group07Service.trustProfile).mockResolvedValue({ profileId: 'profile-1', trust: { state: 'new', tier: 'new', score: null } });
    render(<ProfileTrust />);
    expect(await screen.findByText('New to REALTIQ')).toBeInTheDocument();
    expect(screen.queryByText('Request a trust review')).not.toBeInTheDocument();
  });
  it('submits the current fingerprint and reloads the profile and appeals', async () => {
    vi.mocked(group07Service.trustProfile).mockResolvedValue({ profileId: 'profile-1', trust: { state: 'established', tier: 'silver', score: 76, evidenceFingerprint: 'fingerprint' } });
    vi.mocked(group07Service.createTrustAppeal).mockResolvedValue({} as never);
    render(<ProfileTrust />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Reason'), 'Please review the current evidence.');
    await user.click(screen.getByRole('button', { name: 'Submit review request' }));
    await waitFor(() => expect(group07Service.createTrustAppeal).toHaveBeenCalledWith({ expectedEvidenceFingerprint: 'fingerprint', reason: 'Please review the current evidence.' }));
    await waitFor(() => expect(group07Service.trustProfile).toHaveBeenCalledTimes(2));
  });
  it('does not offer an appeal when trust is unavailable', async () => {
    vi.mocked(group07Service.trustProfile).mockResolvedValue({ profileId: 'profile-1', trust: { state: 'unavailable', tier: null } });
    render(<ProfileTrust />);
    expect(await screen.findByText('Trust score is unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Request a trust review')).not.toBeInTheDocument();
  });
  it('reloads current evidence and history after a conflict without resubmitting', async () => {
    vi.mocked(group07Service.trustProfile)
      .mockResolvedValueOnce({ profileId: 'profile-1', trust: { state: 'established', tier: 'silver', evidenceFingerprint: 'old' } })
      .mockResolvedValueOnce({ profileId: 'profile-1', trust: { state: 'unavailable', tier: null } });
    vi.mocked(group07Service.createTrustAppeal).mockRejectedValue(new ApiRequestError('Trust changed', { status: 409, code: 'CONFLICT_PROFILE_TRUST_CHANGED' }));
    render(<ProfileTrust />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Reason'), 'Review the score');
    await user.click(screen.getByRole('button', { name: 'Submit review request' }));
    expect(await screen.findByText('Trust score is unavailable')).toBeInTheDocument();
    expect(group07Service.createTrustAppeal).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Request a trust review')).not.toBeInTheDocument();
  });
  it.each([403, 410, 503])('clears old trust after a %s response', async (status) => {
    vi.mocked(group07Service.trustProfile)
      .mockResolvedValueOnce({ profileId: 'profile-1', trust: { state: 'established', tier: 'gold', evidenceFingerprint: 'old' } })
      .mockRejectedValueOnce(new ApiRequestError('Profile trust is unavailable.', { status }));
    render(<ProfileTrust />);
    expect(await screen.findByText('Gold trust tier')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Profile trust is unavailable.')).toBeInTheDocument();
    expect(screen.queryByText('Gold trust tier')).not.toBeInTheDocument();
    expect(screen.queryByText('Request a trust review')).not.toBeInTheDocument();
    expect(group07Service.createTrustAppeal).not.toHaveBeenCalled();
  });
});
