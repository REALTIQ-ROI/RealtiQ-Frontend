import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { titleDocumentService } from '../../services/titleDocumentService';
import type { PublicTitleDocument, TitleDocumentAccessStatus } from '../../types';
import VisitorTitleDocuments from './VisitorTitleDocuments';

vi.mock('../../services/titleDocumentService', () => ({ titleDocumentService: {
  listVisitorDocuments: vi.fn(), visitorAccessStatus: vi.fn(), visitorRequestAccess: vi.fn(),
  visitorPayment: vi.fn(), persistPendingPayment: vi.fn(), clearPendingPayment: vi.fn(),
} }));

const doc: PublicTitleDocument = { id: 'doc1', title: 'Registered Survey', documentType: 'registered_survey',
  verificationStatus: 'published', verified: true, accessMode: 'on_request', price: null };
const status: TitleDocumentAccessStatus = { hasAccess: false, paymentRequired: false, price: null, canRequest: true, requestState: 'none' };
const mount = () => render(<MemoryRouter><VisitorTitleDocuments propertyId="p1" /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear();
  vi.mocked(titleDocumentService.listVisitorDocuments).mockResolvedValue([doc]);
  vi.mocked(titleDocumentService.visitorAccessStatus).mockResolvedValue(status);
});

describe('public document access', () => {
  it('hides private and unverified documents and asks for email only on request', async () => {
    vi.mocked(titleDocumentService.listVisitorDocuments).mockResolvedValue([doc, { ...doc, id: 'private', title: 'Private file', accessMode: 'private' }, { ...doc, id: 'pending', title: 'Pending file', verified: false }]);
    mount();
    const request = await screen.findByRole('button', { name: 'Request to view' });
    expect(screen.queryByText('Private file')).not.toBeInTheDocument();
    expect(screen.queryByText('Pending file')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Email address')).not.toBeInTheDocument();
    fireEvent.click(request);
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
  });

  it('restores the requested and approved states from the status endpoint after refresh', async () => {
    vi.mocked(titleDocumentService.visitorAccessStatus).mockResolvedValue({ ...status, canRequest: false, requestState: 'requested' });
    const view = mount();
    expect(await screen.findByText(/Waiting for the property owner/)).toBeInTheDocument();
    view.unmount();
    vi.mocked(titleDocumentService.visitorAccessStatus).mockResolvedValue({ ...status, hasAccess: true, canRequest: false, requestState: 'approved' });
    mount();
    expect(await screen.findByRole('button', { name: 'View document' })).toBeInTheDocument();
  });

  it('does not submit a second request after an uncertain network result and refresh', async () => {
    vi.mocked(titleDocumentService.visitorRequestAccess).mockRejectedValue(new Error('Network unavailable'));
    const view = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Request to view' }));
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'visitor@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    await screen.findByText(/could not confirm the result/);
    view.unmount(); mount();
    await screen.findByRole('button', { name: 'Check status' });
    expect(screen.queryByRole('button', { name: 'Request to view' })).not.toBeInTheDocument();
    await waitFor(() => expect(titleDocumentService.visitorRequestAccess).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(sessionStorage)).not.toContain('visitor@example.com');
  });
});
