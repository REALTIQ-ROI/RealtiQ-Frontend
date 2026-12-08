import axios, { type AxiosError, type AxiosRequestConfig } from 'axios';

export type AuthlessRequestConfig = AxiosRequestConfig & { skipAuth: true };

export interface ApiFieldError {
  path?: string;
  msg?: string;
  value?: unknown;
}

export class ApiRequestError extends Error {
  status?: number;
  code?: string;
  requestId?: string;
  retryAfter?: string;
  provider?: string;
  missing?: string[];
  missingRules?: unknown;
  eligibleAt?: string;
  existingPayment?: unknown;
  reference?: string;
  paymentState?: string;
  details?: unknown;
  requiresAccountDetails?: boolean;
  requiresSellerAccount?: boolean;
  reconciliationRequired?: boolean;
  existingAccess?: boolean;
  existingRequestId?: string;
  invalidItems?: unknown;
  invalidFields?: string[];
  unavailableInputs?: string[];
  fieldErrors?: ApiFieldError[];
  passwordChangeRequired?: boolean;
  publicationReadiness?: { projectBlockers?: Array<{ field: string; code: string }>; units?: Array<{ unitId: string; blockers: Array<{ field: string; code: string }> }> };

  constructor(message: string, details?: {
    status?: number;
    code?: string;
    requestId?: string;
    retryAfter?: string;
    provider?: string;
    missing?: string[];
    missingRules?: unknown;
    eligibleAt?: string;
    existingPayment?: unknown;
    reference?: string;
    paymentState?: string;
    details?: unknown;
    requiresAccountDetails?: boolean;
    requiresSellerAccount?: boolean;
    reconciliationRequired?: boolean;
    existingAccess?: boolean;
    existingRequestId?: string;
    invalidItems?: unknown;
    invalidFields?: string[];
    unavailableInputs?: string[];
    fieldErrors?: ApiFieldError[];
    passwordChangeRequired?: boolean;
    publicationReadiness?: ApiRequestError['publicationReadiness'];
  }) {
    super(message);
    this.name = 'ApiRequestError';
    Object.assign(this, details);
  }
}

export const unexpectedStepUpRequiredMessage = (error: unknown, _operation: string): string | null => {
  if (!(error instanceof ApiRequestError) || error.code !== 'AUTH_STEP_UP_REQUIRED') return null;
  const requestReference = error.requestId ? ` Support reference: ${error.requestId}. ` : '';
  return `We could not complete this action. Refresh the page and try again, or contact support if the problem continues.${requestReference}`;
};

type ErrorObject = Record<string, unknown>;

const asObject = (value: unknown): ErrorObject | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as ErrorObject
    : null;

const plainLanguageMessage = (value: string): string => value
  .replace(/\bwebhooks?\b/gi, 'payment update')
  .replace(/\bJSON\s+(?:body|payload)\b/gi, 'information you sent')
  .replace(/\bHTTP\s+\d{3}\b/gi, 'service')
  .replace(/\b(?:MongoDB|ObjectId|UUID|DTO)\b/gi, 'reference')
  .replace(/\brequest ID\b/gi, 'support reference')
  .replace(/\bbackend\b/gi, 'service')
  .replace(/\bAPI\b/gi, 'service')
  .replace(/\bJSON\b/gi, 'information')
  .replace(/\bHTTP\b/gi, 'service')
  .replace(/\bserver\b/gi, 'service')
  .replace(/\bendpoint\b/gi, 'service')
  .replace(/\brequest body\b/gi, 'information you sent')
  .replace(/\brequest payload\b/gi, 'information you sent')
  .replace(/\bpayload\b/gi, 'details')
  .replace(/\bmetadata\b/gi, 'details')
  .replace(/\bschema\b/gi, 'field rules')
  .replace(/\bcanonical\b/gi, 'current')
  .replace(/\bpolicy revision\b/gi, 'policy change')
  .replace(/\brevision conflict\b/gi, 'settings changed')
  .replace(/\brevision\b/gi, 'change')
  .replace(/\bcursor\b/gi, 'page details')
  .replace(/\bdurable\b/gi, 'saved')
  .replace(/\bmultipart\b/gi, 'file upload')
  .replace(/\bSDK\b/gi, 'video service')
  .replace(/\bprovider\b/gi, 'service')
  .replace(/\bpermissions?\b/gi, 'access')
  .replace(/\bauthorization\b/gi, 'access check')
  .replace(/\bprecondition\b/gi, 'required information')
  .replace(/\bidempotency key\b/gi, 'reference for this action')
  .replace(/\bunconfigured\b/gi, 'not set up')
  .replace(/\bconfigured\b/gi, 'set up')
  .replace(/\bconfiguration\b/gi, 'setup')
  .replace(/\breconciliation\b/gi, 'status check')
  .replace(/\breconciled\b/gi, 'checked')
  .replace(/\breconcile\b/gi, 'check the status of')
  .replace(/\bversion conflict\b/gi, 'details changed')
  .replace(/\bexpected version\b/gi, 'latest details');

const responseHeader = (headers: unknown, name: string): string | undefined => {
  const headerObject = asObject(headers);
  if (!headerObject) return undefined;
  const getter = (headers as { get?: (headerName: string) => unknown }).get;
  const direct = getter?.call(headers, name) ?? headerObject[name.toLowerCase()] ?? headerObject[name];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  if (typeof direct === 'number' && Number.isFinite(direct)) return String(direct);
  return undefined;
};

const normalizeFieldErrors = (errors: unknown): ApiFieldError[] | undefined => {
  if (!Array.isArray(errors)) return undefined;
  const normalized = errors.flatMap((item): ApiFieldError[] => {
    const entry = asObject(item);
    if (!entry) return [];
    const result: ApiFieldError = {};
    if (typeof entry.path === 'string') result.path = entry.path;
    if (typeof entry.msg === 'string') result.msg = entry.msg;
    if ('value' in entry) result.value = entry.value;
    return Object.keys(result).length ? [result] : [];
  });
  return normalized.length ? normalized : undefined;
};

export const retryAfterDelayMs = (retryAfter?: string, now = Date.now()): number | undefined => {
  if (!retryAfter) return undefined;
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(retryAfter);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
};

const fallbackMessage = (status: number, code?: string, hasFieldErrors = false): string => {
  if (code === 'FEATURE_PAID_TOUR_UNAVAILABLE') return 'Paid/live virtual tours are not available. No tour payment was initialized.';
  if (code === 'PAYMENT_INITIALIZATION_OUTCOME_UNKNOWN' || code === 'PAYMENT_INITIALIZATION_PENDING') return 'We could not confirm the payment. Check its current status before trying again.';
  if (code === 'CONFLICT_SAVED_SEARCH_VERSION') return 'This saved search changed elsewhere. Review the latest settings before applying your edits.';
  if (hasFieldErrors || code === 'VALIDATION_FAILED') return 'Some information needs to be corrected. Review the highlighted fields and try again.';
  if (status === 400) return 'This information could not be accepted. Review the values and try again.';
  if (status === 401) return 'You have been signed out. Sign in again to continue.';
  if (status === 403) return 'You do not have access to do this with the current profile.';
  if (status === 404) return 'This item is unavailable or cannot be accessed with the current profile.';
  if (status === 409) return 'This information changed while you were viewing it. Refresh and review the latest details before submitting again.';
  if (status === 410) return 'This operation is no longer available.';
  if (status === 412) return 'This action is out of date. Refresh and review the latest information.';
  if (status === 413) return 'The selected file is too large. Choose a smaller file and try again.';
  if (status === 415) return 'This file format is not supported.';
  if (status === 422) return 'Some of the information could not be accepted. Review the highlighted details and try again.';
  if (status === 429) return 'There have been too many attempts. Wait a little, then check the latest status before trying again.';
  if (status === 503) return 'This feature is temporarily unavailable. Please try again later.';
  if (status >= 500) return 'We could not confirm whether this action was completed. Check its latest status before trying again; it may already have gone through.';
  return 'This action could not be completed.';
};

/** Normalize only documented error-envelope fields. The raw response is never exposed to UI messages. */
export const normalizeApiError = (error: AxiosError<unknown>): Error => {
  if (axios.isCancel(error) || error.code === 'ERR_CANCELED') return error;

  const method = error.config?.method?.toUpperCase();
  const isReadRequest = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';

  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return new ApiRequestError(isReadRequest
      ? 'This information is taking longer than expected to load. Please try again.'
      : 'This action is taking longer than expected. Check its latest status before trying again; it may already have gone through.');
  }

  const response = error.response;
  if (!response) {
    return new ApiRequestError(isReadRequest
      ? 'We could not load this information. Check your connection and try again.'
      : 'We could not confirm whether this action was completed. Check its latest status before trying again; it may already have gone through.');
  }

  const status = response.status;
  const requestId = responseHeader(response.headers, 'x-request-id');
  const retryAfter = responseHeader(response.headers, 'retry-after');
  const authenticatedRequest = Boolean(responseHeader(error.config?.headers, 'Authorization'));
  if (status === 401 && authenticatedRequest && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('realtiq:session-expired'));
  }

  const payload = asObject(response.data);
  const code = typeof payload?.code === 'string' ? payload.code : undefined;
  const requestPath = typeof error.config?.url === 'string' ? error.config.url.split('?')[0] : '';
  if (
    status === 403 && (code?.startsWith('PERMISSION_') || code === 'AUTH_PROFILE_FORBIDDEN') &&
    !requestPath.endsWith('/admin/access') && typeof window !== 'undefined'
  ) {
    window.dispatchEvent(new Event('realtiq:admin-access-refresh'));
  }
  const fieldErrors = normalizeFieldErrors(payload?.errors)?.map((item) => ({
    ...item,
    ...(item.msg ? { msg: plainLanguageMessage(item.msg) } : {}),
  }));
  const responseMessage = typeof payload?.message === 'string' ? plainLanguageMessage(payload.message.trim()) : '';
  const fieldMessage = fieldErrors?.map((item) => item.msg).filter((item): item is string => Boolean(item?.trim())).join(' ');
  const retryDelay = status === 429 ? retryAfterDelayMs(retryAfter) : undefined;
  const retryGuidance = retryDelay && retryDelay > 0
    ? ` Wait at least ${Math.ceil(retryDelay / 1000)} seconds before trying again.`
    : '';
  const baseMessage = code === 'FEATURE_PAID_TOUR_UNAVAILABLE'
    ? fallbackMessage(status, code)
    : responseMessage || fieldMessage || fallbackMessage(status, code, Boolean(fieldErrors));
  const message = `${baseMessage}${retryGuidance}`;

  return new ApiRequestError(message, {
    status,
    requestId,
    retryAfter,
    code,
    provider: typeof payload?.provider === 'string' ? payload.provider : undefined,
    missing: Array.isArray(payload?.missing) ? payload.missing.filter((item): item is string => typeof item === 'string') : undefined,
    missingRules: payload?.missingRules,
    eligibleAt: typeof payload?.eligibleAt === 'string' ? payload.eligibleAt : undefined,
    existingPayment: payload?.payment,
    reference: typeof payload?.reference === 'string' ? payload.reference : undefined,
    paymentState: typeof payload?.status === 'string' ? payload.status : undefined,
    details: payload?.details,
    requiresAccountDetails: typeof payload?.requiresAccountDetails === 'boolean' ? payload.requiresAccountDetails : undefined,
    requiresSellerAccount: typeof payload?.requiresSellerAccount === 'boolean' ? payload.requiresSellerAccount : undefined,
    reconciliationRequired: typeof payload?.reconciliationRequired === 'boolean' ? payload.reconciliationRequired : undefined,
    existingAccess: typeof payload?.existingAccess === 'boolean' ? payload.existingAccess : undefined,
    existingRequestId: typeof payload?.existingRequestId === 'string' ? payload.existingRequestId : undefined,
    invalidItems: payload?.invalidItems,
    invalidFields: Array.isArray(payload?.invalidFields) ? payload.invalidFields.filter((item): item is string => typeof item === 'string') : undefined,
    unavailableInputs: Array.isArray(payload?.unavailableInputs) ? payload.unavailableInputs.filter((item): item is string => typeof item === 'string') : undefined,
    fieldErrors,
    passwordChangeRequired: typeof payload?.passwordChangeRequired === 'boolean' ? payload.passwordChangeRequired : undefined,
    publicationReadiness: payload?.publicationReadiness as ApiRequestError['publicationReadiness'],
  });
};

const defaultBaseURL = import.meta.env.DEV ? '/api' : 'https://api.realtiq.com.ng/api';
// const defaultBaseURL = import.meta.env.DEV ? '/api' : 'http://localhost:6000/api';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? defaultBaseURL,
  timeout: 60_000,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  if ((config as typeof config & { skipAuth?: boolean }).skipAuth) {
    delete config.headers.Authorization;
    delete config.headers['X-Profile-ID'];
    config.withCredentials = false;
    return config;
  }
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const profileId = localStorage.getItem('activeProfileId');
  if (token && profileId && !config.headers['X-Profile-ID']) {
    config.headers['X-Profile-ID'] = profileId;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<unknown>) => Promise.reject(normalizeApiError(error)),
);

export default api;
