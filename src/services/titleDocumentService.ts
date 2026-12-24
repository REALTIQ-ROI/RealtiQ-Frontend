import api, { ApiRequestError } from '../lib/axios';
import { userFacingMessage } from '../lib/userFacingMessage';
import { buildBoundTitleUploadFormData, type TitleUploadStepUpBody } from '../utils/titleUploadStepUp';
import type {
  ManagedTitleDocument,
  PublicTitleDocument,
  TitleDocumentAccessStatus,
  TitleDocumentAnalytics,
  TitleDocumentPolicyMode,
  TitleDocumentType,
  ViewerSession,
} from '../types';

const PENDING_DOCUMENT_ID_KEY = 'realtiq.pendingTitleDocumentId';
const PENDING_PROPERTY_ID_KEY = 'realtiq.pendingTitleDocumentPropertyId';
const PENDING_REFERENCE_KEY = 'realtiq.pendingTitleDocumentReference';
const PENDING_PROFILE_ID_KEY = 'realtiq.pendingTitleDocumentProfileId';

export interface UploadPropertyTitleDocumentInput {
  file: File;
  documentType: TitleDocumentType;
  title: string;
  accessPolicy: {
    enabled?: boolean;
    mode: TitleDocumentPolicyMode;
  };
}

export interface InitializeTitleDocumentPaymentResponse {
  existing: boolean;
  purchaseState: string;
  hasAccess: boolean;
  nextAction?: 'redirect_to_provider' | string;
  redirectUrl?: string | null;
  reference?: string | null;
  amountMinor?: number;
  currency?: string;
  expiresAt?: string | null;
  mode?: string;
  access?: Record<string, unknown> | null;
  checkout?: {
    id?: string;
    state?: string;
    jobState?: string;
    paymentState?: string;
    reference?: string;
    amountMinor?: number;
    currency?: string;
    checkoutUrl?: string | null;
    expiresAt?: string | null;
    attempts?: number;
    nextAttemptAt?: string | null;
    errorCode?: string | null;
  } | null;
}

export interface TitleDocumentAccessRequest {
  requesterEmail?: string;
  id: string;
  documentId: string;
  propertyId?: string;
  projectId?: string | null;
  state: 'pending' | 'approved' | 'declined' | 'revoked' | 'expired' | string;
  requestedAt: string;
  decidedAt?: string | null;
  revokedAt?: string | null;
  expiresAt?: string | null;
  downloadsAllowed: boolean;
  version: number;
}
export interface TitleDocumentAccessRequestsPage {
  requests: TitleDocumentAccessRequest[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface UploadPropertyTitleDocumentResponse {
  document: {
    _id: string;
    publicReference?: string;
    documentType: TitleDocumentType;
    title: string;
    titleVerificationId?: string;
  };
  verification?: {
    verificationId: string;
    document: string;
    documentType: TitleDocumentType;
    status: string;
    verificationVersion: number;
    previousVerification?: string;
  };
  verificationExisting?: boolean;
  nextAction?: string | null;
  verificationErrorCode?: string | null;
  riskDetected?: boolean;
}

export type TitleViewerScope = { token: string; profileId: string; guest?: false } | { guest: true };

// Public document requests carry only the browser-managed credentials.
async function publicDocumentRequest<T>(path: string, method: 'GET' | 'POST', body?: unknown, signal?: AbortSignal): Promise<T> {
  const base = String(api.defaults?.baseURL ?? '/api').replace(/\/$/, '');
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, { method, credentials: 'include', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch (raw) { if (signal?.aborted) throw raw; throw new ApiRequestError('The request could not be confirmed. Check its status before trying again.', {}); }
  if (!response.ok) throw await viewerContentError(response);
  return await response.json() as T;
}

const protectedContentUrl = (contentUrl: string): string => {
  if (typeof contentUrl !== 'string') {
    throw new Error('The protected viewer returned an invalid content route.');
  }
  const apiOrigin = new URL(api.defaults?.baseURL ?? '/api', window.location.origin).origin;
  let parsed: URL;
  try { parsed = new URL(contentUrl, apiOrigin); }
  catch { throw new Error('The protected viewer returned an invalid content route.'); }
  if (![window.location.origin, apiOrigin].includes(parsed.origin) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('The protected viewer returned an invalid content route.');
  }
  if (!/^\/(?:api\/)?title-document-viewer\/[^/]+\/content$/.test(parsed.pathname)) throw new Error('The protected viewer returned an invalid content route.');
  return parsed.href;
};

const viewerHeaders = (scope: TitleViewerScope): Record<string, string> => scope.guest ? {} : ({
  Authorization: `Bearer ${scope.token}`, 'X-Profile-ID': scope.profileId, 'Cache-Control': 'no-store',
});

const viewerContentError = async (response: Response): Promise<ApiRequestError> => {
  let payload: { code?: string; message?: string; requestId?: string } = {};
  try {
    const parsed: unknown = JSON.parse(await response.text());
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as typeof payload;
  } catch { /* Use a safe fallback. */ }
  const messages: Record<string, string> = {
    AUTH_REQUIRED: 'Sign in again to view this document.',
    DOCUMENT_SESSION_INVALID: 'This viewer session is no longer valid. Return to the document to check your access.',
    DOCUMENT_SESSION_EXPIRED: 'This viewer session has expired. Return to the document to check your access.',
    DOCUMENT_SESSION_FORBIDDEN: 'This viewer session belongs to a different profile or sign-in session.',
    CONFLICT_DOCUMENT_SESSION: 'This viewer session can no longer be used. Return to the document to check your access.',
  };
  const code = typeof payload.code === 'string' ? payload.code : undefined;
  const message = (code && messages[code]) || userFacingMessage(typeof payload.message === 'string' ? payload.message : '', {
    code, fallback: 'The protected document could not be loaded. Check your access and try again.',
  });
  const reference = response.headers.get('x-request-id') ?? payload.requestId;
  const requestId = typeof reference === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(reference) ? reference : undefined;
  return new ApiRequestError(message, { status: response.status, code, requestId });
};

export const titleDocumentService = {
  persistPendingPayment(documentId: string, propertyId: string, reference?: string, profileId?: string): void {
    // These are short-lived return-flow identifiers, not payment/session credentials.
    sessionStorage.setItem(PENDING_DOCUMENT_ID_KEY, documentId);
    sessionStorage.setItem(PENDING_PROPERTY_ID_KEY, propertyId);
    if (reference) sessionStorage.setItem(PENDING_REFERENCE_KEY, reference);
    else sessionStorage.removeItem(PENDING_REFERENCE_KEY);
    if (profileId) sessionStorage.setItem(PENDING_PROFILE_ID_KEY, profileId);
    else sessionStorage.removeItem(PENDING_PROFILE_ID_KEY);
  },

  getPendingPayment(): { documentId: string | null; propertyId: string | null; reference: string | null; profileId: string | null } {
    return {
      documentId: sessionStorage.getItem(PENDING_DOCUMENT_ID_KEY),
      propertyId: sessionStorage.getItem(PENDING_PROPERTY_ID_KEY),
      reference: sessionStorage.getItem(PENDING_REFERENCE_KEY),
      profileId: sessionStorage.getItem(PENDING_PROFILE_ID_KEY),
    };
  },

  clearPendingPayment(): void {
    sessionStorage.removeItem(PENDING_DOCUMENT_ID_KEY);
    sessionStorage.removeItem(PENDING_PROPERTY_ID_KEY);
    sessionStorage.removeItem(PENDING_REFERENCE_KEY);
    sessionStorage.removeItem(PENDING_PROFILE_ID_KEY);
  },

  async listPublic(propertyId: string): Promise<PublicTitleDocument[]> {
    const { data } = await api.get<PublicTitleDocument[]>(`/properties/${encodeURIComponent(propertyId)}/title-documents`, { headers: { 'Cache-Control': 'no-store' } });
    return data;
  },

  async listVisitorDocuments(propertyId: string): Promise<PublicTitleDocument[]> {
    return publicDocumentRequest(`/properties/${encodeURIComponent(propertyId)}/title-documents`, 'GET');
  },
  async visitorAccessStatus(documentId: string, signal?: AbortSignal): Promise<TitleDocumentAccessStatus> {
    return publicDocumentRequest(`/title-documents/${encodeURIComponent(documentId)}/access-status`, 'GET', undefined, signal);
  },
  async visitorRequestAccess(documentId: string, email: string): Promise<TitleDocumentAccessRequest> {
    const result = await publicDocumentRequest<{ request: TitleDocumentAccessRequest }>(`/title-documents/${encodeURIComponent(documentId)}/access-requests`, 'POST', { email });
    return result.request;
  },
  async visitorPayment(documentId: string, email: string): Promise<InitializeTitleDocumentPaymentResponse> {
    return publicDocumentRequest(`/title-documents/${encodeURIComponent(documentId)}/initialize-view-payment`, 'POST', { email });
  },

  async listManaged(propertyId: string): Promise<ManagedTitleDocument[]> {
    const { data } = await api.get<{ documents: ManagedTitleDocument[] }>(
      `/properties/${propertyId}/title-documents/manage`,
    );
    return data.documents;
  },

  async upload(propertyId: string, input: UploadPropertyTitleDocumentInput, challengeId: string, boundBody: TitleUploadStepUpBody, profileId: string): Promise<UploadPropertyTitleDocumentResponse> {
    const form = buildBoundTitleUploadFormData(input.file, boundBody);
    const { data } = await api.post<UploadPropertyTitleDocumentResponse>(
      `/documents/properties/${encodeURIComponent(propertyId)}/title-upload`,
      form,
      { headers: { 'X-Step-Up-Challenge': challengeId, 'X-Profile-ID': profileId } },
    );
    return data;
  },

  async updatePolicy(
    documentId: string,
    body: { accessPolicy: { enabled: boolean; mode: TitleDocumentPolicyMode; buyerPassEnabled?: boolean }; expectedVersion: number },
    challengeId: string,
  ): Promise<{ documentId: string; version: number; accessPolicy: { enabled: boolean; mode: TitleDocumentPolicyMode; price?: number; buyerPassEnabled?: boolean } }> {
    const { data } = await api.patch<{
      documentId: string;
      version: number;
      accessPolicy: { enabled: boolean; mode: TitleDocumentPolicyMode; price?: number; buyerPassEnabled?: boolean };
    }>(`/title-documents/${encodeURIComponent(documentId)}/access-policy`, body, { headers: { 'X-Step-Up-Challenge': challengeId } });
    return data;
  },

  async analytics(documentId: string): Promise<TitleDocumentAnalytics> {
    const { data } = await api.get<{ analytics: TitleDocumentAnalytics }>(
      `/title-documents/${documentId}/analytics`,
    );
    return data.analytics;
  },

  async requestAccess(documentId: string): Promise<TitleDocumentAccessRequest> {
    const { data } = await api.post<{ request: TitleDocumentAccessRequest }>(`/title-documents/${encodeURIComponent(documentId)}/access-requests`, {}, { headers: { 'Cache-Control': 'no-store' } });
    return data.request;
  },

  async listAccessRequests(propertyId: string, params: { page?: number; limit?: number } = {}): Promise<TitleDocumentAccessRequestsPage> {
    const { data } = await api.get<TitleDocumentAccessRequestsPage>('/documents/access-requests', { params: { propertyId, page: params.page ?? 1, limit: params.limit ?? 50 }, headers: { 'Cache-Control': 'no-store' } });
    return data;
  },

  async decideAccessRequest(documentId: string, body: { requestId: string; decision: 'approve' | 'decline' | 'revoke'; expectedVersion: number; downloadsAllowed?: false }, challengeId: string): Promise<TitleDocumentAccessRequest> {
    const { data } = await api.post<{ request: TitleDocumentAccessRequest }>(`/documents/${encodeURIComponent(documentId)}/grant`, body, { headers: { 'X-Step-Up-Challenge': challengeId } });
    return data.request;
  },

  async initializePayment(documentId: string, challengeId: string): Promise<InitializeTitleDocumentPaymentResponse> {
    const { data } = await api.post<InitializeTitleDocumentPaymentResponse>(
      `/title-documents/${encodeURIComponent(documentId)}/initialize-view-payment`,
      {},
      { headers: { 'X-Step-Up-Challenge': challengeId, 'Cache-Control': 'no-store' } },
    );
    return data;
  },

  async accessStatus(documentId: string, signal?: AbortSignal): Promise<TitleDocumentAccessStatus> {
    const { data } = await api.get<TitleDocumentAccessStatus>(
      `/title-documents/${documentId}/access-status`,
      { headers: { 'Cache-Control': 'no-store' }, signal },
    );
    return data;
  },

  async openViewer(documentId: string, scope: TitleViewerScope, signal?: AbortSignal): Promise<ViewerSession> {
    if (scope.guest) {
      // The public endpoint relies on the browser-managed credential.
      return publicDocumentRequest(`/title-documents/${encodeURIComponent(documentId)}/open-viewer`, 'POST', {}, signal);
    }
    const { data } = await api.post<ViewerSession>(
      `/title-documents/${encodeURIComponent(documentId)}/open-viewer`,
      {},
      { headers: viewerHeaders(scope), signal },
    );
    return data;
  },

  async endViewer(sessionToken: string, scope: TitleViewerScope): Promise<void> {
    if (scope.guest) {
      await publicDocumentRequest(`/title-document-viewer/${encodeURIComponent(sessionToken)}/end`, 'POST', {});
      return;
    }
    await api.post(`/title-document-viewer/${encodeURIComponent(sessionToken)}/end`, {}, { headers: viewerHeaders(scope) });
  },

  async fetchViewerContent(contentUrl: string, scope: TitleViewerScope, signal?: AbortSignal): Promise<{ blob: Blob; contentType: string; documentVersionId: string | null; submissionVersion: number | null; contentSha256: string | null }> {
    const url = protectedContentUrl(contentUrl);
    let response: Response;
    try {
      response = await fetch(url, { headers: viewerHeaders(scope), signal, credentials: 'include', cache: 'no-store', redirect: 'error' });
    } catch (raw) {
      if (signal?.aborted) throw raw;
      throw new Error('The protected document could not be loaded. Check your connection and return to the document.');
    }
    if (!response.ok) throw await viewerContentError(response);
    const data = await response.blob();
    const documentVersionId = response.headers.get('x-document-version-id');
    const version = response.headers.get('x-document-submission-version');
    const submissionVersion = version !== null && Number.isInteger(Number(version)) ? Number(version) : null;
    const contentSha256 = response.headers.get('x-document-content-sha256')?.toLowerCase() ?? null;
    return {
      blob: data,
      contentType: String(response.headers.get('content-type') || data.type || 'application/octet-stream').split(';')[0].toLowerCase(),
      documentVersionId,
      submissionVersion,
      contentSha256,
    };
  },
};
