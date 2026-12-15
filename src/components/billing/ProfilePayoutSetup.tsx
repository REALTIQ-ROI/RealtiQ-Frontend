import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Button from '../ui/Button';

const payoutStatusLabel = (value: string) => ({
  pending: 'Waiting for confirmation', initiating: 'Setting up', provider_create_started: 'Setting up', active: 'Ready', ready: 'Ready',
  failed: 'Needs attention', name_mismatch: 'Account name needs review', revoked: 'Turned off', reconciliation_required: 'Needs review', unavailable: 'Unavailable',
}[value] ?? 'Status unavailable');
import StepUpDialog from '../auth/StepUpDialog';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { usePayoutVerificationCooldown } from '../../hooks/usePayoutVerificationCooldown';
import { revenueFoundationService, type PayoutSetupRecord, type PayoutSetupState } from '../../services/revenueFoundationService';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import type { PayoutAccountPreview, PayoutBank } from '../../types/payoutBank';
import PayoutBankSelector from '../ui/PayoutBankSelector';

const message = (error: unknown) => apiErrorMessage(error, 'Payout setup could not be loaded. Please try again.');

const ProfilePayoutSetup = () => {
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.id;
  const operationStorageKey = profileId ? `realtiq.payoutSetupOperation:${profileId}` : '';
  const permissions = Array.isArray(activeProfile?.permissions) ? activeProfile.permissions : [];
  const canManage = permissions.includes('payout.manage');
  const [state, setState] = useState<PayoutSetupState | null>(null);
  const [history, setHistory] = useState<Array<{ id: string; action: string; code: string | null; at: string }>>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [banks, setBanks] = useState<PayoutBank[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [banksError, setBanksError] = useState('');
  const [preview, setPreview] = useState<PayoutAccountPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const currentInput = useRef({ bankCode: '', accountNumber: '' });
  const previewInput = useRef<{ bankCode: string; accountNumber: string } | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [isPrimaryCard, setIsPrimaryCard] = useState<boolean | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const requestVersion = useRef(0);
  const operation = useRef<{ fingerprint: string; key: string } | null>(null);
  const stepUp = useBoundStepUp<PayoutSetupRecord>();
  const previewStepUp = useBoundStepUp<PayoutAccountPreview>();
  const { coolingDown, applyRetryAfter } = usePayoutVerificationCooldown();

  useLayoutEffect(() => {
    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-profile-payout-setup-card]'));
    setIsPrimaryCard(cards[0] === sectionRef.current);
  }, []);

  const refresh = useCallback(async () => {
    if (!profileId) return;
    const version = ++requestVersion.current;
    setLoading(true); setError('');
    const [currentResult, historyResult] = await Promise.allSettled([
      revenueFoundationService.getPayoutSetup(),
      revenueFoundationService.getPayoutSetupHistory({ limit: 25 }),
    ]);
    if (version !== requestVersion.current || localStorage.getItem('activeProfileId') !== profileId) return;
    if (currentResult.status === 'fulfilled') setState(currentResult.value);
    if (historyResult.status === 'fulfilled') { setHistory(historyResult.value.events); setHistoryCursor(historyResult.value.nextCursor); }
    const failures = [currentResult, historyResult]
      .filter((item): item is PromiseRejectedResult => item.status === 'rejected')
      .map((item) => message(item.reason));
    setError([...new Set(failures)].join(' '));
    setLoading(false);
  }, [profileId]);

  useEffect(() => {
    if (isPrimaryCard !== true || !profileId) return;
    setBanks([]); setPreview(null); setConfirmed(false); previewInput.current = null;
    currentInput.current = { bankCode: '', accountNumber: '' }; setBankCode(''); setAccountNumber('');
    const startVersion = requestVersion.current;
    queueMicrotask(() => { if (requestVersion.current === startVersion) void refresh(); });
    return () => { requestVersion.current += 1; };
  }, [isPrimaryCard, profileId, refresh]);

  const loadBanks = useCallback(async () => {
    if (!profileId) return;
    const requestedProfile = profileId;
    setBanksLoading(true); setBanksError('');
    try {
      const list = await revenueFoundationService.getPayoutBanks();
      if (localStorage.getItem('activeProfileId') === requestedProfile) setBanks(list);
    } catch (raw) { if (localStorage.getItem('activeProfileId') === requestedProfile) setBanksError(message(raw)); }
    finally { if (localStorage.getItem('activeProfileId') === requestedProfile) setBanksLoading(false); }
  }, [profileId]);

  useEffect(() => { if (isPrimaryCard === true && profileId && canManage) void loadBanks(); }, [isPrimaryCard, profileId, canManage, loadBanks]);

  const editAccount = (next: { bankCode: string; accountNumber: string }) => {
    currentInput.current = next; setBankCode(next.bankCode); setAccountNumber(next.accountNumber);
    previewInput.current = null; setPreview(null); setConfirmed(false); setError('');
  };
  const beginPreview = async () => {
    if (!/^\d{10}$/.test(accountNumber) || !banks.some((bank) => bank.code === bankCode)) { setError('Enter a 10-digit account number and select your bank.'); return; }
    const body = { bankCode, accountNumber };
    previewInput.current = body; setPreview(null); setConfirmed(false); setError('');
    const started = await previewStepUp.begin({ method: 'POST', path: '/api/profiles/current/payout-setup/verify', body, label: 'Verify payout account name', execute: (challengeId, exactBody) => revenueFoundationService.verifyPayoutAccount(exactBody, challengeId) });
    if (!started) setError(previewStepUp.getError() ?? 'Account verification could not start. Please try again.');
  };
  const completePreview = async (code: string) => {
    const result = await previewStepUp.complete(code);
    if (!result.ok) {
      setError(result.error ?? 'We could not verify this account.');
      if (result.code === 'INPUT_PAYOUT_VERIFICATION_RATE_LIMITED') applyRetryAfter(result.retryAfter);
      if (result.code === 'INPUT_PAYOUT_BANK_UNSUPPORTED') void loadBanks();
      return false;
    }
    const expected = previewInput.current;
    if (expected?.bankCode === currentInput.current.bankCode && expected.accountNumber === currentInput.current.accountNumber && result.value.bankCode === expected.bankCode) setPreview(result.value);
    else setError('The account details changed. Verify them again.');
    return true;
  };

  const beginSetup = async () => {
    if (!canManage || !state || state.policy.state !== 'configured' || !state.providerActivation.available || stepUp.busy || stepUp.challenge) return;
    if (!confirmed || !preview || previewInput.current?.bankCode !== bankCode || previewInput.current.accountNumber !== accountNumber) { setError('Verify the account and confirm the name before continuing.'); return; }
    const fingerprint = `${profileId}:${state.setup?.version ?? 0}:${bankCode.trim()}:${accountNumber}`;
    if (operation.current?.fingerprint !== fingerprint) operation.current = { fingerprint, key: `payout_${crypto.randomUUID()}` };
    const body = { expectedVersion: state.setup?.version ?? 0, operationKey: operation.current.key, bankCode: bankCode.trim(), accountNumber };
    setError(''); setNotice('');
    const started = await stepUp.begin({ method: 'POST', path: '/api/profiles/current/payout-setup', body, label: 'Verify profile payout destination', execute: (challengeId, exactBody) => { if (operationStorageKey) sessionStorage.setItem(operationStorageKey, exactBody.operationKey); return revenueFoundationService.startPayoutSetup(exactBody, challengeId); } });
    if (!started) setError(stepUp.getError() ?? 'Payout setup could not start. Please try again.');
  };
  const beginReconcile = async () => {
    if (!state?.setup?.id || !canManage || stepUp.busy || stepUp.challenge) return;
    const id = state.setup.id;
    await stepUp.begin({ method: 'POST', path: `/api/profiles/current/payout-setup/${encodeURIComponent(id)}/reconcile`, body: {}, label: 'Check payout setup', execute: (challengeId) => revenueFoundationService.reconcilePayoutSetup(id, challengeId) });
  };
  const beginRevoke = async () => {
    if (!state?.setup || !canManage || stepUp.busy || stepUp.challenge) return;
    if (!/^[A-Z][A-Z0-9_]{0,79}$/.test(reasonCode)) { setError('Enter the reason supplied by your administrator.'); return; }
    const body = { expectedVersion: state.setup.version, reasonCode };
    await stepUp.begin({ method: 'POST', path: '/api/profiles/current/payout-setup/revoke', body, label: 'Revoke payout setup', execute: (challengeId, exactBody) => revenueFoundationService.revokePayoutSetup(exactBody, challengeId) });
  };
  const complete = async (code: string) => {
    const result = await stepUp.complete(code);
    if (!result.ok) {
      const failure = result.error ?? 'The payout action was not confirmed. Check current status before another attempt.';
      if (result.code === 'CONFLICT_PAYOUT_PROFILE_CHANGED') {
        editAccount({ bankCode: '', accountNumber: '' });
        operation.current = null;
      }
      // The protected request may have reached the server even if its response was lost.
      await refresh();
      setError(failure);
      return false;
    }
    setAccountNumber(''); setBankCode(''); setReasonCode('');
    currentInput.current = { bankCode: '', accountNumber: '' }; previewInput.current = null; setPreview(null); setConfirmed(false);
    setNotice(`Payout setup: ${payoutStatusLabel(result.value.state)}. Refresh to see the latest status.`);
    if (!['initiating', 'provider_create_started', 'reconciliation_required'].includes(result.value.state)) { operation.current = null; if (operationStorageKey) sessionStorage.removeItem(operationStorageKey); }
    await refresh();
    return true;
  };
  const loadMore = async () => {
    if (!historyCursor || !profileId) return;
    const version = requestVersion.current;
    try {
      const page = await revenueFoundationService.getPayoutSetupHistory({ limit: 25, before: historyCursor });
      if (version !== requestVersion.current || localStorage.getItem('activeProfileId') !== profileId) return;
      setHistory((current) => [...current, ...page.events.filter((event) => !current.some((old) => old.id === event.id))]); setHistoryCursor(page.nextCursor);
    } catch (raw) { if (version === requestVersion.current) setError(message(raw)); }
  };

  if (isPrimaryCard === false) return null;

  return <section ref={sectionRef} data-profile-payout-setup-card className="rounded-xl border bg-white p-5" hidden={isPrimaryCard !== true} aria-labelledby="profile-payout-heading">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="profile-payout-heading" className="text-xl font-bold">Profile payout destination</h2><Button type="button" variant="secondary" disabled={loading} onClick={() => void refresh()}>Refresh status</Button></div>
    <p className="mt-1 text-sm text-secondary">A ready destination can receive eligible payouts. It does not mean a buyer payment or escrow transfer has been completed.</p>
    {loading ? <p role="status" className="mt-3">Loading payout setup…</p> : null}
    {error ? <p role="alert" className="mt-3 rounded-lg bg-error-container p-3 text-sm text-on-error-container">{error}</p> : null}
    {notice ? <p role="status" className="mt-3 text-sm">{notice}</p> : null}
    {state ? <><p className="mt-3 text-sm">Payout setup: {state.ready ? 'Ready' : 'Not available yet'}</p>
      <p className="mt-1 text-sm text-secondary">Payout policy: {state.policy.state === 'configured' ? 'Available' : 'Not set up'}{state.policy.revision !== undefined ? ` · Version ${state.policy.revision}` : ''}. Payment provider: {state.providerActivation.available ? 'Available' : 'Unavailable'}.</p>
      {state.setup ? <dl className="mt-3 grid gap-2 rounded-lg bg-surface-container-low p-3 text-sm sm:grid-cols-2"><div><dt className="font-bold">Status</dt><dd>{payoutStatusLabel(state.setup.state)}</dd></div><div><dt className="font-bold">Bank</dt><dd>{state.setup.bankName} · {state.setup.maskedAccountNumber}</dd></div><div><dt className="font-bold">Account name</dt><dd>{state.setup.verifiedAccountName ?? 'Not provided'}</dd></div><div><dt className="font-bold">Ready to receive eligible payments</dt><dd>{state.setup.splitSettlementReady ? 'Yes' : 'No'}</dd></div><div><dt className="font-bold">Setup version</dt><dd>{state.setup.version}</dd></div></dl> : <p className="mt-3 text-sm text-secondary">No payout destination has been added for this profile.</p>}
      {state.setup?.state === 'name_mismatch' ? <p className="mt-3 text-sm text-error">The account name needs review before this destination can be used.</p> : null}
      {state.setup?.state === 'reconciliation_required' ? <p className="mt-3 text-sm text-secondary">We could not confirm whether setup finished. Check its latest status before starting another request.</p> : null}
      {canManage && state.policy.state === 'configured' && state.providerActivation.available ? <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-bold">Account number<input className="mt-1 block w-full rounded-lg border p-2" value={accountNumber} onChange={(event) => editAccount({ bankCode, accountNumber: event.target.value.replace(/\D/g, '').slice(0, 10) })} inputMode="numeric" maxLength={10} autoComplete="off" disabled={previewStepUp.busy || Boolean(previewStepUp.challenge) || stepUp.busy} /></label><PayoutBankSelector banks={banks} value={bankCode} onChange={(next) => editAccount({ bankCode: next, accountNumber })} disabled={banksLoading || previewStepUp.busy || Boolean(previewStepUp.challenge) || stepUp.busy} />{banksLoading ? <p role="status">Loading banks…</p> : null}{banksError ? <div className="sm:col-span-2"><p role="alert" className="text-sm text-error">{banksError}</p><Button type="button" variant="secondary" onClick={() => void loadBanks()}>Retry loading banks</Button></div> : null}<Button type="button" variant="secondary" disabled={coolingDown || !/^\d{10}$/.test(accountNumber) || !banks.some((bank) => bank.code === bankCode) || previewStepUp.busy || stepUp.busy} onClick={() => void beginPreview()}>Verify account</Button>{preview ? <div className="rounded-lg bg-emerald-50 p-4 text-sm sm:col-span-2"><p className="font-bold">Account name {preview.accountName}</p><p>{preview.bankName} · {preview.maskedAccountNumber}</p><label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />I confirm these account details are correct</label></div> : null}<Button type="button" disabled={!confirmed || !preview || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginSetup()}>Continue after confirming with your authenticator app</Button></div> : <p className="mt-3 text-sm text-secondary">Payout setup is not available for this profile right now. Contact support if you need help.</p>}
      {state.setup && canManage ? <div className="mt-4 flex flex-wrap items-end gap-3">{['initiating', 'provider_create_started', 'reconciliation_required'].includes(state.setup.state) ? <Button type="button" variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginReconcile()}>Check payout setup</Button> : null}<label className="text-sm">Code supplied by support<input className="mt-1 block rounded-lg border p-2" value={reasonCode} onChange={(event) => setReasonCode(event.target.value.toUpperCase())} placeholder="Enter the code supplied by support" /></label><Button type="button" variant="ghost" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginRevoke()}>Turn off after confirming with your authenticator app</Button></div> : null}
    </> : null}
    <h3 className="mt-5 font-bold">Previous updates</h3>{history.map((event) => <p key={event.id} className="mt-2 text-sm">{payoutStatusLabel(event.action)} · {new Date(event.at).toLocaleString('en-GB')}</p>)}{!history.length ? <p className="mt-2 text-sm text-secondary">No previous updates are available yet.</p> : null}{historyCursor ? <Button type="button" variant="secondary" className="mt-3" onClick={() => void loadMore()}>Show older updates</Button> : null}
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={stepUp.cancel} onSubmit={complete} />
    <StepUpDialog challenge={previewStepUp.challenge} busy={previewStepUp.busy} error={previewStepUp.error} onCancel={previewStepUp.cancel} onSubmit={completePreview} />
  </section>;
};

export default ProfilePayoutSetup;
