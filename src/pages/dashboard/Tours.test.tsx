import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Tours from './Tours';

const mocks = vi.hoisted(() => ({
  profile: { id: 'buyer-1', kind: 'buyer', permissions: ['viewing.manage'] },
  getTours: vi.fn(),
  calendar: vi.fn(),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'buyer' }, activeProfile: mocks.profile, adminAccess: null }) }));
vi.mock('../../components/layout/BuyerPortalLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../components/layout/LandlordPortalLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../components/layout/AdminLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../components/tour/SellerViewingCalendar', () => ({ default: () => { mocks.calendar(); return <div>Seller calendar</div>; } }));
vi.mock('../../services/tourService', () => ({ tourService: { getTours: mocks.getTours } }));

describe('viewing page permissions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTours.mockResolvedValue({ tours: [], pageCount: 0 });
  });

  it('loads buyer viewings without mounting the seller calendar even with a stray manage permission', async () => {
    mocks.profile = { id: 'buyer-1', kind: 'buyer', permissions: ['viewing.manage'] };
    render(<Tours />);
    expect(await screen.findByText('No viewings are available for this profile.')).toBeInTheDocument();
    expect(mocks.getTours).toHaveBeenCalledWith({ page: 1, limit: 25 });
    expect(mocks.calendar).not.toHaveBeenCalled();
  });

  it('shows the seller calendar only for a seller profile with management permission', async () => {
    mocks.profile = { id: 'owner-1', kind: 'owner', permissions: ['viewing.manage'] };
    render(<Tours />);
    expect(screen.getByText('Seller calendar')).toBeInTheDocument();
    await screen.findByText('No viewings are available for this profile.');
  });

  it('hides the seller calendar without management permission', async () => {
    mocks.profile = { id: 'owner-1', kind: 'owner', permissions: [] };
    render(<Tours />);
    await screen.findByText('No viewings are available for this profile.');
    expect(mocks.calendar).not.toHaveBeenCalled();
  });
});
