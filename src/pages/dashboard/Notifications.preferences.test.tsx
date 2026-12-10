import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Notifications from './Notifications';

const mocks = vi.hoisted(() => ({
  profileId: 'profile-1',
  getPreferences: vi.fn(), updatePreferences: vi.fn(), deliveries: vi.fn(),
  refreshNotifications: vi.fn(), loadMoreNotifications: vi.fn(),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ activeProfile: { id: mocks.profileId } }) }));
vi.mock('../../contexts/RealtimeContext', () => ({ useRealtime: () => ({
  notifications: [], notificationUnread: 0, notificationsLoading: false, notificationError: null,
  notificationPagination: null, notificationsLoadingMore: false,
  refreshNotifications: mocks.refreshNotifications, loadMoreNotifications: mocks.loadMoreNotifications,
}) }));
vi.mock('../../components/phase2/PortalShell', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../../services/notificationService', () => ({ notificationService: {
  getPreferences: mocks.getPreferences, updatePreferences: mocks.updatePreferences, deliveries: mocks.deliveries,
  readAll: vi.fn(), markRead: vi.fn(), archive: vi.fn(),
} }));

const response = (profileId: string, whatsapp: boolean) => ({
  preferences: { profileId, categories: {
    messages: { inApp: true, email: true, sms: false, whatsapp, push: false },
    viewings: { inApp: true, email: true, sms: false, whatsapp: false, push: false },
  } }, mandatoryCategories: ['security', 'payments', 'legal'],
});

describe('profile-scoped notification preferences', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.profileId = 'profile-1';
    mocks.getPreferences.mockImplementation(async () => response(mocks.profileId, mocks.profileId === 'profile-2'));
    mocks.updatePreferences.mockResolvedValue(response('profile-1', true));
  });

  it('saves only the changed WhatsApp preference and leaves other channels alone', async () => {
    render(<MemoryRouter><Notifications /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Messages', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Messages WhatsApp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }));
    await waitFor(() => expect(mocks.updatePreferences).toHaveBeenCalledWith({ messages: { whatsapp: true } }));
  });

  it('reloads the selected profile instead of retaining another profile’s choices', async () => {
    const view = render(<MemoryRouter><Notifications /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Messages', { selector: 'summary' }));
    expect(screen.getByRole('checkbox', { name: 'Messages WhatsApp' })).not.toBeChecked();
    mocks.profileId = 'profile-2';
    view.rerender(<MemoryRouter><Notifications /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Messages', { selector: 'summary' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Messages WhatsApp' })).toBeChecked());
    expect(mocks.getPreferences).toHaveBeenCalledTimes(2);
  });
});
