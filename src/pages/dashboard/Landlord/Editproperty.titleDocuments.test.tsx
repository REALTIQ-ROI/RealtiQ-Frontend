import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Editproperty from './Editproperty';
import { ApiRequestError } from '../../../lib/axios';

const mocks = vi.hoisted(() => ({ begin: vi.fn(), update: vi.fn(), ownerDetail: vi.fn(), assets: vi.fn() }));
const docs = [{ assetId: 'asset-1', documentType: 'registered_survey', accessPolicy: { mode: 'private' } }];
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ activeProfile: { id: 'profile-1' } }) }));
vi.mock('../../../contexts/PropertiesContext', () => ({ useProperties: () => ({ updateProperty: mocks.update }) }));
vi.mock('../../../services/propertyService', () => ({ propertyService: { getPropertyOwnerDetail: mocks.ownerDetail } }));
vi.mock('../../../services/titleUploadService', () => ({ titleUploadService: { assets: mocks.assets } }));
vi.mock('../../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => ({ begin: mocks.begin, challenge: null, busy: false, cancel: vi.fn(), complete: vi.fn() }) }));
vi.mock('../../../components/layout/LandlordPortalLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../../components/auth/StepUpDialog', () => ({ default: () => null }));
vi.mock('../../../components/title/TitleDocumentManagement', () => ({ default: () => null }));
vi.mock('../../../components/property/PropertyProjectAssociation', () => ({ default: () => null }));
vi.mock('../../../components/property/PropertyForm', () => ({ default: ({ onSubmit, submissionBlocked }: { onSubmit: (body: object) => Promise<unknown>; submissionBlocked?: boolean }) =>
  <button disabled={submissionBlocked} onClick={() => void onSubmit({ expectedVersion: 4, publicationAction: 'save_draft', titleDocuments: docs })}>Save with staged documents</button> }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const property = { _id: '66c0f5f4c1a1e8a0d1a1a111', publicReference: 'RTQ-PROP-00000001', version: 4, status: 'available' };
const renderEdit = () => render(<MemoryRouter initialEntries={['/edit/RTQ-PROP-00000001']}><Routes><Route path="/edit/:id" element={<Editproperty />} /><Route path="/dashboard/landlord/property-details/:id" element={<p>Property details</p>} /></Routes></MemoryRouter>);

describe('editing with staged title documents', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.ownerDetail.mockResolvedValue({ property, titleDocuments: [] });
    mocks.assets.mockResolvedValue({ assets: [], truncated: false });
    mocks.begin.mockResolvedValue(true);
    mocks.update.mockResolvedValue(property);
  });
  it('binds the complete PATCH to the internal ID and refreshes owner detail after confirmation', async () => {
    renderEdit();
    fireEvent.click(await screen.findByRole('button', { name: 'Save with staged documents' }));
    const action = mocks.begin.mock.calls[0][0];
    expect(action).toMatchObject({ method: 'PATCH', path: `/api/properties/${property._id}`, body: {
      expectedVersion: 4, publicationAction: 'save_draft', titleDocuments: docs,
    } });
    expect(mocks.update).not.toHaveBeenCalled();
    await act(async () => { await action.execute('verified', action.body); });
    expect(mocks.update).toHaveBeenCalledWith(property._id, action.body, 'verified');
    expect(mocks.ownerDetail).toHaveBeenLastCalledWith(property._id);
    expect(await screen.findByText('Property details')).toBeInTheDocument();
  });
  it('blocks repeat submission after an uncertain result until both resources are refreshed', async () => {
    mocks.update.mockRejectedValue(new ApiRequestError('Request timed out', { status: 503 }));
    renderEdit();
    fireEvent.click(await screen.findByRole('button', { name: 'Save with staged documents' }));
    const action = mocks.begin.mock.calls[0][0];
    await act(async () => { await expect(action.execute('verified', action.body)).rejects.toThrow(); });
    expect(mocks.assets).toHaveBeenCalledWith('profile-1');
    expect(mocks.ownerDetail).toHaveBeenLastCalledWith(property._id);
    expect(screen.getByRole('button', { name: 'Save with staged documents' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Use refreshed document list' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save with staged documents' })).toBeEnabled());
  });
});
