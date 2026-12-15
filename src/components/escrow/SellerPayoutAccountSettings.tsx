import { useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import StepUpDialog from '../auth/StepUpDialog';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { useAsync } from '../../hooks/useAsync';
import { usePayoutVerificationCooldown } from '../../hooks/usePayoutVerificationCooldown';
import { escrowService } from '../../services/escrowService';
import type { PayoutAccountPreview } from '../../types/payoutBank';
import PayoutBankSelector from '../ui/PayoutBankSelector';
import Button from '../ui/Button';
import LoadingState from '../ui/LoadingState';

const SellerPayoutAccountSettingsContent = () => {
  const { data, loading, error, execute } = useAsync(escrowService.getPayoutAccount, true);
  const { data: banks, loading: banksLoading, error: banksError, execute: reloadBanks } = useAsync(escrowService.getPayoutBanks, true);
  const [accountNumber, setAccountNumber] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [preview, setPreview] = useState<PayoutAccountPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const currentInput = useRef({ bankCode: '', accountNumber: '' });
  const previewInput = useRef<{ bankCode: string; accountNumber: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const previewStepUp = useBoundStepUp<PayoutAccountPreview>();
  const { coolingDown, applyRetryAfter } = usePayoutVerificationCooldown();
  const stepUp = useBoundStepUp<Awaited<ReturnType<typeof escrowService.savePayoutAccount>>>();

  const edit = (next: { bankCode: string; accountNumber: string }) => {
    currentInput.current = next;
    setBankCode(next.bankCode); setAccountNumber(next.accountNumber);
    setPreview(null); setConfirmed(false); previewInput.current = null; setFormError(null);
  };
  const verify = async () => {
    if (!/^\d{10}$/.test(accountNumber) || !banks?.some((bank) => bank.code === bankCode)) {
      setFormError('Enter a 10-digit account number and select your bank.'); return;
    }
    const body = { bankCode, accountNumber };
    previewInput.current = body;
    setPreview(null); setConfirmed(false); setFormError(null);
    const started = await previewStepUp.begin({ method: 'POST', path: '/api/escrow/payout-account/verify', body, label: 'Verify payout account name', execute: (challengeId, exactBody) => escrowService.verifyPayoutAccount(exactBody, challengeId) });
    if (!started) setFormError(previewStepUp.getError() ?? 'Account verification could not start. Please try again.');
  };
  const completePreview = async (code: string) => {
    const result = await previewStepUp.complete(code);
    if (!result.ok) {
      setFormError(result.error ?? 'We could not verify this account.');
      if (result.code === 'INPUT_PAYOUT_VERIFICATION_RATE_LIMITED') applyRetryAfter(result.retryAfter);
      if (result.code === 'INPUT_PAYOUT_BANK_UNSUPPORTED') void reloadBanks();
      return false;
    }
    const expected = previewInput.current;
    if (expected?.bankCode === currentInput.current.bankCode && expected.accountNumber === currentInput.current.accountNumber && result.value.bankCode === expected.bankCode) setPreview(result.value);
    else setFormError('The account details changed. Verify them again.');
    return true;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (!preview || !confirmed || previewInput.current?.bankCode !== bankCode || previewInput.current.accountNumber !== accountNumber) {
      setFormError('Verify the account and confirm the name before saving.');
      return;
    }
    setFormError(null);
    const body = { accountNumber, bankCode };
    const started = await stepUp.begin({
      method: 'PUT',
      path: '/api/escrow/payout-account',
      body,
      label: 'Save escrow payout account',
      execute: async (challengeId, exactBody) => {
        setPending(true);
        try { return await escrowService.savePayoutAccount(exactBody, challengeId); }
        finally { setPending(false); }
      },
    });
    if (!started) setFormError(stepUp.getError() ?? 'Saving could not start. Please try again.');
  };

  const complete = async (code: string) => {
    const result = await stepUp.complete(code);
    if (!result.ok) {
      setFormError(result.error ?? 'Escrow payout account could not be saved.');
      // A lost response does not prove that the protected save failed.
      try { await execute(); } catch { /* Keep the original action error visible. */ }
      return false;
    }
    setAccountNumber('');
    setBankCode('');
    currentInput.current = { bankCode: '', accountNumber: '' }; previewInput.current = null;
    setPreview(null); setConfirmed(false);
    toast.success('Escrow payout account verified.');
    try { await execute(); }
    catch { setFormError('The payout account was submitted. Refresh the account status before continuing.'); }
    return true;
  };

  return (
    <section className="w-full" aria-label="Escrow payout details">
      <p className="max-w-2xl text-sm leading-6 text-secondary">Choose where eligible escrow payouts should be sent. We’ll check the account name before saving your details.</p>
      {loading ? <LoadingState label="Loading payout account..." /> : (
        <>
          {data?.configured ? (
            <div className="mt-6 rounded-xl border border-outline-variant/25 bg-surface-container-low p-4 sm:p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-primary"><span className="material-symbols-outlined text-lg" aria-hidden="true">account_balance</span>Current payout account</div>
              <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                <div><dt className="text-secondary">Bank</dt><dd className="mt-1 font-semibold">{data.bankName}</dd></div>
                <div><dt className="text-secondary">Account number</dt><dd className="mt-1 font-semibold">{data.maskedAccountNumber}</dd></div>
                <div className="sm:col-span-2"><dt className="text-secondary">Account name</dt><dd className="mt-1 font-semibold">{data.verifiedAccountName}</dd></div>
              </dl>
            </div>
          ) : null}
          {error ? <p role="alert" className="mt-5 rounded-xl bg-error-container p-4 text-sm text-on-error-container">{error}</p> : null}
          {banksLoading ? <div className="mt-6" role="status">Loading available banks…</div> : null}
          {!banksLoading && (banksError || !banks?.length) ? (
            <div className="mt-6 rounded-xl border border-outline-variant/30 bg-surface-container-low p-5" role="alert">
              <h3 className="font-semibold">Bank selection is unavailable</h3>
              <p className="mt-2 text-sm leading-6 text-secondary">We couldn’t load the available banks. Try again to continue setting up your payout account.</p>
              <Button type="button" variant="secondary" className="mt-4" onClick={() => void reloadBanks()}>Try loading banks again</Button>
            </div>
          ) : null}
          {!banksLoading && !banksError && Boolean(banks?.length) ? (
            <form className="mt-6 border-t border-outline-variant/20 pt-6" onSubmit={(event) => void submit(event)}>
              <h3 className="text-lg font-semibold">{data?.configured ? 'Change payout account' : 'Add a payout account'}</h3>
              <div className="mt-6 grid gap-8 lg:grid-cols-2 lg:gap-0">
                <div className="min-w-0 lg:pr-8">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-on-primary" aria-hidden="true">1</span>
                    <div><h4 className="font-semibold">Enter bank details</h4><p className="mt-1 text-sm leading-5 text-secondary">Select your bank, then enter your 10-digit account number.</p></div>
                  </div>
                  <div className="mt-5 space-y-5 pl-0 sm:pl-11">
                    <PayoutBankSelector banks={banks ?? []} value={bankCode} onChange={(next) => edit({ bankCode: next, accountNumber })} disabled={stepUp.busy || Boolean(stepUp.challenge) || previewStepUp.busy || Boolean(previewStepUp.challenge)} />
                    <div>
                      <label htmlFor="escrow-payout-account-number" className="block text-sm font-semibold">Account number</label>
                      <input id="escrow-payout-account-number" aria-describedby="escrow-payout-account-number-help" value={accountNumber} onChange={(event) => edit({ bankCode, accountNumber: event.target.value.replace(/\D/g, '').slice(0, 10) })} disabled={stepUp.busy || Boolean(stepUp.challenge) || previewStepUp.busy || Boolean(previewStepUp.challenge)} inputMode="numeric" maxLength={10} autoComplete="off" placeholder="Enter 10 digits" className="mt-2 block w-full rounded-lg border border-outline-variant/40 bg-surface px-3 py-3 font-normal tracking-wide" required />
                      <p id="escrow-payout-account-number-help" className="mt-2 text-xs text-secondary">Enter the number exactly as shown by your bank, including any leading zero.</p>
                    </div>
                    <Button type="button" variant="secondary" className="w-full sm:w-auto" disabled={coolingDown || !/^\d{10}$/.test(accountNumber) || !banks?.some((bank) => bank.code === bankCode) || previewStepUp.busy || Boolean(previewStepUp.challenge) || stepUp.busy} onClick={() => void verify()}>Verify account name</Button>
                    {formError ? <p role="alert" className="rounded-lg bg-error-container p-3 text-sm text-on-error-container">{formError}</p> : null}
                  </div>
                </div>
                <div className="min-w-0 border-t border-outline-variant/20 pt-7 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary" aria-hidden="true">2</span>
                    <div><h4 className="font-semibold">Review and save</h4><p className="mt-1 text-sm leading-5 text-secondary">Confirm the account name before saving.</p></div>
                  </div>
                  {preview ? <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-on-surface sm:ml-11"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Account name found</p><p className="mt-2 text-lg font-semibold">{preview.accountName}</p><p className="mt-1 text-secondary">{preview.bankName} · {preview.maskedAccountNumber}</p><label className="mt-5 flex items-start gap-3 border-t border-emerald-200 pt-4"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>I confirm this is the correct bank account.</span></label></div> : <div className="mt-5 rounded-xl border border-dashed border-outline-variant/40 bg-surface-container-low/40 p-5 text-sm text-secondary sm:ml-11"><span className="material-symbols-outlined mb-2 block text-2xl text-primary/60" aria-hidden="true">verified_user</span>The account name will appear here after you verify the details.</div>}
                  {preview ? <div className="mt-5 sm:ml-11"><Button type="submit" loading={pending || stepUp.busy} disabled={!confirmed || Boolean(stepUp.challenge)} loadingLabel="Saving..." className="w-full sm:w-auto">{data?.configured ? 'Update payout account' : 'Save payout account'}</Button></div> : null}
                  <p className="mt-4 text-xs leading-5 text-secondary sm:ml-11">Verifying the name does not make payouts ready. The account is checked again when you save it.</p>
                </div>
              </div>
            </form>
          ) : null}
        </>
      )}
      <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy || pending} error={stepUp.error} onCancel={stepUp.cancel} onSubmit={complete} />
      <StepUpDialog challenge={previewStepUp.challenge} busy={previewStepUp.busy} error={previewStepUp.error} onCancel={previewStepUp.cancel} onSubmit={completePreview} />
    </section>
  );
};

const SellerPayoutAccountSettings = () => {
  const { activeProfile } = useAuth();
  return <SellerPayoutAccountSettingsContent key={activeProfile?.id ?? 'no-profile'} />;
};

export default SellerPayoutAccountSettings;
