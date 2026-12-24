import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ownershipService } from '../../../services/ownershipService';
import { propertyService } from '../../../services/propertyService';
import { titleDocumentService } from '../../../services/titleDocumentService';
import PropertyDetails from './PropertyDetails';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('../../../components/layout/BuyerPortalLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('../../../services/ownershipService', () => ({
  ownershipService: { getMyOwnedProperties: vi.fn() },
}));
vi.mock('../../../services/propertyService', () => ({
  propertyService: { getPropertyOwnerDetail: vi.fn() },
}));
vi.mock('../../../services/titleDocumentService', () => ({
  titleDocumentService: {
    openViewer: vi.fn(),
    accessStatus: vi.fn(),
    initializePayment: vi.fn(),
  },
}));

const ViewerDestination = () => {
  const location = useLocation();
  const state = location.state as { returnPath?: string };
  return <div>Viewer destination {state.returnPath}</div>;
};

describe('purchased property title documents', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('token', 'login-1');
    localStorage.setItem('activeProfileId', 'profile-1');
    vi.mocked(ownershipService.getMyOwnedProperties).mockResolvedValue([]);
    vi.mocked(propertyService.getPropertyOwnerDetail).mockResolvedValue({
      property: {
        _id: 'prop1',
        publicReference: 'RTQ-PROP-1',
        title: 'Purchased Home',
        price: 100000000,
        paymentTypes: ['outright', 'installment'],
        location: 'Lekki',
        propertyType: 'house',
        bedrooms: 3,
        bathrooms: 3,
        description: 'Owned property',
        squareFeet: 2500,
        media: [],
        status: 'sold',
        virtualTourProviderOverride: null,
        virtualTour: {
          available: false,
          resolvedProvider: null,
          preferredProvider: null,
          fallbackUsed: false,
          providers: {
            realsee: { configured: false, available: false, enabled: false, status: 'not_configured' },
            matterport: { configured: false, available: false, enabled: false, status: 'not_configured' },
          },
          capabilities: { panorama: false, model3D: false, floorPlan: false, measurements: false, roomLabels: false, guidedTour: false, tags: false },
        },
        titleDocumentReferences: [{
          publicReference: 'RTQ-DOC-1',
          documentType: 'survey_plan',
          verificationStatus: 'published',
          publicVerificationId: 'RTQ-TV-2026-000001',
        }],
      },
      titleDocuments: [{
        _id: 'doc1',
        publicReference: 'RTQ-DOC-1',
        title: 'Survey Plan',
        documentType: 'survey_plan',
        category: 'title_document',
      }],
    });
  });

  it('opens an owned title document directly without access checks or payment', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard/buyer/property-details/RTQ-PROP-1']}>
        <Routes>
          <Route path="/dashboard/buyer/property-details/:id" element={<PropertyDetails />} />
          <Route path="/protected-title-viewer" element={<ViewerDestination />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Survey Plan')).toBeInTheDocument();
    expect(screen.getByText(/without another payment/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /RTQ-TV-2026-000001/i })).toHaveAttribute(
      'href',
      '/title-verification/RTQ-TV-2026-000001',
    );
    await userEvent.click(screen.getByRole('button', { name: 'View title document' }));

    expect(titleDocumentService.openViewer).not.toHaveBeenCalled();
    expect(titleDocumentService.accessStatus).not.toHaveBeenCalled();
    expect(titleDocumentService.initializePayment).not.toHaveBeenCalled();
    expect(await screen.findByText(/Viewer destination.*dashboard\/buyer\/property-details\/RTQ-PROP-1/i)).toBeInTheDocument();
  });
});
