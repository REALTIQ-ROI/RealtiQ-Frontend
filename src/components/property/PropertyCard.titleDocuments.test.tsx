import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { titleDocumentService } from '../../services/titleDocumentService';
import type { Property } from '../../types';
import PropertyCard from './PropertyCard';

const auth = vi.hoisted(() => ({ isAuthenticated: true, activeProfile: { id: 'buyer-profile', kind: 'buyer' } as { id: string; kind: string } | null }));
vi.mock('../../services/titleDocumentService', () => ({
  titleDocumentService: { listPublic: vi.fn(), listVisitorDocuments: vi.fn() },
}));
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => auth,
}));

const property: Property = {
  _id: 'property-1',
  publicReference: 'RTQ-PROP-1',
  title: 'Three-document home',
  price: 75_000_000,
  paymentTypes: ['outright', 'installment'],
  location: 'Lekki, Lagos',
  propertyType: 'house',
  bedrooms: 4,
  bathrooms: 4,
  description: 'A property with independently reviewed title documents.',
  squareFeet: 3000,
  media: [],
  status: 'available',
  titleVerification: { status: 'pending' },
  titleDocumentReferences: [
    { documentType: 'survey_plan', verificationStatus: 'published' },
    { documentType: 'certificate_of_occupancy', verificationStatus: 'approved' },
    { documentType: 'deed_of_assignment', verificationStatus: 'pending' },
  ],
};

describe('PropertyCard title-document summary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.isAuthenticated = true;
    auth.activeProfile = { id: 'buyer-profile', kind: 'buyer' };
  });

  it('renders the verified document count for mixed statuses', () => {
    render(
      <MemoryRouter>
        <PropertyCard property={property} />
      </MemoryRouter>,
    );

    expect(screen.getByText('2 of 3 Title Documents Verified')).toBeInTheDocument();
    expect(screen.queryByText('Title Document Not Verified')).not.toBeInTheDocument();
  });

  it('shows an approved title summary as verified when references are unavailable', () => {
    vi.mocked(titleDocumentService.listPublic).mockResolvedValue([]);
    render(
      <MemoryRouter>
        <PropertyCard property={{ ...property, titleVerification: { status: 'approved' }, titleDocumentReferences: undefined }} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Title Document Verified')).toBeInTheDocument();
    expect(screen.queryByText('Title Document Not Verified')).not.toBeInTheDocument();
  });

  it('uses the listing title status when the summary is missing', () => {
    vi.mocked(titleDocumentService.listPublic).mockResolvedValue([]);
    render(
      <MemoryRouter>
        <PropertyCard property={{ ...property, titleVerification: undefined, titleDocumentStatus: 'published', titleDocumentReferences: undefined }} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Title Document Verified')).toBeInTheDocument();
  });

  it('loads published document summaries for visitors when listing references are absent', async () => {
    auth.isAuthenticated = false;
    auth.activeProfile = null;
    vi.mocked(titleDocumentService.listVisitorDocuments).mockResolvedValue([{
      id: 'doc-1', documentType: 'registered_survey', title: 'Survey', verificationStatus: 'published',
      verified: true, accessMode: 'on_request', price: null,
    }]);
    render(<MemoryRouter><PropertyCard property={{ ...property, titleDocumentReferences: undefined }} /></MemoryRouter>);
    expect(await screen.findByText('Title Document Verified')).toBeInTheDocument();
    expect(titleDocumentService.listVisitorDocuments).toHaveBeenCalledWith('RTQ-PROP-1');
  });

  it('loads safe document metadata when the property list omits document references', async () => {
    vi.mocked(titleDocumentService.listPublic).mockResolvedValue([
      {
        id: 'doc-1',
        documentType: 'survey_plan',
        title: 'Survey Plan',
        verificationStatus: 'published',
        verified: true,
        accessMode: 'paid_view_once',
        price: 5000,
      },
      {
        id: 'doc-2',
        documentType: 'certificate_of_occupancy',
        title: 'Certificate of Occupancy',
        verificationStatus: 'approved',
        verified: true,
        accessMode: 'paid_view_multiple',
        price: 5000,
      },
      {
        id: 'doc-3',
        documentType: 'deed_of_assignment',
        title: 'Deed of Assignment',
        verificationStatus: 'pending',
        verified: false,
        accessMode: 'private',
        price: null,
      },
    ]);

    render(
      <MemoryRouter>
        <PropertyCard property={{ ...property, titleDocumentReferences: undefined }} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('2 of 2 Title Documents Verified')).toBeInTheDocument();
    expect(titleDocumentService.listPublic).toHaveBeenCalledWith('RTQ-PROP-1');
  });

  it('renders project and off-plan listing badges', () => {
    render(
      <MemoryRouter>
        <PropertyCard
          property={{
            ...property,
            listingType: 'off_plan',
            project: {
              _id: 'project-1',
              name: 'Palm Heights Estate',
              slug: 'palm-heights-estate',
              projectType: 'estate',
              status: 'ongoing',
              virtualTourProviderOverride: null,
            },
            offPlanSummary: {
              developmentStatus: 'foundation',
              constructionProgress: 15,
              expectedCompletionDate: '2027-12-01T00:00:00.000Z',
              installmentAvailable: true,
              minimumInitialDeposit: 13_000_000,
            },
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('Off-Plan')).toBeInTheDocument();
    expect(screen.getByText('Foundation')).toBeInTheDocument();
    expect(screen.getByText('15% complete')).toBeInTheDocument();
    expect(screen.getByText('Palm Heights Estate')).toBeInTheDocument();
  });
});
