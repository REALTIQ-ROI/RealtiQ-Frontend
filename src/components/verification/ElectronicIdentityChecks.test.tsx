import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ElectronicIdentityChecks from './ElectronicIdentityChecks';

const mocks = vi.hoisted(() => ({
  list: vi.fn(), submit: vi.fn(), begin: vi.fn(), cancel: vi.fn(), complete: vi.fn(),
  emailVerified: true, phoneVerified: true,
}));
vi.mock('../../services/identityCheckService', () => ({ identityCheckService: { list: mocks.list, submit: mocks.submit } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'owner', emailVerified: mocks.emailVerified, phoneVerified: mocks.phoneVerified } }) }));
vi.mock('../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => ({ begin: mocks.begin, cancel: mocks.cancel, complete: mocks.complete, busy: false, challenge: null, error: null, errorCode: null }) }));
vi.mock('../auth/StepUpDialog', () => ({ default: () => null }));

describe('electronic identity check form', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.emailVerified = true; mocks.phoneVerified = true;
    mocks.list.mockResolvedValue([]);
  });

  it('requires verified contact and explicit consent', async () => {
    mocks.phoneVerified = false;
    render(<MemoryRouter><ElectronicIdentityChecks profileScope="profile-1:session" onChange={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Check my BVN' })).toBeDisabled();
    expect(screen.getByText(/Verify your email and phone number/)).toBeInTheDocument();
  });

  it('binds a BVN check to the exact body and keeps a leading zero', async () => {
    render(<MemoryRouter><ElectronicIdentityChecks profileScope="profile-1:session" onChange={vi.fn()} /></MemoryRouter>);
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    await userEvent.type(screen.getByRole('textbox', { name: 'BVN' }), '01234567890');
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1990-01-01' } });
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Check my BVN' }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalled());
    const action = mocks.begin.mock.calls[0][0];
    expect(action.method).toBe('POST');
    expect(action.path).toBe('/api/profiles/current/identity-checks');
    expect(action.body).toMatchObject({ kind: 'bvn', number: '01234567890', dateOfBirth: '01-Jan-1990', consent: true });
    expect(action.body.operationKey).toMatch(/^identity_[\w-]+$/);
  });

  it('omits the date for a NIN check', async () => {
    render(<MemoryRouter><ElectronicIdentityChecks profileScope="profile-1:session" onChange={vi.fn()} /></MemoryRouter>);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'What would you like to check?' }), 'nin');
    await userEvent.type(screen.getByRole('textbox', { name: 'NIN' }), '01234567890');
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Check my NIN' }));
    await waitFor(() => expect(mocks.begin).toHaveBeenCalled());
    expect(mocks.begin.mock.calls[0][0].body).not.toHaveProperty('dateOfBirth');
  });
});
