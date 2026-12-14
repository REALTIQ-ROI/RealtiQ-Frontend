import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { fxAgreementService, type FxAgreement } from '../../services/fxAgreementService';
import { formatMoneyMinor } from '../../utils/moneyMinor';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import { confirmAction } from '../../utils/appDialog';

const isCurrentConfirmed = (agreement: FxAgreement) =>
  agreement.status === 'confirmed' && !agreement.consumedAt && Date.parse(agreement.expiresAt) > Date.now();
const agreementStatusLabel = (status: string) => ({
  proposed: 'Waiting for the other party', confirmed: 'Agreed', consumed: 'Used for payment', expired: 'Expired',
}[status] ?? 'Status unavailable');

/** A buyer and seller agree on an NGN amount; the server derives the rate. */
type FxPanelProps = ({ propertyId: string; installment?: never } | { propertyId?: never; installment: { id: string; scheduleItemId: string; listedAmountMinor: number } }) & { onSelect: (id: string | null) => void };

const PropertyFxAgreement = ({ propertyId, installment, onSelect }: FxPanelProps) => {
  const { user, activeProfile } = useAuth();
  const profileId = activeProfile?.id;
  const resourceKey = installment?.id ?? propertyId;
  const scheduleItemId = installment?.scheduleItemId;
  const [agreements, setAgreements] = useState<FxAgreement[]>([]);
  const [amountNgn, setAmountNgn] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const requestVersion = useRef(0);
  const operationKey = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    if (!profileId || !resourceKey) { setAgreements([]); onSelect(null); return; }
    const version = ++requestVersion.current;
    setLoading(true); setError('');
    try {
      const result = await fxAgreementService.list(installment ? { installmentId: installment.id, limit: 50 } : { propertyId: propertyId!, limit: 50 });
      if (version !== requestVersion.current || localStorage.getItem('activeProfileId') !== profileId) return;
      setAgreements(result);
      const matches = (agreement: FxAgreement) => agreement.buyerProfileId === profileId && isCurrentConfirmed(agreement) &&
        (installment ? agreement.installmentId === installment.id && agreement.scheduleItemId === scheduleItemId : !agreement.installmentId);
      const current = result.find((agreement) => agreement.id === selectedId && matches(agreement)) ?? result.find(matches);
      setSelectedId(current?.id ?? '');
      onSelect(current?.id ?? null);
    } catch (raw) {
      if (version === requestVersion.current) { setAgreements([]); setSelectedId(''); onSelect(null); setError(apiErrorMessage(raw, 'Unable to load currency agreements.')); }
    } finally { if (version === requestVersion.current) setLoading(false); }
  }, [profileId, resourceKey, propertyId, installment, scheduleItemId, selectedId, onSelect]);

  useEffect(() => {
    setAgreements([]); setSelectedId(''); setAmountNgn(''); setNotice(''); setError(''); operationKey.current = null; onSelect(null);
    void refresh();
    return () => { requestVersion.current += 1; };
    // The profile and resource define a new agreement scope; refresh is deliberately not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, resourceKey, scheduleItemId]);

  const propose = async () => {
    const amount = Number(amountNgn);
    if (!profileId || !/^[1-9]\d*$/.test(amountNgn) || !Number.isSafeInteger(amount * 100)) {
      setError('Enter the agreed positive whole NGN amount.'); return;
    }
    if (installment && (!installment.scheduleItemId || !Number.isSafeInteger(installment.listedAmountMinor) || installment.listedAmountMinor <= 0)) {
      setError('The current US dollar instalment amount or payment due date is unavailable. Refresh the plan.'); return;
    }
    if (busy || !await confirmAction('The seller must confirm this amount before payment.', 'Propose amount', 'Propose this NGN amount?')) return;
    operationKey.current ??= `fx_${crypto.randomUUID()}`;
    setBusy(true); setError(''); setNotice('');
    try {
      const body = installment
        ? { installmentId: installment.id, scheduleItemId: installment.scheduleItemId, listedAmountMinor: installment.listedAmountMinor, payableAmountMinor: amount * 100, operationKey: operationKey.current }
        : { propertyId: propertyId!, payableAmountMinor: amount * 100, operationKey: operationKey.current };
      const result = await fxAgreementService.propose(body);
      setNotice(`Your proposal is ${agreementStatusLabel(result.agreement.status).toLowerCase()}. The seller must agree before payment.`);
      await refresh();
    } catch (raw) { setError(apiErrorMessage(raw, 'The proposal could not be sent. Refresh before trying again.')); }
    finally { setBusy(false); }
  };

  const confirm = async (agreement: FxAgreement) => {
    if (busy || !await confirmAction(`Confirm ${formatMoneyMinor(agreement.payableAmountMinor, 'NGN')} for this USD listing.`, 'Confirm amount', 'Confirm the agreed amount?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await fxAgreementService.confirm(agreement.id, agreement.version);
      setNotice(`Agreement status: ${agreementStatusLabel(result.status)}. Refresh the listing before continuing to payment.`);
      await refresh();
    } catch (raw) { setError(apiErrorMessage(raw, 'The agreement details changed. Refresh before deciding again.')); }
    finally { setBusy(false); }
  };

  if (!profileId || (user?.role !== 'buyer' && user?.role !== 'owner')) return null;
  return <section className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4" aria-label="US dollar payment agreement">
    <h3 className="font-bold">US dollar {installment ? 'instalment' : 'listing'} payment agreement</h3>
    <p className="mt-1 text-sm text-secondary">The buyer and seller must agree on the amount payable in NGN. The amount is based on the current {installment ? 'payment due' : 'listing'} and this agreement expires at the end of the day in Lagos.</p>
    <button type="button" className="mt-2 text-sm font-bold underline" disabled={loading || busy} onClick={() => void refresh()}>{loading ? 'Loading agreements…' : 'Refresh agreements'}</button>
    {error ? <p role="alert" className="mt-2 text-sm text-error">{error}</p> : null}
    {notice ? <p role="status" className="mt-2 text-sm">{notice}</p> : null}
    {user?.role === 'buyer' ? <div className="mt-3 flex flex-wrap items-end gap-2"><label className="text-sm font-bold">Agreed amount (whole NGN)<input type="number" min="1" step="1" value={amountNgn} onChange={(event) => { setAmountNgn(event.target.value); operationKey.current = null; }} className="mt-1 block rounded-lg border p-2" /></label><button type="button" disabled={busy || loading} onClick={() => void propose()} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary disabled:opacity-50">Propose amount</button></div> : null}
    {agreements.length ? <ul className="mt-4 space-y-2">{agreements.map((agreement) => <li key={agreement.id} className="rounded-lg bg-surface-container-low p-3 text-sm">
      <strong>{formatMoneyMinor(agreement.payableAmountMinor, 'NGN')}</strong> · {agreementStatusLabel(agreement.status)} · agreed rate ₦{agreement.rateNgnPerUsd.toLocaleString('en-NG')} per US$1 · expires {new Date(agreement.expiresAt).toLocaleString('en-NG')}
      {agreement.buyerProfileId === profileId && isCurrentConfirmed(agreement) && (!installment || agreement.scheduleItemId === scheduleItemId) ? <label className="ml-3 inline-flex items-center gap-2"><input type="radio" name={`fx-${resourceKey}`} checked={selectedId === agreement.id} onChange={() => { setSelectedId(agreement.id); onSelect(agreement.id); }} />Use this confirmed agreement</label> : null}
      {agreement.sellerProfileId === profileId && agreement.status === 'proposed' && !agreement.consumedAt && Date.parse(agreement.expiresAt) > Date.now() && (!installment || agreement.scheduleItemId === scheduleItemId) ? <button type="button" disabled={busy} onClick={() => void confirm(agreement)} className="ml-3 font-bold underline disabled:opacity-50">Confirm as seller</button> : null}
    </li>)}</ul> : !loading ? <p className="mt-3 text-sm text-secondary">There are no currency agreements for this profile and listing yet.</p> : null}
  </section>;
};

export default PropertyFxAgreement;
