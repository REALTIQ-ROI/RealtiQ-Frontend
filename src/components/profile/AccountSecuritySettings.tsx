import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { ApiRequestError, unexpectedStepUpRequiredMessage } from '../../lib/axios';
import { authService, type AuthSession, type PhoneVerificationEvent, type PhoneVerificationStatus } from '../../services/authService';
import { profileService } from '../../services/profileService';
import { userService } from '../../services/userService';
import type { UpdateUserPayload, User } from '../../types';
import { getAuthenticatorAccountEmail } from '../../utils/authenticatorEnrollment';
import Button from '../ui/Button';
import StepUpDialog from '../auth/StepUpDialog';
import AuthenticatorEnrollmentQrCode from '../auth/AuthenticatorEnrollmentQrCode';

interface AccountSecuritySettingsProps {
  user: User;
}

const e164Phone = /^\+[1-9]\d{1,14}$/;
const phoneVerificationLabel = (state: string) => ({ pending: 'Waiting for code', sent: 'Code sent', verified: 'Phone number confirmed', expired: 'Code expired', cancelled: 'Cancelled', failed: 'Could not send code' }[state] ?? 'Status update');
const phoneVerificationActionLabel = (action: string) => ({ requested: 'Code requested', sent: 'Code sent', verified: 'Phone number confirmed', failed: 'Verification unsuccessful', cancelled: 'Verification cancelled', expired: 'Code expired', challenge_created: 'Code requested', challenge_verified: 'Phone number confirmed' }[action] ?? 'Verification update');

const errorText = (error: unknown) => {
  if (error instanceof ApiRequestError) return error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
};

const AccountSecuritySettings = ({ user }: AccountSecuritySettingsProps) => {
  const { activeProfile, isLoading: accountLoading, logout, updateUser, refreshProfiles, refreshUser } = useAuth();
  const stepUp = useBoundStepUp<unknown>();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessions, setSessions] = useState<AuthSession[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const [phoneChallenge, setPhoneChallenge] = useState<PhoneVerificationStatus | null>(null);
  const [phoneCode, setPhoneCode] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneHistory, setPhoneHistory] = useState<PhoneVerificationEvent[] | null>(null);
  const [signatoryIdentityId, setSignatoryIdentityId] = useState(user._id);
  const [authorityEvidenceId, setAuthorityEvidenceId] = useState('');
  const [signatoryExpiresAt, setSignatoryExpiresAt] = useState('');
  const [signatoryError, setSignatoryError] = useState<string | null>(null);
  const [signatorySuccess, setSignatorySuccess] = useState<string | null>(null);
  const [twoStepEnabled, setTwoStepEnabled] = useState<boolean | null>(null);
  const [twoStepPassword, setTwoStepPassword] = useState('');
  const [showTwoStepPassword, setShowTwoStepPassword] = useState(false);
  const [twoStepCode, setTwoStepCode] = useState('');
  const [twoStepEnrollment, setTwoStepEnrollment] = useState<Awaited<ReturnType<typeof authService.enrollTwoStep>> | null>(null);
  const [twoStepBusy, setTwoStepBusy] = useState(false);
  const [twoStepError, setTwoStepError] = useState<string | null>(null);
  const twoStepAccountEmail = getAuthenticatorAccountEmail(twoStepEnrollment?.provisioningUri ?? '', user.email);
  const [pendingStepUp, setPendingStepUp] = useState<'identity' | 'signatory' | null>(null);
  const [profileVisibility, setProfileVisibility] = useState<'private' | 'public'>('private');
  const [profileFollowable, setProfileFollowable] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [privacyMessage, setPrivacyMessage] = useState<string | null>(null);
  const [privacySaving, setPrivacySaving] = useState(false);
  const startKeyRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void authService.getTwoStep().then((result) => { if (active) setTwoStepEnabled(result.enabled); })
      .catch((raw) => { if (active) setTwoStepError(errorText(raw)); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setSessionsLoading(true);
    void authService.sessions().then((result) => {
      if (active) setSessions(result.sessions);
    }).catch((raw) => {
      if (active) setSessionsError(errorText(raw));
    }).finally(() => {
      if (active) setSessionsLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setProfileVisibility(activeProfile?.visibility === 'public' ? 'public' : 'private');
    setProfileFollowable(Boolean(activeProfile?.followable));
  }, [activeProfile?.id, activeProfile?.visibility, activeProfile?.followable]);

  const beginTwoStepEnrollment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (twoStepBusy || twoStepEnabled || !twoStepPassword) return;
    setTwoStepBusy(true); setTwoStepError(null);
    try {
      const enrollment = await authService.enrollTwoStep({ password: twoStepPassword });
      if (!enrollment.secret || !enrollment.provisioningUri || !Number.isFinite(Date.parse(enrollment.expiresAt)) || Date.parse(enrollment.expiresAt) <= Date.now()) throw new Error('The authenticator enrollment response is incomplete or expired. Refresh status and try again.');
      setTwoStepEnrollment(enrollment);
      setTwoStepPassword('');
    } catch (raw) { setTwoStepError(errorText(raw)); }
    finally { setTwoStepBusy(false); }
  };

  const confirmTwoStepEnrollment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!twoStepEnrollment || twoStepBusy || !/^\d{6}$/.test(twoStepCode)) return;
    if (Date.parse(twoStepEnrollment.expiresAt) <= Date.now()) { setTwoStepEnrollment(null); setTwoStepCode(''); setTwoStepError('This enrollment expired. Start again to receive a fresh authenticator setup.'); return; }
    setTwoStepBusy(true); setTwoStepError(null);
    try {
      const result = await authService.confirmTwoStep(twoStepCode);
      setTwoStepEnabled(result.enabled); setTwoStepEnrollment(null); setTwoStepCode('');
      toast.success('Authenticator verification is enabled for this account.');
    } catch (raw) { setTwoStepError(errorText(raw)); }
    finally { setTwoStepBusy(false); }
  };

  const requestIdentityChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIdentityError(null);
    const nextName = name.trim();
    const nextPhone = phone.trim();
    if (!nextName || nextName.length > 120) {
      setIdentityError('Name must be between 1 and 120 characters.');
      return;
    }
    if (nextPhone !== (user.phone ?? '') && nextPhone && !e164Phone.test(nextPhone)) {
      setIdentityError('Start with + and your country code, then enter the number without spaces (for example, +2348012345678).');
      return;
    }
    if ((user.phone ?? '') && !nextPhone) {
      setIdentityError('A saved phone number cannot be removed here. Enter a replacement number or restore the current one.');
      return;
    }

    const body: UpdateUserPayload = {};
    if (nextName !== user.name) body.name = nextName;
    if (nextPhone !== (user.phone ?? '')) body.phone = nextPhone;
    if (!Object.keys(body).length) {
      setIdentityError('There are no account identity changes to save.');
      return;
    }

    setSavingIdentity(true);
    const started = await stepUp.begin({
      method: 'PATCH',
      path: `/api/users/${encodeURIComponent(user._id)}`,
      body,
      label: 'Update your account identity',
      execute: (challengeId, exactBody) => userService.updateUser(user._id, exactBody, challengeId),
    });
    setSavingIdentity(false);
    if (started) setPendingStepUp('identity');
    if (!started) setIdentityError(stepUp.getError() ?? 'The secure update could not start. Refresh the account state and try again.');
  };

  const requestSignatory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSignatoryError(null);
    setSignatorySuccess(null);
    const identityId = signatoryIdentityId.trim();
    const evidenceId = authorityEvidenceId.trim();
    const expiration = Date.parse(signatoryExpiresAt);
    if (!identityId || !evidenceId || !Number.isFinite(expiration) || expiration <= Date.now()) {
      setSignatoryError('Add the member reference, the document reference that confirms their authority, and a future expiry date.');
      return;
    }
    const body = { identityId, authorityEvidenceId: evidenceId, expiresAt: new Date(expiration).toISOString() };
    const started = await stepUp.begin({
      method: 'POST',
      path: '/api/profiles/current/signatories',
      body,
      label: 'Request organization signatory authority',
      execute: (challengeId, exactBody) => profileService.submitSignatory(exactBody, challengeId),
    });
    if (started) setPendingStepUp('signatory');
    if (!started) setSignatoryError(stepUp.getError() ?? 'The secure request could not start. Refresh the organization state and try again.');
  };

  const requestProfilePrivacy = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPrivacyError(null);
    setPrivacyMessage(null);
    if (!activeProfile || !Array.isArray(activeProfile.permissions) || !activeProfile.permissions.includes('team.manage')) {
      setPrivacyError('You do not have access to change privacy settings for this profile.');
      return;
    }
    if (!Number.isInteger(activeProfile.version) || activeProfile.version < 0) {
      setPrivacyError("We couldn't check your latest profile details. Refresh the page before changing privacy settings.");
      return;
    }
    const visibility = activeProfile.kind === 'buyer' ? 'private' : profileVisibility;
    const followable = visibility === 'public' && profileFollowable;
    const body = { visibility, followable, expectedVersion: activeProfile.version };
    setPrivacySaving(true);
    try {
      await profileService.updatePrivacy(body, activeProfile.id);
      await refreshProfiles();
      setPrivacyMessage('Your privacy settings have been updated.');
    } catch (raw) {
      const mismatch = unexpectedStepUpRequiredMessage(raw, 'Saving profile privacy settings');
      if (mismatch) setPrivacyError(mismatch);
      else if (raw instanceof ApiRequestError && raw.status === 409) {
        await refreshProfiles();
        setPrivacyError('The profile changed before this update. Current profile settings were refreshed; review them before saving again.');
      } else setPrivacyError(errorText(raw));
    } finally {
      setPrivacySaving(false);
    }
  };

  const completeStepUp = async (code: string) => {
    const action = pendingStepUp;
    const result = await stepUp.complete(code);
    if (!result.ok) {
      const message = result.error ?? stepUp.error ?? 'We could not save this change. Refresh the page and try again.';
      if (action === 'signatory') setSignatoryError(message);
      else setIdentityError(message);
      return false;
    }
    setPendingStepUp(null);
    if (action === 'signatory') {
      setAuthorityEvidenceId('');
      setSignatorySuccess('The request was submitted. Signatory authority is not active unless and until independent staff review approves it.');
      return true;
    }
    if (typeof result.value === 'object' && result.value !== null && '_id' in result.value && 'name' in result.value && 'email' in result.value && 'role' in result.value) {
      updateUser(result.value as User);
    }
    toast.success('Your account details have changed. Sign in again to continue.');
    logout();
    return true;
  };

  const revokeOtherSessions = async () => {
    if (sessionBusy || !window.confirm('Sign out all other sessions? This device will remain signed in.')) return;
    setSessionBusy(true);
    setSessionMessage(null);
    try {
      await authService.revokeOtherSessions();
      setSessionMessage('Other devices have been signed out. This device remains signed in.');
      setSessions((current) => current.filter((session) => session.current));
    } catch (error) {
      setSessionMessage(errorText(error));
    } finally {
      setSessionBusy(false);
    }
  };

  const refreshSessions = async () => {
    if (sessionsLoading || sessionBusy) return;
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const result = await authService.sessions();
      setSessions(result.sessions);
    } catch (raw) {
      setSessionsError(errorText(raw));
    } finally {
      setSessionsLoading(false);
    }
  };

  const revokeSession = async (session: AuthSession) => {
    if (session.current || sessionBusy || !window.confirm('Sign out this session? This cannot be undone.')) return;
    setSessionBusy(true);
    setSessionMessage(null);
    setSessionsError(null);
    try {
      const result = await authService.revokeSession(session.id);
      setSessionMessage(result.revoked > 0 ? 'The session was revoked.' : 'The session is still active. Refresh the list to check its latest status.');
      const refreshed = await authService.sessions();
      setSessions(refreshed.sessions);
    } catch (raw) {
      setSessionsError(errorText(raw));
    } finally {
      setSessionBusy(false);
    }
  };

  const startPhoneChallenge = async () => {
    if (accountLoading || user.phoneVerified !== false || !user.phone || phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      if (!startKeyRef.current) startKeyRef.current = crypto.randomUUID();
      const status = await authService.startPhoneVerification(startKeyRef.current);
      startKeyRef.current = null;
      setPhoneChallenge(status);
      setPhoneCode('');
    } catch (error) {
      // Keep the same idempotency key so an explicit retry cannot create a second delivery.
      setPhoneError(errorText(error));
    } finally {
      setPhoneBusy(false);
    }
  };

  const refreshPhoneChallenge = async () => {
    if (!phoneChallenge || phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      setPhoneChallenge(await authService.phoneVerification(phoneChallenge.id));
      await refreshUser();
    } catch (error) {
      setPhoneError(errorText(error));
    } finally {
      setPhoneBusy(false);
    }
  };

  const submitPhoneCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (user.phoneVerified !== false || !phoneChallenge || phoneBusy || !/^\d+$/.test(phoneCode)) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      setPhoneChallenge(await authService.verifyPhone(phoneChallenge.id, phoneCode));
      setPhoneCode('');
      await refreshUser();
    } catch (error) {
      setPhoneError(errorText(error));
    } finally {
      setPhoneBusy(false);
    }
  };

  const cancelPhoneChallenge = async () => {
    if (!phoneChallenge || phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      await authService.cancelPhoneVerification(phoneChallenge.id);
      startKeyRef.current = null;
      setPhoneChallenge(null);
      setPhoneCode('');
    } catch (error) {
      setPhoneError(errorText(error));
    } finally {
      setPhoneBusy(false);
    }
  };

  const loadPhoneHistory = async () => {
    if (phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      const result = await authService.phoneVerificationHistory();
      setPhoneHistory(result.events);
    } catch (error) {
      setPhoneError(errorText(error));
    } finally {
      setPhoneBusy(false);
    }
  };

  const refreshPhoneAccount = async () => {
    if (phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try { await refreshUser(); }
    catch (error) { setPhoneError(errorText(error)); }
    finally { setPhoneBusy(false); }
  };

  const verified = Boolean(phoneChallenge?.verifiedAt);

  return (
    <section className="space-y-5 rounded-xl border border-outline-variant/10 bg-surface-container-lowest p-6 sm:p-8">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">Account security</p>
        <h3 className="mt-1 text-xl font-bold">Identity and sign-in</h3>
        <p className="mt-1 text-sm text-secondary">Account-level changes are separate from the selected profile and require current-session verification.</p>
      </div>

      <form className="space-y-4" onSubmit={(event) => void requestIdentityChange(event)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-xs font-bold text-secondary" htmlFor="account-security-name">
            Full name
            <input id="account-security-name" className="w-full rounded-lg border border-outline-variant/20 px-4 py-3 text-sm font-normal text-on-surface" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} autoComplete="name" />
          </label>
          <label className="space-y-1.5 text-xs font-bold text-secondary" htmlFor="account-security-phone">
            Phone number
            <input id="account-security-phone" className="w-full rounded-lg border border-outline-variant/20 px-4 py-3 text-sm font-normal text-on-surface" value={phone} onChange={(event) => setPhone(event.target.value)} type="tel" autoComplete="tel" placeholder="+2348012345678" />
          </label>
        </div>
        <p className="text-xs text-secondary">Enter your phone number with its country code, starting with + and without spaces. Changing your name or phone number signs you out and may require you to confirm your details again.</p>
        {identityError ? <p role="alert" className="text-sm text-error">{identityError}</p> : null}
        <Button type="submit" disabled={savingIdentity || Boolean(stepUp.challenge)} loading={savingIdentity} loadingLabel="Preparing secure update…">Save account details</Button>
      </form>

      <div className="grid gap-4 border-t border-outline-variant/10 pt-5 lg:grid-cols-2">
        {accountLoading ? <p role="status" className="text-sm text-secondary">Loading account verification status…</p> : user.phoneVerified === false ? <section className="rounded-lg bg-surface-container-low p-4" aria-labelledby="phone-verification-heading">
          <h4 id="phone-verification-heading" className="font-bold">Phone verification</h4>
          <p className="mt-1 text-sm text-secondary">SMS is sent to the phone number saved on this account. Phone verification does not replace identity or organization verification.</p>
          {!user.phone ? <p className="mt-3 text-sm text-amber-800">Add your phone number with its country code (for example, +2348012345678), save it, then sign in again to request a verification code.</p> : null}
          {phoneChallenge ? <div className="mt-3 rounded-md bg-white p-3 text-sm">
            <p><strong>Status:</strong> {phoneVerificationLabel(phoneChallenge.state)}</p>
            <p><strong>Expires:</strong> {new Date(phoneChallenge.expiresAt).toLocaleString()}</p>
            {phoneChallenge.errorCode ? <p className="text-amber-800">We could not confirm that the code was sent. Check again before requesting another code.</p> : null}
            {phoneChallenge.sentAt ? <p><strong>Sent:</strong> {new Date(phoneChallenge.sentAt).toLocaleString()}</p> : null}
            {verified ? <p role="status" className="mt-2 font-semibold">Phone confirmation received. Refresh account status to confirm verification.</p> : null}
          </div> : null}
          {phoneError ? <p role="alert" className="mt-3 text-sm text-error">{phoneError}</p> : null}
          {phoneHistory ? <div className="mt-3 rounded-md bg-white p-3"><h5 className="text-xs font-bold">Recent verification activity</h5>{phoneHistory.length ? <ul className="mt-2 space-y-2">{phoneHistory.map((event) => <li key={event.id} className="border-t pt-2 text-xs"><span className="font-semibold">{phoneVerificationActionLabel(event.action)}</span> · attempt {event.attempt} · {new Date(event.at).toLocaleString()}{event.errorCode ? <span className="ml-1 text-amber-800">This attempt needs attention.</span> : null}</li>)}</ul> : <p className="mt-1 text-xs text-secondary">There is no recent verification activity.</p>}</div> : null}
          {!phoneChallenge ? <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" disabled={!user.phone || phoneBusy} loading={phoneBusy} loadingLabel="Requesting…" onClick={() => void startPhoneChallenge()}>Send verification code</Button>
            <Button type="button" variant="secondary" disabled={phoneBusy} onClick={() => void loadPhoneHistory()}>Load recent history</Button>
          </div> : <>
            {!verified ? <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => void submitPhoneCode(event)}>
              <label className="min-w-40 flex-1 space-y-1 text-xs font-bold" htmlFor="phone-verification-code">Verification code
                <input id="phone-verification-code" className="w-full rounded-lg border border-outline-variant/20 bg-white px-3 py-2 text-sm font-normal" inputMode="numeric" autoComplete="one-time-code" value={phoneCode} onChange={(event) => setPhoneCode(event.target.value.replace(/\D/g, ''))} />
              </label>
              <Button type="submit" disabled={phoneBusy || !/^\d+$/.test(phoneCode)} loading={phoneBusy} loadingLabel="Verifying…">Verify</Button>
            </form> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" disabled={phoneBusy} onClick={() => void refreshPhoneChallenge()}>Refresh status</Button>
              {!verified ? <Button type="button" variant="secondary" disabled={phoneBusy} onClick={() => void cancelPhoneChallenge()}>Cancel request</Button> : null}
              <Button type="button" variant="secondary" disabled={phoneBusy} onClick={() => void loadPhoneHistory()}>Load recent history</Button>
            </div>
          </>}
          <p className="mt-3 text-xs text-secondary">If text message verification is temporarily unavailable, we’ll show a message here. We won’t automatically send another request.</p>
        </section> : user.phoneVerified !== true ? <div className="rounded-lg bg-surface-container-low p-4">
          <p role="status" className="text-sm text-secondary">Account phone verification status is unavailable.</p>
          {phoneError ? <p role="alert" className="mt-2 text-sm text-error">{phoneError}</p> : null}
          <Button type="button" variant="secondary" className="mt-3" disabled={phoneBusy} onClick={() => void refreshPhoneAccount()}>Refresh account status</Button>
        </div> : null}

        <section className="rounded-lg bg-surface-container-low p-4" aria-labelledby="sessions-heading">
          <h4 id="sessions-heading" className="font-bold">Devices signed in to your account</h4>
          <p className="mt-1 text-sm text-secondary">Review recent sign-ins and sign out any device you no longer use.</p>
          {sessionsError ? <p role="alert" className="mt-2 text-sm text-error">{sessionsError}</p> : null}
          {sessionMessage ? <p role="status" className="mt-3 text-sm">{sessionMessage}</p> : null}
          {sessionsLoading && !sessions.length ? <p className="mt-3 text-sm text-secondary">Checking signed-in devices…</p> : null}
          <ul className="mt-3 space-y-2">{sessions.map((session) => <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white p-3 text-xs">
            <span><strong>{session.current ? 'This device' : 'Other signed-in device'}</strong><br />Signed in {new Date(session.createdAt).toLocaleString()} · sign-in expires {new Date(session.expiresAt).toLocaleString()}</span>
            {!session.current ? <Button type="button" variant="ghost" disabled={sessionBusy || sessionsLoading} onClick={() => void revokeSession(session)}>Sign out this device</Button> : <span className="text-secondary">Current device</span>}
          </li>)}</ul>
          {!sessionsLoading && !sessions.length && !sessionsError ? <p className="mt-3 text-sm text-secondary">No other devices are signed in to your account.</p> : null}
          <div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={sessionBusy || sessionsLoading} onClick={() => void refreshSessions()}>Refresh device list</Button><Button type="button" variant="secondary" disabled={sessionBusy} loading={sessionBusy} loadingLabel="Signing out…" onClick={() => void revokeOtherSessions()}>Sign out other devices</Button></div>
        </section>
      </div>

      {activeProfile ? <section className="border-t border-outline-variant/10 pt-5">
        <div><h4 className="font-bold">Active profile visibility</h4><p className="mt-1 text-sm text-secondary">These are profile settings, separate from account identity. Buyer profiles must remain private. Your current profile access and latest settings are checked before saving.</p></div>
        {!Array.isArray(activeProfile.permissions) || !activeProfile.permissions.includes('team.manage') ? <p className="mt-3 text-sm text-amber-800">You do not have access to change privacy settings for this profile.</p> : <form onSubmit={(event) => void requestProfilePrivacy(event)} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-secondary">Visibility<select value={activeProfile.kind === 'buyer' ? 'private' : profileVisibility} onChange={(event) => setProfileVisibility(event.target.value as 'private' | 'public')} disabled={activeProfile.kind === 'buyer' || privacySaving} className="mt-1 block w-full rounded-lg border p-2 text-sm font-normal"><option value="private">Private</option><option value="public">Public</option></select></label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={activeProfile.kind === 'buyer' ? false : profileFollowable} onChange={(event) => setProfileFollowable(event.target.checked)} disabled={activeProfile.kind === 'buyer' || profileVisibility !== 'public' || privacySaving} />Allow profile follows</label>
          <div className="sm:col-span-2">{privacyError ? <p role="alert" className="mb-2 text-sm text-error">{privacyError}</p> : null}{privacyMessage ? <p role="status" className="mb-2 text-sm text-emerald-800">{privacyMessage}</p> : null}<Button type="submit" loading={privacySaving} loadingLabel="Saving profile privacy…" disabled={privacySaving}>Save profile privacy</Button></div>
        </form>}
      </section> : null}

      <div id="authenticator-enrollment" className="border-t border-outline-variant/10 pt-5">
        <h4 className="font-bold">Authenticator enrollment</h4>
        <p className="mt-1 text-sm text-secondary">Account status: {twoStepEnabled === null ? 'checking…' : twoStepEnabled ? 'Authenticator enabled' : 'Authenticator not enabled'}.</p>
        <p className="mt-2 text-sm text-secondary">Issuer: <strong className="text-on-surface">REALTIQ</strong> · Account label: <strong className="text-on-surface">{twoStepAccountEmail}</strong></p>
        <p className="mt-1 text-xs text-secondary">Authenticator apps save this label when you scan the QR code.</p>
        {twoStepError ? <p role="alert" className="mt-2 text-sm text-error">{twoStepError}</p> : null}
        {twoStepEnabled === false && !twoStepEnrollment ? <form className="mt-4 space-y-3" onSubmit={(event) => void beginTwoStepEnrollment(event)}>
          <div className="max-w-md">
            <label htmlFor="two-step-password" className="mb-1.5 block text-sm font-bold text-on-surface">Current password</label>
            <div className="relative">
              <input id="two-step-password" type={showTwoStepPassword ? 'text' : 'password'} autoComplete="current-password" value={twoStepPassword} onChange={(event) => setTwoStepPassword(event.target.value)} placeholder="Enter your current password" className="block min-h-11 w-full rounded-lg border border-outline-variant/40 bg-white px-4 py-2.5 pr-12 text-sm text-on-surface shadow-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" />
              <button type="button" onClick={() => setShowTwoStepPassword((visible) => !visible)} aria-label={showTwoStepPassword ? 'Hide password' : 'Show password'} aria-pressed={showTwoStepPassword} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-secondary hover:text-primary focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary">
                <span className="material-symbols-outlined text-xl" aria-hidden="true">{showTwoStepPassword ? 'visibility_off' : 'visibility'}</span>
              </button>
            </div>
          </div>
          <Button type="submit" disabled={twoStepBusy || !twoStepPassword} loading={twoStepBusy} loadingLabel="Preparing…">Set up authenticator</Button>
        </form> : null}
        {twoStepEnrollment ? <div className="mt-3 rounded-lg bg-surface-container-low p-4">
          <p className="text-sm">Scan this QR code after confirming with your authenticator app app before {new Date(twoStepEnrollment.expiresAt).toLocaleString()}.</p>
          <div className="mt-3 flex justify-center">
            <AuthenticatorEnrollmentQrCode provisioningUri={twoStepEnrollment.provisioningUri} />
          </div>
          <details className="mt-3 rounded-lg border border-outline-variant/20 bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold">Set up manually with a key</summary>
            <p className="mt-2 text-xs text-secondary">Issuer: REALTIQ · Account: {twoStepAccountEmail}</p>
            <code className="mt-2 block break-all rounded bg-surface-container-low p-3 text-sm select-all" aria-label="Authenticator setup key">{twoStepEnrollment.secret}</code>
          </details>
          <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(event) => void confirmTwoStepEnrollment(event)}>
            <label htmlFor="two-step-confirm-code" className="min-w-48 flex-1 space-y-1 text-xs font-bold">Authenticator code<input id="two-step-confirm-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={twoStepCode} onChange={(event) => setTwoStepCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-lg border border-outline-variant/20 bg-white px-3 py-2 text-sm font-normal" /></label>
            <Button type="submit" disabled={twoStepBusy || twoStepCode.length !== 6} loading={twoStepBusy} loadingLabel="Verifying…">Confirm authenticator</Button>
            <Button type="button" variant="secondary" disabled={twoStepBusy} onClick={() => { setTwoStepEnrollment(null); setTwoStepCode(''); }}>Cancel</Button>
          </form>
        </div> : null}
      </div>

      {activeProfile && (activeProfile.structure === 'company' || activeProfile.structure === 'cooperative') ? <section className="border-t border-outline-variant/10 pt-5">
        <div>
          <h4 className="font-bold">Organization signatory request</h4>
          <p className="mt-1 text-sm text-secondary">Your organisation permissions, team membership, supporting documents and expiry date are checked before approval. A submitted request does not grant signatory authority before independent staff approval.</p>
        </div>
        <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(event) => void requestSignatory(event)}>
          <label className="space-y-1.5 text-xs font-bold text-secondary" htmlFor="signatory-identity-id">Member reference
            <input id="signatory-identity-id" className="w-full rounded-lg border border-outline-variant/20 px-4 py-3 text-sm font-normal text-on-surface" value={signatoryIdentityId} onChange={(event) => setSignatoryIdentityId(event.target.value)} />
          </label>
          <label className="space-y-1.5 text-xs font-bold text-secondary" htmlFor="signatory-evidence-id">Authority document reference
            <input id="signatory-evidence-id" className="w-full rounded-lg border border-outline-variant/20 px-4 py-3 text-sm font-normal text-on-surface" value={authorityEvidenceId} onChange={(event) => setAuthorityEvidenceId(event.target.value)} />
          </label>
          <label className="space-y-1.5 text-xs font-bold text-secondary sm:col-span-2" htmlFor="signatory-expires-at">Authority expiry
            <input id="signatory-expires-at" type="datetime-local" className="w-full rounded-lg border border-outline-variant/20 px-4 py-3 text-sm font-normal text-on-surface sm:max-w-md" value={signatoryExpiresAt} onChange={(event) => setSignatoryExpiresAt(event.target.value)} />
          </label>
          <div className="sm:col-span-2">
            {signatoryError ? <p role="alert" className="mb-3 text-sm text-error">{signatoryError}</p> : null}
            {signatorySuccess ? <p role="status" className="mb-3 text-sm text-emerald-800">{signatorySuccess}</p> : null}
            <Button type="submit" disabled={Boolean(stepUp.challenge) || stepUp.busy}>Submit signatory request</Button>
          </div>
        </form>
        <p className="mt-3 text-xs text-secondary">Use the references from your organisation’s current records. This form records the document reference; it does not upload the document.</p>
      </section> : null}

      <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={() => { stepUp.cancel(); setPendingStepUp(null); }} onSubmit={completeStepUp} />
    </section>
  );
};

export default AccountSecuritySettings;
