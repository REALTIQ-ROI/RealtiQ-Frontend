import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import PartnerDirectory from './PartnerDirectory';

const directory = vi.hoisted(() => vi.fn());
const inspectors = vi.hoisted(() => vi.fn());
const facets = vi.hoisted(() => vi.fn());
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false, activeProfile: null }) }));
vi.mock('../../components/layout/PublicLayout', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../../components/property/LocationSuggestionInput', () => ({ default: () => <input aria-label="State" /> }));
vi.mock('../../services/group07Service', () => ({ group07Service: { partnerDirectory: directory } }));
vi.mock('../../services/proxyNetworkService', () => ({ proxyNetworkService: { listPublicInspectors: inspectors, listPublicInspectorFacetProfiles: facets } }));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
beforeEach(() => {
  directory.mockReset();
  directory.mockResolvedValue({ state: 'ready', partners: [], nextCursor: 'page-two' });
  inspectors.mockReset();
  inspectors.mockResolvedValue({ inspectors: [], total: 0, page: 1, limit: 20 });
  facets.mockReset();
  facets.mockResolvedValue([]);
});
describe('Professional directory filters', () => {
  it('discards cancelled filters and paginates the applied search', async () => {
    render(<MemoryRouter><PartnerDirectory /></MemoryRouter>);
    await screen.findByRole('button', { name: 'Load more professionals' });
    fireEvent.click(screen.getByRole('button', { name: 'All Filters' }));
    const drawer = within(screen.getByRole('dialog'));
    fireEvent.change(drawer.getByRole('combobox', { name: 'Trust tier' }), { target: { value: 'gold' } });
    fireEvent.click(drawer.getByRole('button', { name: 'Close filters' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Name, firm or service' }), { target: { value: 'Unsubmitted keyword' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load more professionals' }));
    await waitFor(() => expect(directory).toHaveBeenCalledTimes(2));
    expect(directory.mock.calls[1][0]).toMatchObject({ after: 'page-two', trustTier: undefined });
    expect(directory.mock.calls[1][0]).not.toHaveProperty('q');
  });
  it('sends the supported filters only after Show professionals', async () => {
    render(<MemoryRouter><PartnerDirectory /></MemoryRouter>);
    await screen.findByRole('button', { name: 'Load more professionals' });
    fireEvent.click(screen.getByRole('button', { name: 'All Filters' }));
    const drawer = within(screen.getByRole('dialog'));
    fireEvent.change(drawer.getByRole('combobox', { name: 'Trust tier' }), { target: { value: 'gold' } });
    fireEvent.change(drawer.getByRole('combobox', { name: 'Availability' }), { target: { value: 'available' } });
    expect(directory).toHaveBeenCalledTimes(1);
    fireEvent.click(drawer.getByRole('button', { name: 'Show professionals' }));
    await waitFor(() => expect(directory).toHaveBeenCalledTimes(2));
    expect(directory.mock.calls[1][0]).toMatchObject({ trustTier: 'gold', availability: 'available' });
    expect(directory.mock.calls[1][0]).not.toHaveProperty('after');
  });
  it('shows inspection profiles from the public API and preserves their booking link', async () => {
    inspectors.mockResolvedValue({
      inspectors: [{ id: 'profile-1', bookingUserId: 'user-1', name: 'Ada Inspector', professionalType: 'surveyor', availabilityStatus: 'available', serviceAreas: ['Abuja'] }],
      total: 1, page: 1, limit: 20,
    });
    render(<MemoryRouter initialEntries={['/partners?kind=inspection_partner&professionalType=surveyor&serviceArea=Abuja&propertyId=property-1']}><PartnerDirectory /></MemoryRouter>);
    const card = await screen.findByRole('heading', { name: 'Ada Inspector' });
    expect(card).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View profile' })).toHaveAttribute('href', '/proxy-inspectors/profile-1?propertyId=property-1');
    expect(inspectors).toHaveBeenCalledWith(expect.objectContaining({ professionalType: 'surveyor', serviceArea: 'Abuja', page: 1, limit: 20 }));
  });
});
