import { describe, expect, it } from 'vitest';
import type { AxiosError } from 'axios';
import { normalizeApiError } from './axios';
import { userFacingMessage } from './userFacingMessage';
import { apiErrorMessage } from '../utils/apiErrorMessage';

describe('customer-facing error messages', () => {
  it('explains an existing email without exposing account terminology', () => {
    const message = 'This email is already linked to a REALTIQ account. Sign in with it, then add another profile if you need one.';
    expect(userFacingMessage('Sign in to the existing identity and add a profile.')).toBe(message);
    expect(userFacingMessage('Email already registered for this user type')).toBe(message);
    expect(userFacingMessage('Email already registered as proxy_inspector')).toBe(message);
    expect(apiErrorMessage(new Error('Sign in to the existing identity and add a profile.'), 'Registration failed.')).toBe(message);

    const config = { headers: {} } as AxiosError['config'];
    const error = {
      config,
      response: { status: 409, data: { code: 'CONFLICT_IDENTITY_EMAIL', message: 'Sign in to the existing identity and add a profile.' }, headers: {}, statusText: '', config },
    } as AxiosError;
    expect(normalizeApiError(error)).toMatchObject({ status: 409, code: 'CONFLICT_IDENTITY_EMAIL', message });
  });

  it('keeps clear guidance and hides technical details without guessing their meaning', () => {
    expect(userFacingMessage('Enter a valid postcode.')).toBe('Enter a valid postcode.');
    expect(userFacingMessage('Contact your service provider for more information.')).toBe('Contact your service provider for more information.');
    expect(userFacingMessage('CastError: invalid ObjectId at /api/profiles', { fallback: 'We could not open this profile.' })).toBe('We could not open this profile.');
  });
});
