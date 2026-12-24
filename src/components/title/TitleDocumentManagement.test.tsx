import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { titleDocumentService } from '../../services/titleDocumentService';
import type { ManagedTitleDocument } from '../../types';
import TitleDocumentManagement from './TitleDocumentManagement';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
const mocks = vi.hoisted(() => ({ stepUp: { begin: vi.fn(), complete: vi.fn(), cancel: vi.fn(), challenge: null, busy: false, error: null } }));
vi.mock('../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => mocks.stepUp }));
vi.mock('../../hooks/useTitleUploadContract', () => ({
  titleUploadBlocker: () => 'Unavailable',
  useTitleUploadContract: () => ({ profileId: 'profile-1', loading: false, refresh: vi.fn(),
    contract: { stagedUpload: { available: true, authenticatorEnabled: true,
      documentTypes: [{ key: 'registered_survey', label: 'Registered Survey Plan' }],
      file: { maxBytes: 52428800, allowedMimeTypes: ['application/pdf'] }, accessPolicy: { allowedModes: ['private'] } } } }),
}));
vi.mock('./TitleDocumentStaging', () => ({ TitleDocumentStaging: () => null }));

vi.mock('../../utils/titleUploadStepUp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/titleUploadStepUp')>();
  return { ...actual, digestTitleUpload: vi.fn().mockResolvedValue('a'.repeat(64)) };
});
vi.mock('../../services/titleDocumentService', () => ({
  titleDocumentService: {
    listManaged: vi.fn(),
    listAccessRequests: vi.fn(),
    updatePolicy: vi.fn(),
    analytics: vi.fn(),
    upload: vi.fn(),
    openViewer: vi.fn(),
  },
}));

const rejected: ManagedTitleDocument = {
  id: 'doc1',
  publicReference: 'RTQ-DOC-1',
  documentType: 'registered_survey',
  title: 'Registered Survey Plan',
  verificationStatus: 'rejected',
  verified: false,
  accessMode: 'paid_view_once',
  price: 5000,
  submissionVersion: 1,
  previousDocument: null,
  accessPolicy: { enabled: true, mode: 'paid_view_once', price: 5000 },
  submittedAt: '2026-07-23T10:00:00.000Z',
  rejectionReason: 'The seal is not legible.',
};

describe('TitleDocumentManagement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.stepUp.begin.mockReset().mockResolvedValue(true);
    vi.mocked(titleDocumentService.listManaged).mockResolvedValue([rejected]);
    vi.mocked(titleDocumentService.listAccessRequests).mockResolvedValue({
      requests: [],
      pagination: { page: 1, limit: 50, total: 0, pages: 0 },
    });
  });

  it('shows decisions for a requested document and binds approval with downloads disabled', async () => {
    vi.mocked(titleDocumentService.listAccessRequests).mockResolvedValue({ requests: [{
      id: 'request1', documentId: 'doc1', state: 'requested', version: 0, downloadsAllowed: false,
      requestedAt: '2026-07-23T10:00:00.000Z', requesterEmail: 'visitor@example.com',
    }], pagination: { page: 1, limit: 50, total: 1, pages: 1 } });
    render(<MemoryRouter><TitleDocumentManagement propertyId="prop1" sold={false} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(mocks.stepUp.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST', path: '/api/documents/doc1/grant',
      body: { requestId: 'request1', decision: 'approve', expectedVersion: 0, downloadsAllowed: false },
    }));
  });

  it('binds a rejected document resubmission to its file and metadata before upload', async () => {
    render(<MemoryRouter><TitleDocumentManagement propertyId="prop1" sold={false} /></MemoryRouter>);
    expect(await screen.findByText('The seal is not legible.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Submission version 1/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit a new version' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /replace|delete/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Submit a new version' }));
    expect(screen.getByRole('button', { name: 'Submit new vault record' })).toBeDisabled();
    expect(screen.getByLabelText(/Restricted file/)).toHaveAttribute('aria-required', 'true');
    fireEvent.change(screen.getByLabelText(/Restricted file/), { target: { files: [new File(['private'], 'title.pdf', { type: 'application/pdf' })] } });
    fireEvent.submit(screen.getByRole('button', { name: 'Submit new vault record' }).closest('form')!);
    await vi.waitFor(() => expect(mocks.stepUp.begin).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      path: '/api/documents/properties/prop1/title-upload',
      body: expect.objectContaining({ documentType: 'registered_survey', title: 'Registered Survey Plan', __stepUpFileSha256: 'a'.repeat(64) }),
    })));
    expect(titleDocumentService.upload).not.toHaveBeenCalled();
  });

  it('locks upload, resubmission, and policy editing after sale while retaining the document', async () => {
    render(<MemoryRouter><TitleDocumentManagement propertyId="prop1" sold /></MemoryRouter>);
    expect(await screen.findByText('Registered Survey Plan')).toBeInTheDocument();
    expect(screen.getByText(/property has been sold/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload a missing type' })).toBeDisabled();
    expect(screen.getByLabelText('Access policy for Registered Survey Plan')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Submit a new version' })).not.toBeInTheDocument();
  });
});
