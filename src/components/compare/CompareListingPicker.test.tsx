import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompareProvider, useCompare } from '../../contexts/CompareContext';
import type { Property } from '../../types';
import { comparisonCategory } from '../../utils/compareCategory';
import CompareListingPicker from './CompareListingPicker';
import CompareWorkspacePage from '../../pages/public/CompareWorkspacePage';

const mocks = vi.hoisted(() => ({ getProperties: vi.fn(), view: vi.fn(), getPublicProperty: vi.fn(), getActive: vi.fn(), set: vi.fn(),
  auth: { isAuthenticated: false, activeProfile: null as { id: string; kind: string } | null, user: null as { _id: string } | null } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../services/propertyService', () => ({ propertyService: { getProperties: mocks.getProperties, getPublicProperty: mocks.getPublicProperty } }));
vi.mock('../../services/compareService', () => ({ compareService: { view: mocks.view, getActive: mocks.getActive, set: mocks.set } }));
vi.mock('../property/FxPriceDisplay', () => ({ default: () => null }));
vi.mock('../layout/PublicLayout', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));

const home = (id: string, title: string, category: string) => ({ _id: id, title, category, location: 'Abuja', media: [] }) as unknown as Property;
const homes = [home('a', 'First house', 'houses'), home('b', 'Second flat', 'flats_apartments')];
function SelectionCount() { const { propertyIds } = useCompare(); return <p>Selected: {propertyIds.length}</p>; }

describe('property comparison selection', () => {
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks();
    mocks.auth.isAuthenticated = false; mocks.auth.activeProfile = null; mocks.auth.user = null;
    mocks.getProperties.mockResolvedValue({ properties: homes, pages: 1, total: 2 });
    mocks.getPublicProperty.mockImplementation(async (id: string) => [...homes, home('c', 'Warehouse', 'commercial_buildings')].find(p => p._id === id));
    mocks.view.mockResolvedValue({ category: 'residential', items: [] });
  });

  it('maps canonical listing categories to the backend comparison groups', () => {
    expect(comparisonCategory(homes[0])).toBe('residential');
    expect(comparisonCategory(homes[1])).toBe('residential');
    expect(comparisonCategory(home('c', 'Office', 'commercial_buildings'))).toBe('commercial');
    expect(comparisonCategory(home('d', 'Mixed', 'mixed_use'))).toBeNull();
    expect(comparisonCategory({ ...homes[0], canonicalEffectiveFields: { category: 'commercial_buildings' } })).toBe('commercial');
  });

  it('lets visitors search, add two listings and remove one', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CompareProvider><CompareListingPicker /><SelectionCount /></CompareProvider></MemoryRouter>);
    await screen.findByRole('button', { name: 'Add to compare: First house' });
    await user.type(screen.getByRole('searchbox', { name: /search properties/i }), 'Abuja');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(mocks.getProperties).toHaveBeenLastCalledWith(expect.objectContaining({}), expect.any(AbortSignal)));
    await waitFor(() => expect(mocks.getProperties.mock.lastCall?.[0].get('search')).toBe('Abuja'));
    await user.click(screen.getByRole('button', { name: 'Add to compare: First house' }));
    await user.click(await screen.findByRole('button', { name: 'Add to compare: Second flat' }));
    expect(await screen.findByText('Selected: 2')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove from compare: First house' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Remove from compare: First house' }));
    expect(await screen.findByText('Selected: 1')).toBeInTheDocument();
  });

  it('compares homes and warehouses together without replacing the selection or calling the category-limited API', async () => {
    const user = userEvent.setup();
    mocks.getProperties.mockResolvedValue({ properties: [...homes, home('c', 'Warehouse', 'commercial_buildings')], pages: 1, total: 3 });
    render(<MemoryRouter initialEntries={['/compare']}><CompareProvider><CompareWorkspacePage /></CompareProvider></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Add to compare: First house' }));
    await user.click(screen.getByRole('button', { name: 'Add to compare: Warehouse' }));
    expect(await screen.findByRole('table', { name: '' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'First house' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Warehouse' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mocks.view).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove property 1 from comparison' }));
    expect(screen.queryByRole('columnheader', { name: 'First house' })).not.toBeInTheDocument();
  });

  it('allows listings with an unrecognized category and restores selections on remount', async () => {
    const user = userEvent.setup();
    const unknown = home('d', 'Other property', 'mixed_use');
    mocks.getPublicProperty.mockResolvedValue(unknown);
    mocks.getProperties.mockResolvedValue({ properties: [unknown], pages: 1, total: 1 });
    const first = render(<MemoryRouter><CompareProvider><CompareListingPicker /><SelectionCount /></CompareProvider></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Add to compare: Other property' }));
    expect(await screen.findByText('Selected: 1')).toBeInTheDocument();
    first.unmount();
    render(<MemoryRouter><CompareProvider><CompareListingPicker /><SelectionCount /></CompareProvider></MemoryRouter>);
    expect(await screen.findByText('Selected: 1')).toBeInTheDocument();
  });

  it('keeps the saved Buyer comparison unchanged when adding a different property type', async () => {
    const user = userEvent.setup();
    mocks.auth.isAuthenticated = true; mocks.auth.activeProfile = { id: 'buyer', kind: 'buyer' }; mocks.auth.user = { _id: 'account' };
    mocks.getActive.mockResolvedValue({ set: { propertyIds: ['a'], category: 'residential', version: 1, canOpen: false }, comparison: null });
    mocks.getProperties.mockResolvedValue({ properties: [homes[0], home('c', 'Warehouse', 'commercial_buildings')], pages: 1, total: 2 });
    render(<MemoryRouter><CompareProvider><CompareWorkspacePage /></CompareProvider></MemoryRouter>);
    const add = await screen.findByRole('button', { name: 'Add to compare: Warehouse' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    expect(await screen.findByRole('columnheader', { name: 'Warehouse' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'First house' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save to Buyer profile' })).not.toBeInTheDocument();
    expect(mocks.set).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Return to saved comparison' })).toBeInTheDocument();
  });
});
