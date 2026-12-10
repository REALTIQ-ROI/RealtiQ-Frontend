import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminSettings from './AdminSettings';

const access = vi.hoisted(() => ({ tours: true }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({
  user: { name: 'Admin User', email: 'admin@example.com', role: 'admin', isVerified: true },
  adminAccess: {},
}) }));
vi.mock('../../../services/adminAccessService', () => ({ hasAdminCapability: () => access.tours }));
vi.mock('../../../components/layout/AdminLayout', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../../../components/profile/AccountSecuritySettings', () => ({ default: () => <section><div id="authenticator-enrollment">Authenticator controls</div></section> }));
vi.mock('../../../components/virtualTour/AdminVirtualTourSettings', () => ({ default: () => <section>Tour controls</section> }));

describe('Admin settings', () => {
  beforeEach(() => {
    access.tours = true;
    window.history.replaceState(null, '', '/dashboard/admin/settings');
    HTMLElement.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens account controls in a dismissible dialog', () => {
    render(<AdminSettings />);
    expect(screen.getByText('Admin User')).toBeInTheDocument();
    expect(screen.queryByText('Authenticator controls')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Manage security' }));
    expect(screen.getByRole('dialog', { name: 'Account and security' })).toBeInTheDocument();
    expect(screen.getByText('Authenticator controls')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows virtual tour controls only to staff with access', () => {
    const view = render(<AdminSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Manage tours' }));
    expect(screen.getByText('Tour controls')).toBeInTheDocument();
    view.unmount();
    access.tours = false;
    render(<AdminSettings />);
    expect(screen.queryByRole('button', { name: 'Manage tours' })).not.toBeInTheDocument();
  });

  it('opens the authenticator from its existing settings link', () => {
    window.history.replaceState(null, '', '/dashboard/admin/settings#authenticator-enrollment');
    render(<AdminSettings />);
    expect(screen.getByRole('dialog', { name: 'Account and security' })).toBeInTheDocument();
    expect(screen.getByText('Authenticator controls')).toBeInTheDocument();
  });
});
