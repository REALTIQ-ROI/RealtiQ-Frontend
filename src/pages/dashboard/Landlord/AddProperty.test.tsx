import { type ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AddProperty from './AddProperty';
import { useAuth } from '../../../contexts/AuthContext';
import { ApiRequestError } from '../../../lib/axios';

const mocks = vi.hoisted(() => ({ addProperty: vi.fn(), begin: vi.fn(), ownerDetail: vi.fn(), assets: vi.fn(), refreshProperties: vi.fn() }));
vi.mock('../../../services/propertyService', () => ({ propertyService: { getPropertyOwnerDetail: mocks.ownerDetail } }));
vi.mock('../../../services/titleUploadService', () => ({ titleUploadService: { assets: mocks.assets } }));

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../contexts/PropertiesContext', () => ({ useProperties: () => ({ addProperty: mocks.addProperty, refreshProperties: mocks.refreshProperties }) }));
vi.mock('../../../hooks/useBoundStepUp', () => ({
  useBoundStepUp: () => ({ challenge: null, busy: false, error: null, begin: mocks.begin, complete: vi.fn(), cancel: vi.fn() }),
}));
vi.mock('../../../components/auth/StepUpDialog', () => ({ default: () => null }));
vi.mock('../../../components/layout/LandlordPortalLayout', () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../../../components/property/PropertyForm', () => ({ default: ({ onSubmit }: { onSubmit: (payload: object) => Promise<unknown> }) => <><form aria-label="Property form" /><button type="button" onClick={() => void onSubmit({ publicationAction: 'save_draft', canonicalFields: { headline: 'Draft headline' } })}>Mock save draft</button><button type="button" onClick={() => void onSubmit({ publicationAction: 'submit_for_review', canonicalFields: { headline: 'Review headline' } })}>Mock submit for review</button><button type="button" onClick={() => void onSubmit({ publicationAction: 'save_draft', titleDocuments: [{ assetId: 'asset-1', documentType: 'registered_survey', accessPolicy: { mode: 'private' } }] })}>Save with document</button></> }));

const mockedUseAuth = vi.mocked(useAuth);

const renderAddProperty = (ownerVerified: boolean | undefined) => {
  mockedUseAuth.mockReturnValue({
    user: { _id: 'landlord-1', name: 'Landlord Example', email: 'landlord@example.test', role: 'owner', ownerVerified },
    activeProfile: { id: 'landlord-profile', name: 'Landlord Example', type: 'owner', status: 'active' },
  } as unknown as ReturnType<typeof useAuth>);

  return render(<MemoryRouter><AddProperty /></MemoryRouter>);
};

describe('AddProperty landlord verification gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.begin.mockResolvedValue(true);
    mocks.addProperty.mockResolvedValue({ property: { _id: 'property-1' }, message: 'Saved' });
  });

  it('does not mount the property form for an unverified landlord and links to KYC', () => {
    renderAddProperty(false);

    expect(screen.queryByRole('form', { name: 'Property form' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Owner verification required' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to verification' })).toHaveAttribute('href', '/dashboard/landlord/settings/verification');
  });

  it('does not allow property creation when verification status is missing', () => {
    renderAddProperty(undefined);

    expect(screen.queryByRole('form', { name: 'Property form' })).not.toBeInTheDocument();
  });

  it('shows the property form for a verified landlord', () => {
    renderAddProperty(true);

    expect(screen.getByRole('form', { name: 'Property form' })).toBeInTheDocument();
  });

  it('sends explicit save_draft for drafts and omits the action when submitting for review', async () => {
    const user = userEvent.setup();
    renderAddProperty(true);
    await user.click(screen.getByRole('button', { name: 'Mock save draft' }));
    expect(mocks.addProperty).toHaveBeenLastCalledWith('landlord-1', expect.objectContaining({ publicationAction: 'save_draft' }));

    await user.click(screen.getByRole('button', { name: 'Mock submit for review' }));
    const submitBody = mocks.addProperty.mock.calls[1]?.[1];
    expect(submitBody).not.toHaveProperty('publicationAction');
  });

  it('binds step-up to the exact create body sent by the listing API', async () => {
    const user = userEvent.setup();
    mocks.addProperty.mockRejectedValueOnce(new ApiRequestError('Step-up required', { status: 403, code: 'AUTH_STEP_UP_REQUIRED' }));
    renderAddProperty(true);
    await user.click(screen.getByRole('button', { name: 'Mock submit for review' }));
    expect(mocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      path: '/api/properties',
      body: { canonicalFields: { headline: 'Review headline' } },
    }));
  });

  it('confirms staged documents before creating even a draft and refreshes owner detail', async () => {
    renderAddProperty(true);
    await userEvent.click(screen.getByRole('button', { name: 'Save with document' }));
    const action = mocks.begin.mock.calls[0][0];
    expect(action).toMatchObject({ method: 'POST', path: '/api/properties', body: {
      publicationAction: 'save_draft', titleDocuments: [{ assetId: 'asset-1', documentType: 'registered_survey', accessPolicy: { mode: 'private' } }],
    } });
    expect(mocks.addProperty).not.toHaveBeenCalled();
    await act(async () => { await action.execute('verified', action.body); });
    expect(mocks.addProperty).toHaveBeenCalledWith('landlord-1', action.body, 'verified');
    expect(mocks.ownerDetail).toHaveBeenCalledWith('property-1');
  });

  it('refreshes staged assets after an unavailable-asset response', async () => {
    mocks.addProperty.mockRejectedValueOnce(new ApiRequestError('Unavailable', { status: 409, code: 'CONFLICT_DOCUMENT_ASSET_UNAVAILABLE' }));
    mocks.assets.mockResolvedValue({ assets: [], truncated: false });
    renderAddProperty(true);
    await userEvent.click(screen.getByRole('button', { name: 'Save with document' }));
    const action = mocks.begin.mock.calls[0][0];
    await act(async () => { await expect(action.execute('verified', action.body)).rejects.toThrow(); });
    expect(mocks.assets).toHaveBeenCalledWith('landlord-profile');
    expect(screen.getByRole('button', { name: 'Use refreshed document list' })).toBeInTheDocument();
  });
});
