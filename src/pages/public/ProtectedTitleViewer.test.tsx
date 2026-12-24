import { act, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../lib/axios';
import { titleDocumentService } from '../../services/titleDocumentService';
import type { ViewerSession } from '../../types';
import { queueTitleViewer, queueVisitorTitleViewer } from '../../utils/titleViewerIntent';
import ProtectedTitleViewer from './ProtectedTitleViewer';

const auth = vi.hoisted(() => ({ token: 'login-1' as string | null, activeProfile: { id: 'profile-1' } as { id: string; kind?: string } | null, isLoading: false }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../components/layout/PublicLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../components/title/ProtectedPdfCanvas', () => ({ default: () => <canvas aria-label="PDF page" /> }));
vi.mock('../../services/titleDocumentService', () => ({
  titleDocumentService: { openViewer: vi.fn(), fetchViewerContent: vi.fn(), endViewer: vi.fn().mockResolvedValue(undefined),
    accessStatus: vi.fn(), visitorAccessStatus: vi.fn() },
}));

const session: ViewerSession = {
  sessionToken: 'private-session', contentUrl: '/api/title-document-viewer/private-session/content',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  documentVersion: { versionId: 'v1', submissionVersion: 1, contentHash: 'a'.repeat(64) },
  watermark: { heading: 'REALTIQ PROTECTED DOCUMENT', viewer: 'Owner', property: 'Property 1', timestamp: 'Today' },
  controls: { download: false, print: false },
};
let viewerIntent: string | undefined;
const queueAccount = (id: string) => { viewerIntent = queueTitleViewer(id); };
const queueVisitor = (id: string) => { viewerIntent = queueVisitorTitleViewer(id); };
const renderViewer = (strict = false) => {
  const tree = <MemoryRouter initialEntries={[{ pathname: '/protected-title-viewer', state: { viewerIntent, documentId: 'doc1', propertyId: 'p1' } }]}>
    <Routes><Route path="/protected-title-viewer" element={<ProtectedTitleViewer />} /></Routes>
  </MemoryRouter>;
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
};
const content = { blob: new Blob(['image'], { type: 'image/png' }), contentType: 'image/png', documentVersionId: 'v1', submissionVersion: 1, contentSha256: 'a'.repeat(64) };
const createUrl = vi.fn(() => 'blob:protected');
const revokeUrl = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  viewerIntent = undefined;
  auth.token = 'login-1'; auth.activeProfile = { id: 'profile-1' };
  auth.isLoading = false;
  localStorage.setItem('token', 'login-1'); localStorage.setItem('activeProfileId', 'profile-1');
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }));
  vi.mocked(titleDocumentService.openViewer).mockResolvedValue(session);
  vi.mocked(titleDocumentService.fetchViewerContent).mockResolvedValue(content);
  vi.mocked(titleDocumentService.accessStatus).mockResolvedValue({ hasAccess: true } as Awaited<ReturnType<typeof titleDocumentService.accessStatus>>);
  vi.mocked(titleDocumentService.visitorAccessStatus).mockResolvedValue({ hasAccess: true } as Awaited<ReturnType<typeof titleDocumentService.visitorAccessStatus>>);
});
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe('ProtectedTitleViewer', () => {
  it('explains the identity requirement for staff without retrying as a visitor', async () => {
    auth.activeProfile = { id: 'profile-1', kind: 'staff' };
    vi.mocked(titleDocumentService.openViewer).mockRejectedValue(new ApiRequestError('Current verified identity is required for protected documents.', { code: 'AUTH_KYC_REQUIRED', requestId: 'req-staff' }));
    queueAccount('doc1');
    renderViewer();
    expect(await screen.findByRole('alert')).toHaveTextContent('staff account');
    expect(screen.getByRole('alert')).toHaveTextContent('req-staff');
    expect(screen.getByRole('link', { name: 'Contact support' })).toBeInTheDocument();
    expect(titleDocumentService.openViewer).toHaveBeenCalledTimes(1);
    expect(titleDocumentService.fetchViewerContent).not.toHaveBeenCalled();
  });

  it('links other profiles to identity verification when required', async () => {
    auth.activeProfile = { id: 'profile-1', kind: 'buyer' };
    vi.mocked(titleDocumentService.openViewer).mockRejectedValue(new ApiRequestError('Identity required.', { code: 'AUTH_KYC_REQUIRED' }));
    queueAccount('doc1');
    renderViewer();
    expect(await screen.findByRole('link', { name: 'Check identity verification' })).toHaveAttribute('href', '/dashboard/verification');
  });
  it('keeps the handoff while the selected profile is loading', async () => {
    queueAccount('doc1');
    auth.activeProfile = null;
    auth.isLoading = true;
    const view = renderViewer(true);
    expect(screen.getByRole('status')).toHaveTextContent('Loading protected content');
    expect(titleDocumentService.openViewer).not.toHaveBeenCalled();
    auth.activeProfile = { id: 'profile-1' };
    auth.isLoading = false;
    view.rerender(<StrictMode><MemoryRouter initialEntries={[{ pathname: '/protected-title-viewer', state: { viewerIntent, documentId: 'doc1', propertyId: 'p1' } }]}>
      <Routes><Route path="/protected-title-viewer" element={<ProtectedTitleViewer />} /></Routes>
    </MemoryRouter></StrictMode>);
    expect(await screen.findByAltText('Protected title document')).toBeInTheDocument();
    expect(titleDocumentService.openViewer).toHaveBeenCalledTimes(1);
  });

  it('opens once, displays the authenticated Blob and clears it on close', async () => {
    queueAccount('doc1');
    const view = renderViewer(true);
    expect(await screen.findByAltText('Protected title document')).toHaveAttribute('src', 'blob:protected');
    const scope = { token: 'login-1', profileId: 'profile-1' };
    expect(titleDocumentService.openViewer).toHaveBeenCalledTimes(1);
    expect(titleDocumentService.openViewer).toHaveBeenCalledWith('doc1', scope, expect.any(AbortSignal));
    expect(titleDocumentService.fetchViewerContent).toHaveBeenCalledWith(session.contentUrl, scope, expect.any(AbortSignal));
    expect(screen.getAllByText(/REALTIQ PROTECTED DOCUMENT.*Owner.*Property 1/).length).toBeGreaterThan(0);
    expect(view.container.querySelector('iframe, object, embed')).toBeNull();
    expect(document.body.textContent).not.toContain(session.sessionToken);
    view.unmount();
    expect(revokeUrl).toHaveBeenCalledWith('blob:protected');
    await waitFor(() => expect(titleDocumentService.endViewer).toHaveBeenCalledWith(session.sessionToken, scope));
  });

  it('renders PDFs through the canvas component', async () => {
    vi.mocked(titleDocumentService.fetchViewerContent).mockResolvedValue({ ...content, contentType: 'application/pdf' });
    queueAccount('doc1');
    const view = renderViewer();
    expect(await screen.findByLabelText('PDF page')).toBeInTheDocument();
    expect(view.container.querySelector('iframe, object, embed')).toBeNull();
  });

  it('shares an in-flight opening when the viewer remounts during navigation', async () => {
    let resolve!: (value: ViewerSession) => void;
    vi.mocked(titleDocumentService.openViewer).mockReturnValue(new Promise(done => { resolve = done; }));
    queueAccount('doc1');
    const first = renderViewer();
    await waitFor(() => expect(titleDocumentService.openViewer).toHaveBeenCalledTimes(1));
    first.unmount();
    const second = renderViewer(true);
    await act(async () => resolve(session));
    expect(await screen.findByAltText('Protected title document')).toBeInTheDocument();
    expect(titleDocumentService.openViewer).toHaveBeenCalledTimes(1);
    second.unmount();
    await waitFor(() => expect(titleDocumentService.endViewer).toHaveBeenCalledTimes(1));
  });

  it.each(['DOCUMENT_SESSION_INVALID', 'DOCUMENT_SESSION_EXPIRED', 'DOCUMENT_SESSION_FORBIDDEN', 'CONFLICT_DOCUMENT_SESSION'])(
    'discards %s without opening or fetching again', async code => {
      vi.mocked(titleDocumentService.fetchViewerContent).mockRejectedValue(new ApiRequestError('Session unavailable.', { code, requestId: 'req-1' }));
      queueAccount('doc1');
      renderViewer();
      expect(await screen.findByRole('alert')).toHaveTextContent('Session unavailable.');
      expect(screen.getByRole('alert')).toHaveTextContent('req-1');
      expect(titleDocumentService.openViewer).toHaveBeenCalledTimes(1);
      expect(titleDocumentService.fetchViewerContent).toHaveBeenCalledTimes(1);
      expect(titleDocumentService.endViewer).not.toHaveBeenCalled();
    },
  );

  it('aborts on sign-out and ignores a late content response', async () => {
    let resolve!: (value: typeof content) => void;
    vi.mocked(titleDocumentService.fetchViewerContent).mockReturnValue(new Promise(done => { resolve = done; }));
    queueAccount('doc1');
    renderViewer();
    await waitFor(() => expect(titleDocumentService.fetchViewerContent).toHaveBeenCalled());
    const signal = vi.mocked(titleDocumentService.fetchViewerContent).mock.calls[0][2]!;
    act(() => { window.dispatchEvent(new Event('realtiq:session-changed')); });
    await waitFor(() => expect(signal.aborted).toBe(true));
    await act(async () => resolve(content));
    expect(screen.queryByAltText('Protected title document')).not.toBeInTheDocument();
    expect(createUrl).not.toHaveBeenCalled();
  });

  it('does not open an existing intent under a different profile', async () => {
    queueAccount('doc1');
    auth.activeProfile = { id: 'profile-2' };
    localStorage.setItem('activeProfileId', 'profile-2');
    renderViewer();
    expect(await screen.findByRole('alert')).toHaveTextContent('Your access changed');
    await act(async () => {});
    expect(titleDocumentService.openViewer).not.toHaveBeenCalled();
    expect(titleDocumentService.fetchViewerContent).not.toHaveBeenCalled();
  });

  it('automatically checks access and opens after a lost handoff', async () => {
    renderViewer(true);
    expect(await screen.findByAltText('Protected title document')).toBeInTheDocument();
    expect(titleDocumentService.accessStatus).toHaveBeenCalledTimes(1);
    expect(titleDocumentService.openViewer).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'View document' })).not.toBeInTheDocument();
  });

  it('does not open a session when the automatic access check is denied', async () => {
    vi.mocked(titleDocumentService.accessStatus).mockResolvedValue({ hasAccess: false } as Awaited<ReturnType<typeof titleDocumentService.accessStatus>>);
    renderViewer();
    expect(await screen.findByRole('alert')).toHaveTextContent('Access is no longer available');
    expect(titleDocumentService.openViewer).not.toHaveBeenCalled();
  });

  it('opens an approved public document using browser credentials without account headers', async () => {
    auth.token = null; auth.activeProfile = null;
    localStorage.removeItem('token'); localStorage.removeItem('activeProfileId');
    queueVisitor('doc1');
    renderViewer(true);
    expect(await screen.findByAltText('Protected title document')).toBeInTheDocument();
    expect(titleDocumentService.openViewer).toHaveBeenCalledWith('doc1', { guest: true }, expect.any(AbortSignal));
    expect(titleDocumentService.fetchViewerContent).toHaveBeenCalledWith(session.contentUrl, { guest: true }, expect.any(AbortSignal));
  });

  it('aborts an in-flight open when the selected profile changes', async () => {
    let resolve!: (value: ViewerSession) => void;
    vi.mocked(titleDocumentService.openViewer).mockReturnValue(new Promise(done => { resolve = done; }));
    queueAccount('doc1');
    const view = renderViewer();
    await waitFor(() => expect(titleDocumentService.openViewer).toHaveBeenCalled());
    const signal = vi.mocked(titleDocumentService.openViewer).mock.calls[0][2]!;
    auth.activeProfile = { id: 'profile-2' };
    localStorage.setItem('activeProfileId', 'profile-2');
    view.rerender(<MemoryRouter initialEntries={[{ pathname: '/protected-title-viewer', state: { viewerIntent, documentId: 'doc1', propertyId: 'p1' } }]}>
      <Routes><Route path="/protected-title-viewer" element={<ProtectedTitleViewer />} /></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(signal.aborted).toBe(true));
    await act(async () => resolve(session));
    expect(titleDocumentService.fetchViewerContent).not.toHaveBeenCalled();
    expect(titleDocumentService.openViewer).toHaveBeenCalledTimes(1);
  });
});
