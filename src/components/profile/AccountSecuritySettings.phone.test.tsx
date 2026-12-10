import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AccountSecuritySettings from './AccountSecuritySettings';
import type { User } from '../../types';

const mocks = vi.hoisted(() => ({
  auth: { activeProfile: null, isLoading: false, refreshUser: vi.fn(), refreshProfiles: vi.fn(), updateUser: vi.fn(), logout: vi.fn() },
  service: { getTwoStep: vi.fn(), enrollTwoStep: vi.fn(), sessions: vi.fn(), getWhatsAppConsent: vi.fn(), setWhatsAppConsent: vi.fn(), startPhoneVerification: vi.fn(), verifyPhone: vi.fn(), phoneVerification: vi.fn(), smsPhoneFallback: vi.fn() },
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => ({ challenge: null, busy: false, error: null }) }));
vi.mock('../../services/authService', () => ({ authService: mocks.service }));
vi.mock('../auth/StepUpDialog', () => ({ default: () => null }));
vi.mock('../auth/AuthenticatorEnrollmentQrCode', () => ({ default: () => null }));

const account = (role: User['role'], phoneVerified?: boolean): User => ({
  _id: 'account-1', name: 'Example User', email: 'user@example.test', phone: '+2348012345678', role, phoneVerified,
});
const challenge = { id: 'challenge-1', state: 'queued', channel: 'sms', receiptStatus: null, receiptAt: null, expiresAt: '2099-01-01T00:00:00.000Z', verifiedAt: null };

describe('account phone verification visibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mocks.auth.isLoading = false;
    mocks.service.getTwoStep.mockResolvedValue({ enabled: true });
    mocks.service.sessions.mockResolvedValue({ sessions: [] });
    mocks.service.getWhatsAppConsent.mockResolvedValue({ enabled: false, updatedAt: null });
    mocks.service.setWhatsAppConsent.mockResolvedValue({ enabled: true, updatedAt: '2026-12-10T12:00:00.000Z' });
    mocks.service.startPhoneVerification.mockResolvedValue(challenge);
    mocks.auth.refreshUser.mockResolvedValue(account('buyer', true));
  });

  it.each(['buyer', 'owner'] as const)('hides all phone verification controls for a verified %s', async (role) => {
    render(<AccountSecuritySettings user={account(role, true)} />);
    await screen.findByText(/Authenticator enabled/);
    expect(screen.queryByRole('heading', { name: 'Phone verification' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send verification code' })).not.toBeInTheDocument();
    expect(mocks.service.startPhoneVerification).not.toHaveBeenCalled();
  });

  it('keeps the current password visible and lets the user show or hide it without submitting', async () => {
    mocks.service.getTwoStep.mockResolvedValue({ enabled: false });
    render(<AccountSecuritySettings user={account('owner', true)} />);
    const password = await screen.findByLabelText('Current password');
    expect(password).toBeVisible();
    expect(password).toHaveAttribute('type', 'password');
    fireEvent.change(password, { target: { value: 'example-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(password).toHaveValue('example-password');
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password).toHaveAttribute('type', 'password');
    expect(mocks.service.enrollTwoStep).not.toHaveBeenCalled();
  });

  it.each(['buyer', 'owner'] as const)('shows the existing flow only for an explicitly unverified %s', async (role) => {
    render(<AccountSecuritySettings user={account(role, false)} />);
    await screen.findByRole('heading', { name: 'Phone verification' });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    await screen.findByLabelText('Verification code');
    expect(mocks.service.startPhoneVerification).toHaveBeenCalledWith(expect.any(String), 'sms');
  });

  it('requires an explicit WhatsApp choice and keeps consent separate from SMS', async () => {
    mocks.service.startPhoneVerification.mockResolvedValue({ ...challenge, channel: 'whatsapp' });
    render(<AccountSecuritySettings user={account('buyer', false)} />);
    const whatsapp = await screen.findByRole('radio', { name: 'WhatsApp' });
    expect(whatsapp).toBeDisabled();
    fireEvent.click(await screen.findByRole('button', { name: 'Agree to WhatsApp messages' }));
    await waitFor(() => expect(whatsapp).toBeEnabled());
    expect(mocks.service.setWhatsAppConsent).toHaveBeenCalledWith(true);
    fireEvent.click(whatsapp);
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    await waitFor(() => expect(mocks.service.startPhoneVerification).toHaveBeenCalledWith(expect.any(String), 'whatsapp'));
    expect(mocks.service.startPhoneVerification).toHaveBeenCalledTimes(1);
  });

  it('allows WhatsApp opt-out and reloads consent when the saved phone changes', async () => {
    mocks.service.getWhatsAppConsent.mockResolvedValueOnce({ enabled: true, updatedAt: 'now' }).mockResolvedValueOnce({ enabled: false, updatedAt: null });
    mocks.service.setWhatsAppConsent.mockResolvedValue({ enabled: false, updatedAt: 'later' });
    const { rerender } = render(<AccountSecuritySettings user={account('owner', false)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off WhatsApp' }));
    await waitFor(() => expect(mocks.service.setWhatsAppConsent).toHaveBeenCalledWith(false));
    rerender(<AccountSecuritySettings user={{ ...account('owner', false), phone: '+2348022222222' }} />);
    await waitFor(() => expect(mocks.service.getWhatsAppConsent).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('radio', { name: 'WhatsApp' })).toBeDisabled();
  });

  it('reuses the same key after an uncertain start instead of changing method', async () => {
    mocks.service.startPhoneVerification.mockRejectedValueOnce(new Error('Could not confirm the request')).mockResolvedValueOnce(challenge);
    render(<AccountSecuritySettings user={account('buyer', false)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    await screen.findByRole('button', { name: 'Check request again' });
    expect(screen.getByRole('radio', { name: 'SMS' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Check request again' }));
    await waitFor(() => expect(mocks.service.startPhoneVerification).toHaveBeenCalledTimes(2));
    expect(mocks.service.startPhoneVerification.mock.calls[0]).toEqual(mocks.service.startPhoneVerification.mock.calls[1]);
  });

  it('keeps an unknown WhatsApp result visible without SMS fallback', async () => {
    mocks.service.getWhatsAppConsent.mockResolvedValue({ enabled: true, updatedAt: 'now' });
    mocks.service.startPhoneVerification.mockResolvedValue({ ...challenge, channel: 'whatsapp', state: 'outcome_unknown' });
    render(<AccountSecuritySettings user={account('buyer', false)} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'WhatsApp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(await screen.findByText(/checking whether this code was sent/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use SMS for this code' })).not.toBeInTheDocument();
  });

  it('checks the same challenge after a lost SMS fallback response', async () => {
    mocks.service.getWhatsAppConsent.mockResolvedValue({ enabled: true, updatedAt: 'now' });
    mocks.service.startPhoneVerification.mockResolvedValue({ ...challenge, channel: 'whatsapp', state: 'failed' });
    mocks.service.smsPhoneFallback.mockRejectedValue(new Error('Response lost'));
    mocks.service.phoneVerification.mockResolvedValue({ ...challenge, channel: 'sms', state: 'queued' });
    render(<AccountSecuritySettings user={account('buyer', false)} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'WhatsApp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use SMS for this code' }));
    await waitFor(() => expect(mocks.service.phoneVerification).toHaveBeenCalledWith('challenge-1'));
    expect(mocks.service.smsPhoneFallback).toHaveBeenCalledTimes(1);
    expect(mocks.service.startPhoneVerification).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Use SMS for this code' })).not.toBeInTheDocument();
  });

  it('blocks another fallback until a failed status check is refreshed', async () => {
    mocks.service.getWhatsAppConsent.mockResolvedValue({ enabled: true, updatedAt: 'now' });
    const failedWhatsApp = { ...challenge, channel: 'whatsapp', state: 'failed' };
    mocks.service.startPhoneVerification.mockResolvedValue(failedWhatsApp);
    mocks.service.smsPhoneFallback.mockRejectedValue(new Error('Response lost'));
    mocks.service.phoneVerification.mockRejectedValueOnce(new Error('Status unavailable')).mockResolvedValueOnce(failedWhatsApp);
    render(<AccountSecuritySettings user={account('buyer', false)} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'WhatsApp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use SMS for this code' }));
    expect(await screen.findByText(/could not confirm the switch to SMS/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use SMS for this code' })).not.toBeInTheDocument();
    expect(mocks.service.smsPhoneFallback).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh status' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use SMS for this code' })).toBeInTheDocument());
    expect(mocks.service.smsPhoneFallback).toHaveBeenCalledTimes(1);
  });

  it('does not offer code entry after the server expiry', async () => {
    mocks.service.startPhoneVerification.mockResolvedValue({ ...challenge, expiresAt: '2020-01-01T00:00:00.000Z' });
    render(<AccountSecuritySettings user={account('owner', false)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(await screen.findByText(/Your code has expired/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Verification code')).not.toBeInTheDocument();
  });

  it('does not flash a verification prompt while the account is loading or the flag is missing', async () => {
    mocks.auth.isLoading = true;
    const { rerender } = render(<AccountSecuritySettings user={account('buyer', false)} />);
    await screen.findByText('Loading account verification status…');
    expect(screen.queryByRole('button', { name: 'Send verification code' })).not.toBeInTheDocument();
    mocks.auth.isLoading = false;
    rerender(<AccountSecuritySettings user={account('buyer')} />);
    expect(screen.getByText('Account phone verification status is unavailable.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Phone verification' })).not.toBeInTheDocument();
  });

  it.each(['buyer', 'owner'] as const)('refreshes account state after confirmation and immediately removes the %s section', async (role) => {
    const { rerender } = render(<AccountSecuritySettings user={account(role, false)} />);
    mocks.service.verifyPhone.mockResolvedValue({ ...challenge, state: 'verified', verifiedAt: '2026-11-11T10:00:00.000Z' });
    mocks.auth.refreshUser.mockImplementation(async () => {
      const current = account(role, true);
      rerender(<AccountSecuritySettings user={current} />);
      return current;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    fireEvent.change(await screen.findByLabelText('Verification code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(mocks.auth.refreshUser).toHaveBeenCalledTimes(1));
    expect(mocks.service.verifyPhone).toHaveBeenCalledWith('challenge-1', '123456');
    expect(screen.queryByRole('heading', { name: 'Phone verification' })).not.toBeInTheDocument();
  });

  it('does not treat the challenge result as authoritative when account refresh fails', async () => {
    render(<AccountSecuritySettings user={account('buyer', false)} />);
    mocks.service.verifyPhone.mockResolvedValue({ ...challenge, state: 'verified', verifiedAt: '2026-11-11T10:00:00.000Z' });
    mocks.auth.refreshUser.mockRejectedValue(new Error('Account unavailable. Retry status refresh.'));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    fireEvent.change(await screen.findByLabelText('Verification code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('Account unavailable. Retry status refresh.')).toBeInTheDocument();
    expect(screen.queryByText('Phone verified.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh status' })).toBeInTheDocument();
    await act(async () => undefined);
  });
});
