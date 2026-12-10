import api, { ApiRequestError, type AccountRequestConfig, type AuthlessRequestConfig } from '../lib/axios';
import type { User, LoginPayload, RegisterPayload } from '../types';
import { parseAdminAccessProjection, type AdminAccessProjection } from './adminAccessService';

export interface AuthenticatedLoginResponse {
  user: User;
  token: string;
  adminAccess?: AdminAccessProjection;
}

export interface LoginSecondFactorChallenge {
  code: 'AUTH_SECOND_FACTOR_REQUIRED';
  challengeId: string;
  expiresAt: string;
  method: 'totp';
}

export interface CompleteStaffInvitationPayload {
  email: string;
  temporaryPassword: string;
  newPassword: string;
}

export const isInitialStaffPasswordChangeRequired = (error: unknown): error is ApiRequestError =>
  error instanceof ApiRequestError && error.status === 428 &&
  error.code === 'AUTH_INITIAL_PASSWORD_CHANGE_REQUIRED' && error.passwordChangeRequired === true;

export type LoginResponse = AuthenticatedLoginResponse | LoginSecondFactorChallenge;

export const EMAIL_UNVERIFIED_LOGIN_MESSAGE = 'Please verify your email address before logging in. Check your inbox for the verification link.';

export const isEmailUnverifiedLoginError = (error: unknown): error is ApiRequestError =>
  error instanceof ApiRequestError && error.status === 403 && error.message === EMAIL_UNVERIFIED_LOGIN_MESSAGE;

export const isLoginSecondFactorChallenge = (response: LoginResponse): response is LoginSecondFactorChallenge =>
  'code' in response && response.code === 'AUTH_SECOND_FACTOR_REQUIRED';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseAuthenticatedLoginResponse = (value: unknown): AuthenticatedLoginResponse => {
  if (!isRecord(value) || !isRecord(value.user) || typeof value.token !== 'string' || !value.token) {
    throw new Error('The sign-in response was incomplete. Please try signing in again.');
  }
  const user = value.user as unknown as User;
  if (user.role === 'admin') {
    return {
      user,
      token: value.token,
      adminAccess: parseAdminAccessProjection(value.adminAccess),
    };
  }
  return { user, token: value.token };
};

export const parseLoginResponse = (value: unknown, status: number): LoginResponse => {
  if (status === 202) {
    if (
      isRecord(value) &&
      value.code === 'AUTH_SECOND_FACTOR_REQUIRED' &&
      typeof value.challengeId === 'string' && value.challengeId.length > 0 &&
      typeof value.expiresAt === 'string' && Number.isFinite(Date.parse(value.expiresAt)) &&
      value.method === 'totp' &&
      !('user' in value) && !('token' in value)
    ) {
      return value as unknown as LoginSecondFactorChallenge;
    }
    throw new Error('The sign-in verification challenge response was incomplete. Start sign-in again or contact support.');
  }

  if (status !== 200) throw new Error('The sign-in response used an unsupported status. Please try again.');
  return parseAuthenticatedLoginResponse(value);
};

export interface RegisterResponse {
  message?: string;
  user: User;
  token?: string;
}

export interface VerifyEmailResponse {
  message: string;
}

export type RecoveryRole = 'buyer' | 'owner';

export interface ForgotPasswordPayload {
  email: string;
  role: RecoveryRole;
}

export interface ResetPasswordPayload {
  token: string;
  password: string;
}

export interface AuthMessageResponse {
  message: string;
}

export interface ResendVerificationEmailResponse {
  code: 'AUTH_EMAIL_REQUEST_ACCEPTED';
  message: string;
}

export interface TwoStepEnrollment {
  secret: string;
  provisioningUri: string;
  expiresAt: string;
}

export interface PhoneVerificationStatus {
  id: string;
  state: 'queued' | 'sending' | 'sent' | 'retry' | 'activation_pending' | 'outcome_unknown' | 'failed' | 'expired' | 'revoked' | 'locked' | 'verified';
  channel: 'sms' | 'whatsapp';
  receiptStatus: 'sent' | 'delivered' | 'failed' | null;
  receiptAt: string | null;
  expiresAt: string;
  sentAt?: string | null;
  verifiedAt?: string | null;
  errorCode?: string | null;
}

export interface WhatsAppConsent { enabled: boolean; updatedAt: string | null }
const accountRequest = { skipProfile: true, headers: { 'Cache-Control': 'no-store' } } as AccountRequestConfig;

export interface PhoneVerificationEvent {
  id: string;
  challengeId: string;
  action: string;
  attempt: number;
  at: string;
  errorCode?: string;
}

export interface AuthSession {
  id: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

export const authService = {
  async getTwoStep(): Promise<{ enabled: boolean }> {
    const { data } = await api.get<{ enabled: boolean }>('/auth/two-step');
    return data;
  },

  async enrollTwoStep(body: { password: string }): Promise<TwoStepEnrollment> {
    const { data } = await api.post<TwoStepEnrollment>('/auth/two-step/enroll', body);
    return data;
  },

  async confirmTwoStep(code: string): Promise<{ enabled: true }> {
    const { data } = await api.post<{ enabled: true }>('/auth/two-step/confirm', { code });
    return data;
  },

  async account(): Promise<User & { adminAccess?: AdminAccessProjection }> {
    const { data } = await api.get<User & { adminAccess?: AdminAccessProjection }>('/auth/account');
    return data;
  },

  async logout(token: string): Promise<void> {
    await api.post('/auth/logout', undefined, { headers: { Authorization: `Bearer ${token}` } });
  },
  async login(payload: LoginPayload): Promise<LoginResponse> {
    // The selected login portal is a frontend hint only; the mounted login DTO is email/password.
    const { email, password } = payload;
    const { data, status } = await api.post<unknown>('/auth/login', { email, password });
    return parseLoginResponse(data, status);
  },

  async completeLoginSecondFactor(challengeId: string, code: string): Promise<AuthenticatedLoginResponse> {
    const { data, status } = await api.post<unknown>('/auth/login/second-factor', { challengeId, code });
    if (status !== 200) throw new Error('The authenticator response used an unsupported status. Please try signing in again.');
    return parseAuthenticatedLoginResponse(data);
  },

  async completeStaffInvitation(body: CompleteStaffInvitationPayload): Promise<{ passwordUpdated: true; loginRequired: true }> {
    const { data, status } = await api.post<unknown>('/auth/staff-invitations/complete', body, { skipAuth: true } as AuthlessRequestConfig);
    if (status !== 200 || !isRecord(data) || data.passwordUpdated !== true || data.loginRequired !== true) {
      throw new Error('The password setup response could not be confirmed. Contact an Executive if the invitation is no longer valid.');
    }
    return { passwordUpdated: true, loginRequired: true };
  },

  async register(payload: RegisterPayload): Promise<RegisterResponse> {
    const { data } = await api.post<RegisterResponse>('/auth/register', payload);
    return data;
  },

  async resendVerificationEmail(email: string): Promise<ResendVerificationEmailResponse> {
    const { data, status } = await api.post<unknown>('/auth/resend-verification', { email }, { skipAuth: true } as AuthlessRequestConfig);
    if (status !== 202 || !isRecord(data) || data.code !== 'AUTH_EMAIL_REQUEST_ACCEPTED' || typeof data.message !== 'string') {
      throw new Error('The verification email request could not be confirmed. Please wait before trying again.');
    }
    return { code: 'AUTH_EMAIL_REQUEST_ACCEPTED', message: data.message };
  },

  async verifyEmail(token: string): Promise<VerifyEmailResponse> {
    const { data } = await api.get<VerifyEmailResponse>(`/auth/verify-email/${token}`);
    return data;
  },

  async forgotPassword(payload: ForgotPasswordPayload): Promise<AuthMessageResponse> {
    const { data } = await api.post<AuthMessageResponse>('/auth/forgot-password', payload);
    return data;
  },

  async resetPassword(payload: ResetPasswordPayload): Promise<AuthMessageResponse> {
    const { data } = await api.post<AuthMessageResponse>('/auth/reset-password', payload);
    return data;
  },

  async getWhatsAppConsent(): Promise<WhatsAppConsent> {
    const { data } = await api.get<WhatsAppConsent>('/auth/whatsapp-consent', accountRequest);
    return data;
  },

  async setWhatsAppConsent(enabled: boolean): Promise<WhatsAppConsent> {
    const { data } = await api.patch<WhatsAppConsent>('/auth/whatsapp-consent', { enabled }, { skipProfile: true } as AccountRequestConfig);
    return data;
  },

  async startPhoneVerification(idempotencyKey: string, channel: 'sms' | 'whatsapp' = 'sms'): Promise<PhoneVerificationStatus> {
    const { data } = await api.post<PhoneVerificationStatus>('/auth/phone-verification', { channel }, {
      skipProfile: true,
      headers: { 'Idempotency-Key': idempotencyKey },
    } as AccountRequestConfig);
    return data;
  },

  async smsPhoneFallback(id: string): Promise<PhoneVerificationStatus> {
    const { data } = await api.post<PhoneVerificationStatus>(`/auth/phone-verification/${encodeURIComponent(id)}/sms-fallback`, {}, { skipProfile: true } as AccountRequestConfig);
    return data;
  },

  async phoneVerificationHistory(limit = 25, before?: string): Promise<{ events: PhoneVerificationEvent[]; nextCursor: string | null }> {
    const { data } = await api.get<{ events: PhoneVerificationEvent[]; nextCursor: string | null }>('/auth/phone-verification/history', {
      ...accountRequest,
      params: { limit, ...(before ? { before } : {}) },
    });
    return data;
  },

  async phoneVerification(id: string): Promise<PhoneVerificationStatus> {
    const { data } = await api.get<PhoneVerificationStatus>(`/auth/phone-verification/${encodeURIComponent(id)}`, accountRequest);
    return data;
  },

  async verifyPhone(id: string, code: string): Promise<PhoneVerificationStatus> {
    const { data } = await api.post<PhoneVerificationStatus>(`/auth/phone-verification/${encodeURIComponent(id)}/verify`, { code }, { skipProfile: true } as AccountRequestConfig);
    return data;
  },

  async cancelPhoneVerification(id: string): Promise<PhoneVerificationStatus> {
    const { data } = await api.delete<PhoneVerificationStatus>(`/auth/phone-verification/${encodeURIComponent(id)}`, { skipProfile: true } as AccountRequestConfig);
    return data;
  },

  async revokeOtherSessions(): Promise<unknown> {
    const { data } = await api.delete<unknown>('/auth/sessions/others');
    return data;
  },

  async sessions(): Promise<{ sessions: AuthSession[] }> {
    const { data } = await api.get<{ sessions: AuthSession[] }>('/auth/sessions');
    return data;
  },

  async revokeSession(id: string): Promise<{ revoked: number }> {
    const { data } = await api.delete<{ revoked: number }>(`/auth/sessions/${encodeURIComponent(id)}`);
    return data;
  },
};
