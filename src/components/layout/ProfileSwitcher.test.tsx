import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileSwitcher from './ProfileSwitcher';
import AddProfileDialog from './AddProfileDialog';
import { profileService, PROFILE_STRUCTURES_BY_KIND } from '../../services/profileService';
import { ApiRequestError } from '../../lib/axios';

const { useAuthMock } = vi.hoisted(() => ({ useAuthMock: vi.fn() }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: useAuthMock }));
vi.mock('../../services/profileService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../services/profileService')>(),
  profileService: { create: vi.fn() },
}));

const owner = { id: 'owner-1', kind: 'owner', structure: 'individual', name: 'Owner workspace', status: 'active', version: 1, permissions: {} };
const buyer = { id: 'buyer-1', kind: 'buyer', structure: 'individual', name: 'Buyer workspace', status: 'active', version: 0, permissions: {} };
const refreshProfiles = vi.fn();
const switchProfile = vi.fn();

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; } });
});

beforeEach(() => {
  vi.resetAllMocks();
  useAuthMock.mockReturnValue({ user: { role: 'owner' }, profiles: [owner], activeProfile: owner, refreshProfiles, switchProfile });
  refreshProfiles.mockResolvedValue(undefined);
  switchProfile.mockResolvedValue(undefined);
  vi.mocked(profileService.create).mockResolvedValue({ profile: buyer });
});

describe('adding a workspace', () => {
  it('explains separate workspaces from Owner and creates a Buyer without switching or changing Owner', async () => {
    const user = userEvent.setup();
    render(<ProfileSwitcher />);
    await user.click(screen.getByRole('button', { name: 'Add another profile' }));
    const dialog = screen.getByRole('dialog', { name: 'Add another profile' });
    expect(within(dialog).getByText(/Each profile is a separate REALTIQ workspace/)).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('Profile type'), 'buyer');
    expect(within(dialog).getByText('This creates a separate Buyer workspace. It will not be added inside your Owner workspace.')).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText('Workspace name'));
    await user.paste(buyer.name);
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }));
    expect(await within(dialog).findByText('Your new workspace is ready.')).toBeInTheDocument();
    expect(profileService.create).toHaveBeenCalledWith({ kind: 'buyer', structure: 'individual', name: buyer.name, operationKey: expect.stringMatching(/^profile_[a-z0-9-]+$/i) });
    expect(refreshProfiles).toHaveBeenCalled();
    expect(switchProfile).not.toHaveBeenCalled();
    expect(owner.kind).toBe('owner');
    await user.click(within(dialog).getByRole('button', { name: 'Stay in current workspace' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(switchProfile).not.toHaveBeenCalled();
  });

  it('opens the returned workspace only when requested', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn().mockResolvedValue(undefined);
    render(<AddProfileDialog onClose={vi.fn()} onOpen={onOpen} />);
    await user.selectOptions(screen.getByLabelText('Profile type'), 'buyer');
    await user.type(screen.getByLabelText('Workspace name'), buyer.name);
    await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    await user.click(await screen.findByRole('button', { name: 'Open new workspace' }));
    expect(onOpen).toHaveBeenCalledWith(buyer);
  });

  it('offers only supported structures for every type', async () => {
    const user = userEvent.setup();
    render(<AddProfileDialog onClose={vi.fn()} onOpen={vi.fn()} />);
    const kind = screen.getByLabelText('Profile type');
    for (const [type, structures] of Object.entries(PROFILE_STRUCTURES_BY_KIND)) {
      await user.selectOptions(kind, type);
      const select = screen.getByLabelText('Structure');
      expect([...select.querySelectorAll('option')].map((option) => option.value)).toEqual(structures);
    }
    expect(screen.queryByRole('option', { name: /staff|mortgage/i })).not.toBeInTheDocument();
  });

  it('refreshes profiles on an existing Buyer conflict and offers the existing workspace', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn().mockResolvedValue(undefined);
    useAuthMock.mockReturnValue({ user: { role: 'owner' }, profiles: [owner, buyer], activeProfile: owner, refreshProfiles, switchProfile });
    vi.mocked(profileService.create).mockRejectedValue(new ApiRequestError('Conflict', { status: 409, code: 'CONFLICT_PROFILE_EXISTS' }));
    render(<AddProfileDialog onClose={vi.fn()} onOpen={onOpen} />);
    await user.selectOptions(screen.getByLabelText('Profile type'), 'buyer');
    await user.type(screen.getByLabelText('Workspace name'), 'Another Buyer');
    await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already has a Buyer workspace');
    expect(refreshProfiles).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Open existing workspace' }));
    expect(onOpen).toHaveBeenCalledWith(buyer);
  });

  it('reuses the operation key after an uncertain response', async () => {
    const user = userEvent.setup();
    vi.mocked(profileService.create).mockRejectedValueOnce(new Error('Network timeout'));
    render(<AddProfileDialog onClose={vi.fn()} onOpen={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText('Profile type'), 'buyer');
    await user.type(screen.getByLabelText('Workspace name'), buyer.name);
    await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    await screen.findByRole('alert');
    await waitFor(() => expect(refreshProfiles).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    await screen.findByText('Your new workspace is ready.');
    expect(vi.mocked(profileService.create).mock.calls[0][0]).toEqual(vi.mocked(profileService.create).mock.calls[1][0]);
  });

  it('validates required fields and hides creation for staff', async () => {
    const user = userEvent.setup();
    const view = render(<AddProfileDialog onClose={vi.fn()} onOpen={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(screen.getByText('Choose a profile type.')).toBeInTheDocument();
    expect(screen.getByText('Enter a workspace name.')).toBeInTheDocument();
    expect(profileService.create).not.toHaveBeenCalled();
    view.unmount();
    useAuthMock.mockReturnValue({ user: { role: 'admin' }, profiles: [], activeProfile: { ...owner, kind: 'staff' } });
    render(<ProfileSwitcher />);
    expect(screen.queryByRole('button', { name: 'Add another profile' })).not.toBeInTheDocument();
  });
});
