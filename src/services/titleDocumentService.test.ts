import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { titleDocumentService } from './titleDocumentService';
import { buildTitleUploadStepUpBody } from '../utils/titleUploadStepUp';

vi.mock('../lib/axios', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/axios')>(),
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

describe('titleDocumentService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('uses browser credentials and only the email for public requests and payment', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ request: { id: 'r1', state: 'requested' }, hasAccess: false }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await titleDocumentService.visitorRequestAccess('doc1', 'visitor@example.com');
      await titleDocumentService.visitorPayment('doc1', 'visitor@example.com');
      for (const [url, options] of fetchMock.mock.calls) {
        expect(url).toMatch(/\/title-documents\/doc1\/(access-requests|initialize-view-payment)$/);
        expect(options.credentials).toBe('include');
        expect(options.headers).not.toHaveProperty('Authorization');
        expect(JSON.parse(options.body)).toEqual({ email: 'visitor@example.com' });
      }
    } finally { vi.unstubAllGlobals(); }
  });

  it('opens and ends public viewing with credentials and no account headers', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await titleDocumentService.openViewer('doc1', { guest: true });
      await titleDocumentService.endViewer('session1', { guest: true });
      for (const [, options] of fetchMock.mock.calls) {
        expect(options.credentials).toBe('include');
        expect(options.headers).not.toHaveProperty('Authorization');
        expect(options.headers).not.toHaveProperty('X-Profile-ID');
      }
    } finally { vi.unstubAllGlobals(); }
  });

  it('initializes title payment with empty body and request-bound step-up', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    await titleDocumentService.initializePayment('doc1', 'challenge-1');
    expect(api.post).toHaveBeenCalledWith(
      '/title-documents/doc1/initialize-view-payment',
      {},
      { headers: { 'X-Step-Up-Challenge': 'challenge-1', 'Cache-Control': 'no-store' } },
    );
  });

  it('uses the property-scoped title upload route and sends the exact bound multipart metadata', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { document: { _id: 'doc-1', documentType: 'survey_plan', title: 'Survey' }, riskDetected: false } });
    const file = new File(['private title bytes'], 'survey.pdf', { type: 'application/pdf' });
    const input = { file, documentType: 'survey_plan' as const, title: ' Survey ', accessPolicy: { enabled: false, mode: 'private' as const } };
    const body = buildTitleUploadStepUpBody({ documentType: input.documentType, title: 'Survey', accessPolicy: input.accessPolicy }, 'f'.repeat(64));
    await titleDocumentService.upload('prop-1', input, 'challenge-1', body, 'profile-1');
    expect(api.post).toHaveBeenCalledWith('/documents/properties/prop-1/title-upload', expect.any(FormData), { headers: { 'X-Step-Up-Challenge': 'challenge-1', 'X-Profile-ID': 'profile-1' } });
    const form = vi.mocked(api.post).mock.calls[0]?.[1] as FormData;
    expect(form.get('file')).toBe(file);
    expect(form.get('__stepUpFileSha256')).toBe('f'.repeat(64));
    expect(form.get('title')).toBe('Survey');
  });

  it('checks access without opening the viewer and disables caching', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { hasAccess: true, paymentRequired: false, price: 5000 } });
    await titleDocumentService.accessStatus('doc1');
    expect(api.get).toHaveBeenCalledWith('/title-documents/doc1/access-status', { headers: { 'Cache-Control': 'no-store' } });
    expect(api.post).not.toHaveBeenCalled();
  });

  it('updates policy with expected version, step-up and no client price', async () => {
    vi.mocked(api.patch).mockResolvedValue({
      data: { documentId: 'doc1', version: 3, accessPolicy: { enabled: true, mode: 'paid_view_multiple', price: 5000 } },
    });
    await titleDocumentService.updatePolicy('doc1', { expectedVersion: 2, accessPolicy: { enabled: true, mode: 'paid_view_multiple', buyerPassEnabled: true } }, 'challenge-2');
    expect(api.patch).toHaveBeenCalledWith('/title-documents/doc1/access-policy', {
      expectedVersion: 2,
      accessPolicy: { enabled: true, mode: 'paid_view_multiple', buyerPassEnabled: true },
    }, { headers: { 'X-Step-Up-Challenge': 'challenge-2' } });
  });

  it('fetches the returned content URL with the same login and profile as the open request', async () => {
    const blob = new Blob(['pdf'], { type: 'application/pdf' });
    const scope = { token: 'login-token', profileId: 'profile-1' };
    const headers = { Authorization: 'Bearer login-token', 'X-Profile-ID': 'profile-1', 'Cache-Control': 'no-store' };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true, blob: async () => blob,
      headers: new Headers({ 'content-type': 'application/pdf', 'x-document-version-id': 'version-1', 'x-document-submission-version': '1', 'x-document-content-sha256': 'a'.repeat(64) }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    const controller = new AbortController();
    await titleDocumentService.openViewer('doc1', scope, controller.signal);
    expect(api.post).toHaveBeenCalledWith('/title-documents/doc1/open-viewer', {}, { headers, signal: controller.signal });
    const result = await titleDocumentService.fetchViewerContent('/api/title-document-viewer/token/content', scope, controller.signal);
    expect(fetchMock).toHaveBeenCalledWith(new URL('/api/title-document-viewer/token/content', window.location.origin).href, {
      headers, signal: controller.signal, credentials: 'include', cache: 'no-store', redirect: 'error',
    });
    expect(result).toMatchObject({ documentVersionId: 'version-1', submissionVersion: 1, contentSha256: 'a'.repeat(64) });
    expect(result.blob.type).toBe('application/pdf');
    vi.unstubAllGlobals();
  });

  it('rejects external storage URLs and unsupported routes before fetching', async () => {
    const scope = { token: 'login-token', profileId: 'profile-1' };
    await expect(titleDocumentService.fetchViewerContent('https://storage.example/private.pdf', scope)).rejects.toThrow(
      'invalid content route',
    );
    await expect(titleDocumentService.fetchViewerContent('/api/admin/users', scope)).rejects.toThrow('invalid content route');
    await expect(titleDocumentService.fetchViewerContent('/api/title-document-viewer/token/content?download=1', scope)).rejects.toThrow('invalid content route');
  });

  it.each(['DOCUMENT_SESSION_INVALID', 'DOCUMENT_SESSION_EXPIRED', 'DOCUMENT_SESSION_FORBIDDEN', 'CONFLICT_DOCUMENT_SESSION', 'AUTH_REQUIRED'])('handles %s before reading file bytes', async code => {
    const response = new Response(JSON.stringify({ code, message: 'safe message' }), { status: 403, headers: { 'x-request-id': 'request-1' } });
    const blob = vi.spyOn(response, 'blob');
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    await expect(titleDocumentService.fetchViewerContent('/api/title-document-viewer/token/content', { token: 'login', profileId: 'profile' }))
      .rejects.toMatchObject({ code, requestId: 'request-1' });
    expect(blob).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
