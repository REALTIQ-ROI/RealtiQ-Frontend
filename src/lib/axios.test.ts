import { afterEach, describe, expect, it } from 'vitest';
import type { AxiosAdapter, AxiosError } from 'axios';
import api, { ApiRequestError, normalizeApiError, retryAfterDelayMs, unexpectedStepUpRequiredMessage, type AccountRequestConfig, type AuthlessRequestConfig } from './axios';

const responseError = (
  status: number,
  data: unknown,
  headers: Record<string, string> = {},
  requestHeaders: Record<string, string> = {},
): AxiosError<unknown> => {
  const config = { headers: requestHeaders } as AxiosError['config'];
  return {
    name: 'AxiosError',
    message: 'Request failed',
    config,
    response: { status, data, headers, statusText: '', config },
  } as AxiosError<unknown>;
};

it('preserves structured listing media issues from the API', () => {
  const error = normalizeApiError(responseError(422, {
    code: 'CONTENT_MEDIA_INVALID',
    invalidFields: [{ field: 'media[0].type', code: 'MEDIA_REFERENCE_TYPE_INVALID' }],
  }));
  expect(error).toBeInstanceOf(ApiRequestError);
  expect((error as ApiRequestError).invalidFieldIssues).toEqual([{ field: 'media[0].type', code: 'MEDIA_REFERENCE_TYPE_INVALID' }]);
});

describe('API profile context', () => {
  afterEach(() => localStorage.clear());

  it('sends bearer and selected profile on authenticated requests', async () => {
    localStorage.setItem('token', 'test-access-token');
    localStorage.setItem('activeProfileId', 'profile-2');
    const adapter: AxiosAdapter = async (config) => ({
      data: { authorization: config.headers.Authorization, profileId: config.headers['X-Profile-ID'] },
      status: 200, statusText: 'OK', headers: {}, config,
    });
    const { data } = await api.get('/profiles/current', { adapter });
    expect(data).toEqual({ authorization: 'Bearer test-access-token', profileId: 'profile-2' });
  });

  it('keeps bearer auth but omits the selected profile for account-scoped contact requests', async () => {
    localStorage.setItem('token', 'test-access-token');
    localStorage.setItem('activeProfileId', 'profile-2');
    const adapter: AxiosAdapter = async (config) => ({
      data: { authorization: config.headers.Authorization, profileId: config.headers['X-Profile-ID'] },
      status: 200, statusText: 'OK', headers: {}, config,
    });
    const { data } = await api.get('/auth/whatsapp-consent', { skipProfile: true, adapter } as AccountRequestConfig);
    expect(data).toEqual({ authorization: 'Bearer test-access-token', profileId: undefined });
  });

  it('does not infer step-up from POST, PATCH, or DELETE methods', async () => {
    localStorage.setItem('token', 'test-access-token');
    localStorage.setItem('activeProfileId', 'profile-2');
    const requests: Array<{ method?: string; authorization?: unknown; profileId?: unknown; challenge?: unknown }> = [];
    const adapter: AxiosAdapter = async (config) => {
      requests.push({
        method: config.method,
        authorization: config.headers.get('Authorization'),
        profileId: config.headers.get('X-Profile-ID'),
        challenge: config.headers.get('X-Step-Up-Challenge'),
      });
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    };

    await api.post('/unprotected-operation', {}, { adapter });
    await api.patch('/unprotected-operation', {}, { adapter });
    await api.delete('/unprotected-operation', { adapter });

    expect(requests.map(({ method }) => method)).toEqual(['post', 'patch', 'delete']);
    expect(requests.every(({ authorization, profileId }) => authorization === 'Bearer test-access-token' && profileId === 'profile-2')).toBe(true);
    expect(requests.every(({ challenge }) => challenge === undefined)).toBe(true);
  });

  it('omits bearer, selected profile, and credentials for public requests', async () => {
    localStorage.setItem('token', 'must-not-be-sent');
    localStorage.setItem('activeProfileId', 'staff-profile');
    const adapter: AxiosAdapter = async (config) => ({
      data: {
        authorization: config.headers.Authorization,
        profileId: config.headers['X-Profile-ID'],
        withCredentials: config.withCredentials,
      },
      status: 202, statusText: 'Accepted', headers: {}, config,
    });

    const { data } = await api.post('/auth/resend-verification', { email: 'person@example.test' }, { skipAuth: true, adapter } as AuthlessRequestConfig);
    expect(data).toEqual({ authorization: undefined, profileId: undefined, withCredentials: false });
  });
});

describe('unexpected step-up mismatch messaging', () => {
  it('keeps request IDs out of user-facing step-up messages', () => {
    const error = new ApiRequestError('Step-up required.', { status: 403, code: 'AUTH_STEP_UP_REQUIRED', requestId: 'req-123' });
    const message = unexpectedStepUpRequiredMessage(error, 'Saving the draft');
    expect(message).toContain('Refresh the page and try again');
    expect(message).not.toContain('req-123');
    expect(error.requestId).toBe('req-123');
    expect(message).not.toContain('API-contract');
    expect(unexpectedStepUpRequiredMessage(new ApiRequestError('Forbidden.', { status: 403, code: 'PERMISSION_REQUIRED' }), 'Saving the draft')).toBeNull();
  });
});

describe('API error normalization', () => {
  it('preserves ROI invalid and unavailable field lists', () => {
    expect(normalizeApiError(responseError(422, {
      code: 'INPUT_ROI_ASSUMPTIONS_INVALID', invalidFields: ['usdNgn', null, 5],
    }))).toMatchObject({ status: 422, code: 'INPUT_ROI_ASSUMPTIONS_INVALID', invalidFields: ['usdNgn'] });
    expect(normalizeApiError(responseError(503, {
      code: 'FEATURE_ROI_MARKET_DATA_UNAVAILABLE', unavailableInputs: ['inflation', 'mmf'],
    }))).toMatchObject({ status: 503, unavailableInputs: ['inflation', 'mmf'] });
  });
  it('normalizes validation envelopes without a message and preserves nested field paths and request IDs', () => {
    const normalized = normalizeApiError(responseError(422, {
      code: 'VALIDATION_FAILED',
      errors: [
        { path: 'canonicalFields.address.postcode', msg: 'Enter a valid postcode.' },
        { path: 'units.0.price', msg: 'Price must be greater than zero.' },
      ],
    }, { 'x-request-id': 'req-validation-1' }));

    expect(normalized).toBeInstanceOf(ApiRequestError);
    expect(normalized).toMatchObject({
      message: 'Enter a valid postcode. Price must be greater than zero.',
      status: 422,
      code: 'VALIDATION_FAILED',
      requestId: 'req-validation-1',
      fieldErrors: [
        { path: 'canonicalFields.address.postcode', msg: 'Enter a valid postcode.' },
        { path: 'units.0.price', msg: 'Price must be greater than zero.' },
      ],
    });
  });

  it('keeps the server message and code while providing safe conflict recovery when a message is absent', () => {
    const conflict = normalizeApiError(responseError(409, { code: 'CONFLICT_PROJECT_VERSION' }));
    expect(conflict).toMatchObject({
      message: 'Some information is already in use or has changed. Review the details and try again.',
      status: 409,
      code: 'CONFLICT_PROJECT_VERSION',
    });

    const explicit = normalizeApiError(responseError(409, { message: 'The project version is stale.', code: 'CONFLICT_PROJECT_VERSION' }));
    expect(explicit.message).toBe('The project version is stale.');
  });

  it('preserves the documented invited-staff first-login password-change gate', () => {
    const normalized = normalizeApiError(responseError(428, {
      code: 'AUTH_INITIAL_PASSWORD_CHANGE_REQUIRED',
      message: 'Set a new password to activate your Admin staff sign-in.',
      passwordChangeRequired: true,
    }));
    expect(normalized).toMatchObject({
      status: 428,
      code: 'AUTH_INITIAL_PASSWORD_CHANGE_REQUIRED',
      passwordChangeRequired: true,
      message: 'Set a new password to activate your Admin staff sign-in.',
    });
  });

  it('preserves a duplicate proxy request reference from a conflict response', () => {
    const normalized = normalizeApiError(responseError(409, {
      code: 'CONFLICT_PROXY_INSPECTION_DUPLICATE',
      message: 'An active inspection request already exists.',
      existingRequestId: 'request-existing-1',
    }));

    expect(normalized).toMatchObject({
      status: 409,
      code: 'CONFLICT_PROXY_INSPECTION_DUPLICATE',
      existingRequestId: 'request-existing-1',
    });
  });

  it('preserves Retry-After for rate-limit recovery without scheduling an automatic retry', () => {
    const normalized = normalizeApiError(responseError(429, { code: 'AUTH_FACTOR_RATE_LIMITED' }, { 'retry-after': '30' }));
    expect(normalized).toMatchObject({ status: 429, code: 'AUTH_FACTOR_RATE_LIMITED', retryAfter: '30' });
    expect(normalized.message).toContain('Wait at least 30 seconds');
    expect(normalized.message).toContain('Too many attempts. Please wait before trying again.');
    expect(retryAfterDelayMs((normalized as ApiRequestError).retryAfter, 0)).toBe(30_000);
    expect(retryAfterDelayMs('Thu, 01 Jan 1970 00:00:10 GMT', 0)).toBe(10_000);
  });

  it('does not recommend blind resubmission for temporary service outages', () => {
    const unavailable = normalizeApiError(responseError(503, { code: 'FEATURE_PROVIDER_UNAVAILABLE' }));
    expect(unavailable.message).toBe('We could not confirm whether this action was completed. Check its latest status before trying again.');
  });

  it('preserves the gazetteer configuration code for the suggestion UI', () => {
    const unavailable = normalizeApiError(responseError(503, { code: 'FEATURE_SEARCH_GAZETTEER_UNCONFIGURED' }));
    expect(unavailable).toMatchObject({ status: 503, code: 'FEATURE_SEARCH_GAZETTEER_UNCONFIGURED' });
  });

  it('preserves durable payment references and reconciliation state from the corrected error DTO', () => {
    const normalized = normalizeApiError(responseError(503, {
      code: 'PAYMENT_INITIALIZATION_OUTCOME_UNKNOWN', message: 'Provider status is unresolved.',
      reference: 'PAY-REF-1', status: 'pending', reconciliationRequired: true,
    }));
    expect(normalized).toMatchObject({ code: 'PAYMENT_INITIALIZATION_OUTCOME_UNKNOWN', reference: 'PAY-REF-1', paymentState: 'pending', reconciliationRequired: true });
  });

  it('treats paid virtual tours as a product-unavailable state', () => {
    const unavailable = normalizeApiError(responseError(503, { code: 'FEATURE_PAID_TOUR_UNAVAILABLE', message: 'Temporary issue.' }));
    expect(unavailable.message).toMatch(/Paid\/live virtual tours are not available/);
    expect(unavailable.message).not.toMatch(/temporarily unavailable/i);
  });

  it('dispatches session cleanup only when an authenticated request returns 401', () => {
    let expirations = 0;
    const onExpired = () => { expirations += 1; };
    window.addEventListener('realtiq:session-expired', onExpired);
    try {
      normalizeApiError(responseError(403, { message: 'Permission denied.', code: 'PERMISSION_PROFILE_REQUIRED' }));
      expect(expirations).toBe(0);
      normalizeApiError(responseError(401, { code: 'AUTH_SESSION_REQUIRED' }));
      expect(expirations).toBe(0);
      normalizeApiError(responseError(401, { code: 'AUTH_SESSION_REQUIRED' }, {}, { Authorization: 'Bearer expired-token' }));
      expect(expirations).toBe(1);
    } finally {
      window.removeEventListener('realtiq:session-expired', onExpired);
    }
  });

  it('returns cancellation unchanged and warns that an unconfirmed timeout may have been processed', () => {
    const cancelled = Object.assign(new Error('canceled'), { code: 'ERR_CANCELED', __CANCEL__: true }) as unknown as AxiosError<unknown>;
    expect(normalizeApiError(cancelled)).toBe(cancelled);

    const timedOut = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }) as AxiosError<unknown>;
    expect(normalizeApiError(timedOut).message).toMatch(/check its latest status.*may already have gone through/i);
  });
});
