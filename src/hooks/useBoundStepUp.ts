import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { ApiRequestError, retryAfterDelayMs, type ApiFieldError } from '../lib/axios';
import { stepUpService } from '../services/stepUpService';
import { apiErrorMessage } from '../utils/apiErrorMessage';
import { logDataProtectionStepUp, type DataProtectionDiagnosticContext, type DataProtectionStaffDiagnostics, type DataProtectionStepUpState } from '../utils/dataProtectionDiagnostics';

export interface BoundStepUpChallenge {
  challengeId: string;
  expiresAt: string;
  method: 'totp';
  label: string;
}

interface BoundAction<B extends object, T> {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body: B;
  label: string;
  execute: (challengeId: string, exactBody: B) => Promise<T>;
  diagnosticContext?: DataProtectionDiagnosticContext;
}

const cloneAndFreeze = <T extends object>(value: T): T => {
  const cloned = JSON.parse(JSON.stringify(value)) as T;
  const freeze = (item: unknown): void => {
    if (typeof item !== 'object' || item === null || Object.isFrozen(item)) return;
    Object.values(item).forEach(freeze);
    Object.freeze(item);
  };
  freeze(cloned);
  return cloned;
};

export const stepUpErrorMessage = (error: unknown): string => {
  if (!(error instanceof ApiRequestError)) return apiErrorMessage(error, 'This action could not be completed.');
  const waitMessage = (message: string) => {
    const delay = retryAfterDelayMs(error.retryAfter);
    return delay && delay > 0 ? `${message} Wait at least ${Math.ceil(delay / 1000)} seconds before trying again.` : message;
  };
  let message: string;
  switch (error.code) {
    case 'AUTH_FACTOR_REQUIRED': message = 'An authenticator is required. Enable it in Account Security before continuing.'; break;
    case 'AUTH_FACTOR_CODE_INVALID': message = 'That authenticator code was not accepted. Enter the current code and try again.'; break;
    case 'AUTH_FACTOR_RATE_LIMITED': message = waitMessage('Authenticator verification is temporarily locked.'); break;
    case 'AUTH_CHALLENGE_RATE_LIMITED': message = waitMessage('Too many security challenges were requested.'); break;
    case 'AUTH_CHALLENGE_INVALID': message = 'Your security confirmation expired or is no longer valid. Start the action again.'; break;
    case 'AUTH_CHALLENGE_REVOKED':
    case 'AUTH_SESSION_REVOKED': message = 'Your session was revoked. Sign in again before continuing.'; break;
    case 'AUTH_CHALLENGE_FORBIDDEN':
    case 'AUTH_STEP_UP_REQUIRED': message = 'Your security confirmation could not be matched to this action. Start again.'; break;
    case 'AUTH_CHALLENGE_SCOPE_INVALID': message = 'We could not confirm this action. Refresh the page and try again.'; break;
    default: return apiErrorMessage(error, 'This action could not be completed.');
  }
  return message;
};

export const useBoundStepUp = <T,>() => {
  const { activeProfile, token, adminAccess } = useAuth();
  const profileId = activeProfile?.id ?? null;
  const profileIdRef = useRef(profileId);
  profileIdRef.current = profileId;
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const actionRef = useRef<{ profileId: string; token: string; body: object; execute: (challengeId: string, body: never) => Promise<T> } | null>(null);
  const busyRef = useRef(false);
  const [challenge, setChallenge] = useState<BoundStepUpChallenge | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorRequestId, setErrorRequestId] = useState<string | null>(null);
  const errorRef = useRef<string | null>(null);
  const errorCodeRef = useRef<string | null>(null);
  const errorRequestIdRef = useRef<string | null>(null);
  const stepUpStartedAt = useRef<number | null>(null);
  const stepUpAction = useRef<{ path: string; method: BoundAction<object, T>['method']; context?: DataProtectionDiagnosticContext } | null>(null);
  const diagnosticAccessRef = useRef(adminAccess);
  const diagnosticProfileRef = useRef(profileId);
  diagnosticAccessRef.current = adminAccess;
  diagnosticProfileRef.current = profileId;
  const diagnosticsContext = useCallback((extra?: DataProtectionDiagnosticContext): DataProtectionDiagnosticContext => {
    const adminAccess = diagnosticAccessRef.current;
    const staff: DataProtectionStaffDiagnostics | undefined = adminAccess ? {
      isAdmin: true,
      hasComplianceDataProtection: adminAccess.effectiveDepartments?.includes('compliance_data_protection') ?? false,
      isInternalAudit: adminAccess.isInternalAudit,
      readOnly: adminAccess.readOnly,
      isExecutive: adminAccess.isExecutive,
      ...(extra?.staff?.reviewerAssignmentMatchesActor !== undefined ? { reviewerAssignmentMatchesActor: extra.staff.reviewerAssignmentMatchesActor } : {}),
    } : undefined;
    return { selectedProfileId: extra?.selectedProfileId ?? diagnosticProfileRef.current, ...(staff ? { staff } : extra?.staff ? { staff: extra.staff } : {}) };
  }, []);

  const logStepUpState = useCallback((state: DataProtectionStepUpState, details: { status?: number; code?: string | null; requestId?: string | null; stepUpHeaderPresent?: boolean } = {}) => {
    const action = stepUpAction.current;
    if (!action) return;
    const startedAt = stepUpStartedAt.current;
    logDataProtectionStepUp({
      path: action.path,
      method: action.method,
      state,
      ...(details.status !== undefined ? { status: details.status } : {}),
      ...(details.code ? { code: details.code } : {}),
      ...(details.requestId ? { requestId: details.requestId } : {}),
      ...(details.stepUpHeaderPresent !== undefined ? { stepUpHeaderPresent: details.stepUpHeaderPresent } : {}),
      ...(startedAt !== null ? { durationMs: performance.now() - startedAt } : {}),
      context: diagnosticsContext(action.context),
    });
    if (state === 'completed' || state === 'expired' || state === 'cancelled') { stepUpAction.current = null; stepUpStartedAt.current = null; }
  }, [diagnosticsContext]);
  const publishError = useCallback((message: string | null, code: string | null = null, requestId: string | null = null) => {
    errorRef.current = message;
    errorCodeRef.current = code;
    errorRequestIdRef.current = requestId;
    setError(message);
    setErrorCode(code);
    setErrorRequestId(requestId);
  }, []);

  const clear = useCallback((message?: string) => {
    actionRef.current = null;
    setChallenge(null);
    publishError(message ?? null);
  }, [publishError]);

  useEffect(() => {
    if (actionRef.current && (actionRef.current.profileId !== profileId || actionRef.current.token !== token)) {
      logStepUpState('unknown', { stepUpHeaderPresent: false });
      clear(actionRef.current.profileId !== profileId
        ? 'The selected profile changed. Start the protected action again.'
        : 'The signed-in session changed. Start the protected action again.');
    }
  }, [clear, logStepUpState, profileId, token]);

  const begin = useCallback(async <B extends object>(action: BoundAction<B, T>): Promise<boolean> => {
    if (busyRef.current || actionRef.current) return false;
    if (!profileIdRef.current) { publishError('Select an authorized profile before continuing.'); return false; }
    if (!tokenRef.current || localStorage.getItem('token') !== tokenRef.current) { publishError('Sign in again before starting this protected action.'); return false; }
    if (!action.path.startsWith('/api/') || action.path.includes('?') || action.path.includes('#')) {
      publishError('We could not prepare this action. Refresh the page and try again.');
      return false;
    }
    if (Array.isArray(action.body)) {
      publishError('We could not prepare this action. Refresh the page and try again.');
      return false;
    }
    busyRef.current = true;
    stepUpAction.current = { path: action.path, method: action.method, context: action.diagnosticContext };
    stepUpStartedAt.current = performance.now();
    logStepUpState('not_started', { stepUpHeaderPresent: false });
    setBusy(true);
    publishError(null);
    try {
      const body = cloneAndFreeze(action.body);
      const started = await stepUpService.start(action.method, action.path, body);
      if (started.method !== 'totp') {
        publishError('This account cannot confirm the action with the available security method.');
        logStepUpState('unknown', { stepUpHeaderPresent: false });
        return false;
      }
      if (profileIdRef.current !== activeProfile?.id || localStorage.getItem('activeProfileId') !== profileIdRef.current || tokenRef.current !== token || localStorage.getItem('token') !== token) {
        publishError(profileIdRef.current !== activeProfile?.id || localStorage.getItem('activeProfileId') !== profileIdRef.current
          ? 'The selected profile changed. The challenge was discarded.'
          : 'The signed-in session changed. The challenge was discarded.');
        logStepUpState('unknown', { stepUpHeaderPresent: false });
        return false;
      }
      if (!Number.isFinite(Date.parse(started.expiresAt)) || Date.parse(started.expiresAt) <= Date.now()) {
        publishError('Your security confirmation expired. Start the action again.');
        logStepUpState('expired', { stepUpHeaderPresent: false });
        return false;
      }
      actionRef.current = { profileId: profileIdRef.current, token: tokenRef.current ?? '', body, execute: action.execute as (challengeId: string, body: never) => Promise<T> };
      setChallenge({ ...started, label: action.label });
      return true;
    } catch (raw) {
      publishError(stepUpErrorMessage(raw), raw instanceof ApiRequestError ? raw.code ?? null : null, raw instanceof ApiRequestError ? raw.requestId ?? null : null);
      const errorCode = raw instanceof ApiRequestError ? raw.code : null;
      logStepUpState(errorCode === 'AUTH_CHALLENGE_INVALID' || errorCode === 'AUTH_CHALLENGE_REVOKED' ? 'expired' : 'unknown', {
        status: raw instanceof ApiRequestError ? raw.status : undefined,
        code: errorCode,
        requestId: raw instanceof ApiRequestError ? raw.requestId : null,
        stepUpHeaderPresent: false,
      });
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [activeProfile?.id, logStepUpState, publishError, token]);

  const complete = useCallback(async (code: string): Promise<{ ok: true; value: T } | { ok: false; error?: string; code?: string; status?: number; retryAfter?: string; fieldErrors?: ApiFieldError[] }> => {
    const action = actionRef.current;
    const current = challenge;
    if (!action || !current || busyRef.current) return { ok: false, error: error ?? undefined };
    if (action.profileId !== profileIdRef.current || localStorage.getItem('activeProfileId') !== action.profileId || action.token !== tokenRef.current || localStorage.getItem('token') !== action.token) {
      const message = action.profileId !== profileIdRef.current || localStorage.getItem('activeProfileId') !== action.profileId
        ? 'The selected profile changed. Start the protected action again.'
        : 'The signed-in session changed. Start the protected action again.';
      clear(message);
      logStepUpState('unknown', { stepUpHeaderPresent: false });
      return { ok: false, error: message };
    }
    if (Date.parse(current.expiresAt) <= Date.now()) {
      const message = 'This security challenge expired. Start the protected action again.';
      clear(message);
      logStepUpState('expired', { stepUpHeaderPresent: false });
      return { ok: false, error: message };
    }
    if (!/^\d{6}$/.test(code)) {
      const message = 'Enter the six-digit authenticator code.';
      publishError(message);
      logStepUpState('unknown', { stepUpHeaderPresent: false });
      return { ok: false, error: message };
    }
    busyRef.current = true;
    setBusy(true);
    publishError(null);
    let protectedRequestStarted = false;
    try {
      await stepUpService.verify(current.challengeId, code);
      if (action.profileId !== profileIdRef.current || localStorage.getItem('activeProfileId') !== action.profileId || action.token !== tokenRef.current || localStorage.getItem('token') !== action.token) {
        const message = action.profileId !== profileIdRef.current || localStorage.getItem('activeProfileId') !== action.profileId
          ? 'The selected profile changed. The verified challenge was discarded.'
          : 'The signed-in session changed. The verified challenge was discarded.';
        clear(message);
        logStepUpState('unknown', { stepUpHeaderPresent: false });
        return { ok: false, error: message };
      }
      if (Date.parse(current.expiresAt) <= Date.now()) {
        const message = 'This security challenge expired. Start the protected action again.';
        clear(message);
        logStepUpState('expired', { stepUpHeaderPresent: false });
        return { ok: false, error: message };
      }
      // Consume locally before making the protected request. A network failure must never reuse this proof.
      actionRef.current = null;
      setChallenge(null);
      protectedRequestStarted = true;
      const value = await action.execute(current.challengeId, action.body as never);
      logStepUpState('completed', { status: 200, stepUpHeaderPresent: true });
      return { ok: true, value };
    } catch (raw) {
      const message = stepUpErrorMessage(raw);
      const codeValue = raw instanceof ApiRequestError ? raw.code : undefined;
      if (codeValue !== 'AUTH_FACTOR_CODE_INVALID' && codeValue !== 'AUTH_FACTOR_RATE_LIMITED' && codeValue !== 'AUTH_CHALLENGE_RATE_LIMITED') {
        actionRef.current = null;
        setChallenge(null);
      }
      publishError(message, codeValue ?? null, raw instanceof ApiRequestError ? raw.requestId ?? null : null);
      logStepUpState(codeValue === 'AUTH_CHALLENGE_INVALID' || codeValue === 'AUTH_CHALLENGE_REVOKED' || codeValue === 'AUTH_STEP_UP_REQUIRED' ? 'expired' : protectedRequestStarted ? 'completed' : 'unknown', {
        status: raw instanceof ApiRequestError ? raw.status : undefined,
        code: codeValue,
        requestId: raw instanceof ApiRequestError ? raw.requestId : null,
        stepUpHeaderPresent: protectedRequestStarted,
      });
      return {
        ok: false,
        error: message,
        ...(codeValue ? { code: codeValue } : {}),
        ...(raw instanceof ApiRequestError && raw.status ? { status: raw.status } : {}),
        ...(raw instanceof ApiRequestError && raw.retryAfter ? { retryAfter: raw.retryAfter } : {}),
        ...(raw instanceof ApiRequestError && raw.fieldErrors ? { fieldErrors: raw.fieldErrors } : {}),
      };
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [challenge, clear, error, logStepUpState, publishError]);

  const cancel = useCallback(() => { logStepUpState('cancelled'); clear(); }, [clear, logStepUpState]);
  const clearError = useCallback(() => publishError(null), [publishError]);
  const getError = useCallback(() => errorRef.current, []);
  const getErrorCode = useCallback(() => errorCodeRef.current, []);
  const getErrorRequestId = useCallback(() => errorRequestIdRef.current, []);
  return { challenge, busy, error, errorCode, errorRequestId, begin, complete, cancel, clearError, getError, getErrorCode, getErrorRequestId };
};
