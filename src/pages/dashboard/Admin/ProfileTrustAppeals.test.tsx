import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileTrustAppeals from './ProfileTrustAppeals';
import { group07Service } from '../../../services/group07Service';

const mocks = vi.hoisted(() => ({ access: { canManage: true }, begin: vi.fn(), complete: vi.fn() }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ activeProfile: { id: 'staff' }, adminAccess: { readOnly: false, canManage: mocks.access.canManage } }) }));
vi.mock('../../../services/adminAccessService', () => ({ hasAdminCapability: (access: { canManage: boolean }) => access.canManage }));
vi.mock('../../../components/layout/AdminLayout', () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock('../../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => ({ begin: mocks.begin, complete: mocks.complete, busy: false, challenge: null, getError: () => null }) }));
vi.mock('../../../components/auth/StepUpDialog', () => ({ default: () => null }));
vi.mock('../../../services/group07Service', () => ({ group07Service: { adminProfileAppeals: vi.fn(), decideProfileAppeal: vi.fn() } }));

const appeal = { id: 'appeal-1', state: 'open', version: 3, initialTier: 'silver', initialScore: 76, reason: 'Review request' };
describe('staff profile trust appeals', () => {
  beforeEach(() => {
    vi.resetAllMocks(); mocks.access.canManage = true; mocks.begin.mockResolvedValue(true);
    vi.mocked(group07Service.adminProfileAppeals).mockResolvedValue({ appeals: [appeal as never], nextCursor: null });
  });
  it('does not offer decisions without write capability', async () => {
    mocks.access.canManage = false;
    render(<ProfileTrustAppeals />);
    expect(await screen.findByText('Review request')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review appeal' })).not.toBeInTheDocument();
  });
  it('binds a decision to the current version and exact profile appeal path', async () => {
    const user = userEvent.setup();
    render(<ProfileTrustAppeals />);
    await user.click(await screen.findByRole('button', { name: 'Review appeal' }));
    await user.type(screen.getByLabelText('Private reason'), 'Evidence reviewed');
    await user.click(screen.getByRole('button', { name: /Continue after confirming/ }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'PATCH', path: '/api/trust/v1/admin/profile-appeals/appeal-1',
      body: { decision: 'dismissed', expectedVersion: 3, reason: 'Evidence reviewed' },
    })));
    expect(group07Service.decideProfileAppeal).not.toHaveBeenCalled();
  });
});
