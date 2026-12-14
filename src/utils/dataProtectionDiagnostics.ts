import { ApiRequestError } from '../lib/axios';

export type DataProtectionStepUpState = 'not_started' | 'completed' | 'expired' | 'cancelled' | 'unknown';

export interface DataProtectionStaffDiagnostics {
  isAdmin?: boolean;
  hasComplianceDataProtection?: boolean;
  isInternalAudit?: boolean;
  readOnly?: boolean;
  isExecutive?: boolean;
  reviewerAssignmentMatchesActor?: boolean;
}

export interface DataProtectionDiagnosticContext {
  selectedProfileId?: string | null;
  staff?: DataProtectionStaffDiagnostics;
}

export interface DataProtectionDiagnosticFields extends DataProtectionDiagnosticContext {
  action?: string;
  expectedVersion?: number;
  expectedRevision?: number;
  stateFilter?: string;
  limit?: number;
  cursorPresent?: boolean;
  policyKey?: string;
  stepUpState?: DataProtectionStepUpState;
}

export interface DataProtectionRequestDiagnostic {
  operation: string;
  method: 'GET' | 'POST';
  route: string;
  startedAt: number;
  fields?: DataProtectionDiagnosticFields;
  stepUpHeaderPresent?: boolean;
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;

const now = (): number => {
  try { return performance.now(); } catch { return Date.now(); }
};

const requestHeader = (headers: unknown, name: string): unknown => {
  const object = record(headers);
  if (!object) return undefined;
  const get = (headers as { get?: (header: string) => unknown }).get;
  return get?.call(headers, name) ?? object[name.toLowerCase()] ?? object[name];
};

const stableCode = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[A-Z][A-Z0-9_]{1,99}$/.test(value) ? value : undefined;

const safeWarn = (event: Record<string, unknown>) => {
  try { console.warn(event); } catch { /* Diagnostics must never affect the request. */ }
};

const safeInfo = (event: Record<string, unknown>) => {
  try { console.info(event); } catch { /* Diagnostics must never affect the request. */ }
};

const profileFields = (context?: DataProtectionDiagnosticContext): Record<string, unknown> => {
  let tokenPresent = false;
  let storedProfileId: string | null = null;
  try {
    tokenPresent = Boolean(localStorage.getItem('token'));
    storedProfileId = localStorage.getItem('activeProfileId');
  } catch { /* Browser storage may be unavailable. */ }
  const result: Record<string, unknown> = {
    profileHeaderPresent: tokenPresent && Boolean(storedProfileId),
  };
  if (context?.selectedProfileId !== undefined) {
    result.selectedProfileMatchesSession = Boolean(context.selectedProfileId && storedProfileId === context.selectedProfileId);
  }
  if (context?.staff) {
    for (const key of ['isAdmin', 'hasComplianceDataProtection', 'isInternalAudit', 'readOnly', 'isExecutive', 'reviewerAssignmentMatchesActor'] as const) {
      const value = context.staff[key];
      if (typeof value === 'boolean') result[key] = value;
    }
  }
  return result;
};

const safeFields = (fields?: DataProtectionDiagnosticFields): Record<string, unknown> => {
  if (!fields) return {};
  const result: Record<string, unknown> = {};
  if (typeof fields.action === 'string' && /^[a-z_]{1,40}$/.test(fields.action)) result.action = fields.action;
  if (Number.isSafeInteger(fields.expectedVersion) && (fields.expectedVersion ?? -1) >= 0) result.expectedVersion = fields.expectedVersion;
  if (Number.isSafeInteger(fields.expectedRevision) && (fields.expectedRevision ?? -1) >= 0) result.expectedRevision = fields.expectedRevision;
  if (typeof fields.stateFilter === 'string' && /^[a-z_]{1,40}$/.test(fields.stateFilter)) result.stateFilter = fields.stateFilter;
  if (Number.isSafeInteger(fields.limit) && (fields.limit ?? 0) > 0) result.limit = fields.limit;
  if (typeof fields.cursorPresent === 'boolean') result.cursorPresent = fields.cursorPresent;
  if (typeof fields.policyKey === 'string' && /^[a-z_]{1,80}$/.test(fields.policyKey)) result.policyKey = fields.policyKey;
  if (fields.stepUpState) result.stepUpState = fields.stepUpState;
  return { ...profileFields(fields), ...result };
};

const responseHeaderRequestId = (headers: unknown): string | undefined => {
  const fromHeader = requestHeader(headers, 'x-request-id');
  if (typeof fromHeader === 'string' && fromHeader.trim()) return fromHeader.trim().slice(0, 200);
  return undefined;
};

const errorRequestId = (headers: unknown, data: unknown): string | undefined => {
  const fromHeader = responseHeaderRequestId(headers);
  if (fromHeader) return fromHeader;
  const fromEnvelope = record(data)?.requestId;
  return typeof fromEnvelope === 'string' && fromEnvelope.trim() ? fromEnvelope.trim().slice(0, 200) : undefined;
};

const responseVersionState = (data: unknown): Record<string, unknown> => {
  const root = record(data);
  const nested = record(root?.request) ?? record(root?.revision) ?? record(root?.policy) ?? root;
  const result: Record<string, unknown> = {};
  if (typeof nested?.state === 'string' && /^[a-z_]{1,40}$/.test(nested.state)) result.state = nested.state;
  if (Number.isSafeInteger(nested?.version) && (nested?.version as number) >= 0) result.version = nested?.version;
  if (Number.isSafeInteger(nested?.revision) && (nested?.revision as number) >= 0) result.version = nested?.revision;
  return result;
};

const executionFields = (operation: string, data: unknown): Record<string, unknown> => {
  if (operation !== 'staff.execution') return {};
  const root = record(data);
  const job = record(root?.job);
  const exportRecord = record(root?.export);
  const safeState = (value: unknown) => typeof value === 'string' && /^[a-z_]{1,40}$/.test(value) ? value : undefined;
  const safeCodes = (value: unknown) => Array.isArray(value) ? value.filter((item) => stableCode(item)).slice(0, 20) : undefined;
  return {
    ...(safeCodes(root?.resultCodes) ? { resultCodes: safeCodes(root?.resultCodes) } : {}),
    ...(safeState(job?.state) ? { jobState: safeState(job?.state) } : {}),
    ...(Number.isSafeInteger(job?.attempts) && (job?.attempts as number) >= 0 ? { jobAttempts: job?.attempts } : {}),
    ...(safeCodes(job?.resultCodes) ? { jobResultCodes: safeCodes(job?.resultCodes) } : {}),
    ...(stableCode(job?.lastErrorCode) ? { jobLastErrorCode: job?.lastErrorCode } : {}),
    ...(safeState(exportRecord?.state) ? { exportState: safeState(exportRecord?.state) } : {}),
    ...(stableCode(exportRecord?.errorCode) ? { exportErrorCode: exportRecord?.errorCode } : {}),
  };
};

export const logDataProtectionApiSuccess = (diagnostic: DataProtectionRequestDiagnostic, response: { status?: number; headers?: unknown; data?: unknown }) => {
  safeInfo({
    event: 'data_protection_api_success',
    operation: diagnostic.operation,
    method: diagnostic.method,
    route: diagnostic.route,
    ...(typeof response.status === 'number' ? { status: response.status } : {}),
    ...(responseHeaderRequestId(response.headers) ? { serverRequestId: responseHeaderRequestId(response.headers) } : {}),
    durationMs: Math.max(0, Math.round(now() - diagnostic.startedAt)),
    ...(diagnostic.stepUpHeaderPresent !== undefined ? { stepUpHeaderPresent: diagnostic.stepUpHeaderPresent } : {}),
    ...safeFields(diagnostic.fields),
    ...responseVersionState(response.data),
    ...executionFields(diagnostic.operation, response.data),
  });
};

export const logDataProtectionApiFailure = (diagnostic: DataProtectionRequestDiagnostic, error: unknown) => {
  const apiError = error instanceof ApiRequestError ? error : null;
  const raw = record(error);
  const response = record(raw?.response);
  const payload = record(response?.data);
  const headers = response?.headers;
  const status = apiError?.status ?? (typeof response?.status === 'number' ? response.status : undefined);
  const code = stableCode(apiError?.code ?? payload?.code);
  const serverRequestId = apiError?.requestId ?? errorRequestId(headers, payload);
  const serverResponse = {
    ...(typeof status === 'number' ? { status } : {}),
    ...(code ? { code } : {}),
    ...(serverRequestId ? { requestId: serverRequestId } : {}),
  };
  safeWarn({
    event: 'data_protection_api_failure',
    operation: diagnostic.operation,
    method: diagnostic.method,
    route: diagnostic.route,
    ...(typeof status === 'number' ? { status } : {}),
    ...(code ? { code } : {}),
    ...(serverRequestId ? { serverRequestId } : {}),
    ...(Object.keys(serverResponse).length ? { serverResponse } : {}),
    durationMs: Math.max(0, Math.round(now() - diagnostic.startedAt)),
    ...(diagnostic.stepUpHeaderPresent !== undefined ? { stepUpHeaderPresent: diagnostic.stepUpHeaderPresent } : {}),
    ...safeFields(diagnostic.fields),
  });
};

const protectedRouteForStepUp = (path: string): { operation: string; route: string } | null => {
  if (path === '/api/profiles/current/data-protection-requests') return { operation: 'applicant.submit', route: path };
  if (/^\/api\/profiles\/current\/data-protection-requests\/[^/]+\/withdraw$/.test(path)) return { operation: 'applicant.withdraw', route: '/api/profiles/current/data-protection-requests/:id/withdraw' };
  if (/^\/api\/admin\/data-protection-requests\/[^/]+\/decision$/.test(path)) return { operation: 'staff.decision', route: '/api/admin/data-protection-requests/:id/decision' };
  if (/^\/api\/admin\/data-protection-requests\/[^/]+\/notice\/reconcile$/.test(path)) return { operation: 'staff.notice_reconcile', route: '/api/admin/data-protection-requests/:id/notice/reconcile' };
  if (path === '/api/admin/policies/data_protection_review/revisions') return { operation: 'policy.update', route: path };
  return null;
};

export const logDataProtectionStepUp = (input: {
  path: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  state: DataProtectionStepUpState;
  status?: number;
  code?: string | null;
  requestId?: string | null;
  durationMs?: number;
  stepUpHeaderPresent?: boolean;
  context?: DataProtectionDiagnosticContext;
}) => {
  const route = protectedRouteForStepUp(input.path);
  if (!route) return;
  const safeCode = stableCode(input.code);
  const event: Record<string, unknown> = {
    event: 'data_protection_step_up',
    operation: route.operation,
    method: input.method,
    route: route.route,
    stepUpState: input.state,
    ...(typeof input.stepUpHeaderPresent === 'boolean' ? { stepUpHeaderPresent: input.stepUpHeaderPresent } : {}),
    profileHeaderPresent: profileFields(input.context).profileHeaderPresent,
  };
  if (input.context?.selectedProfileId !== undefined) event.selectedProfileMatchesSession = profileFields(input.context).selectedProfileMatchesSession;
  if (typeof input.status === 'number') event.status = input.status;
  if (safeCode) event.code = safeCode;
  if (input.requestId) event.serverRequestId = input.requestId.slice(0, 200);
  if (typeof input.durationMs === 'number') event.durationMs = Math.max(0, Math.round(input.durationMs));
  Object.assign(event, profileFields(input.context));
  if (input.state === 'completed') safeInfo(event);
  else safeWarn(event);
};

export const runDataProtectionRequest = async <T extends { data?: unknown; status?: number; headers?: unknown }>(
  diagnostic: DataProtectionRequestDiagnostic,
  request: () => Promise<T>,
): Promise<T> => {
  try {
    const response = await request();
    try { logDataProtectionApiSuccess(diagnostic, response); } catch { /* Diagnostics must never change a successful API result. */ }
    return response;
  } catch (error) {
    try { logDataProtectionApiFailure(diagnostic, error); } catch { /* Diagnostics must never affect normal error handling. */ }
    throw error;
  }
};

export const createDataProtectionDiagnostic = (
  operation: string,
  method: 'GET' | 'POST',
  route: string,
  fields?: DataProtectionDiagnosticFields,
  stepUpHeaderPresent?: boolean,
): DataProtectionRequestDiagnostic => ({ operation, method, route, startedAt: now(), fields, stepUpHeaderPresent });

