import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { hasAdminCapability } from '../../services/adminAccessService';
import { escrowFinanceSettlementService, type EscrowSettlementResult } from '../../services/escrowFinanceSettlementService';
import { formatMoneyMinor } from '../../utils/moneyMinor';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import StepUpDialog from '../auth/StepUpDialog';
import Button from '../ui/Button';

interface Props { escrowId: string }
const message = (raw: unknown) => apiErrorMessage(raw, 'Payment details could not be loaded. Please try again.');
const transferStatusLabel = (state: string) => ({ pending: 'In progress', pending_authorization: 'Waiting for bank confirmation', processing: 'In progress', completed: 'Completed', failed: 'Could not complete', cancelled: 'Cancelled', canceled: 'Cancelled', reconciliation_required: 'Being checked', unknown: 'Being checked' }[state] ?? 'Status unavailable');

const EscrowFinanceSettlement = ({ escrowId }: Props) => {
  const { activeProfile, adminAccess } = useAuth();
  const profileId = activeProfile?.id;
  const canRead = hasAdminCapability(adminAccess, 'finance.read');
  const canManage = Boolean(adminAccess && !adminAccess.readOnly && hasAdminCapability(adminAccess, 'finance.manage'));
  const [result, setResult] = useState<EscrowSettlementResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [authorizationCode, setAuthorizationCode] = useState('');
  const [selectedBeneficiary, setSelectedBeneficiary] = useState('');
  const [mustRefresh, setMustRefresh] = useState(false);
  const requestVersion = useRef(0);
  const submitted = useRef(false);
  const stepUp = useBoundStepUp<EscrowSettlementResult>();

  const refresh = useCallback(async () => {
    if (!profileId || !canRead) return;
    const version = ++requestVersion.current;
    setLoading(true); setError('');
    try {
      const next = await escrowFinanceSettlementService.get(escrowId);
      if (version === requestVersion.current && localStorage.getItem('activeProfileId') === profileId) { setResult(next); setMustRefresh(false); }
    } catch (raw) { if (version === requestVersion.current) setError(message(raw)); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }, [canRead, escrowId, profileId]);

  useEffect(() => {
    const version = requestVersion.current;
    queueMicrotask(() => { if (version === requestVersion.current) void refresh(); });
    return () => { requestVersion.current += 1; stepUp.cancel(); };
    // The parent keys this view by escrow and selected profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escrowId, profileId]);

  const beginReconcile = async () => {
    if (!canManage || !result?.settlement?.actionEligibility.reconcile || mustRefresh || loading || stepUp.busy || stepUp.challenge) return;
    submitted.current = false;
    await stepUp.begin({ method: 'POST', path: `/api/escrow/${encodeURIComponent(escrowId)}/settlement/reconcile`, body: {}, label: 'Review escrow payment transfers', execute: (challengeId) => { submitted.current = true; return escrowFinanceSettlementService.reconcile(escrowId, challengeId); } });
  };
  const beginAuthorize = async () => {
    if (!canManage || mustRefresh || loading || !selectedBeneficiary || !/^\d{4,10}$/.test(authorizationCode.trim()) || stepUp.busy || stepUp.challenge) { setError('Enter the 4 to 10 digit bank authorisation code.'); return; }
    const beneficiary = result?.settlement?.beneficiaries.find((item) => item.id === selectedBeneficiary);
    if (!beneficiary || beneficiary.state !== 'pending_authorization' || !result?.settlement?.actionEligibility.authorizeTransferBeneficiaryIds.includes(beneficiary.id)) { setError('Refresh the settlement and choose a transfer awaiting authorization.'); return; }
    const body = { authorizationCode: authorizationCode.trim() };
    submitted.current = false;
    const started = await stepUp.begin({ method: 'POST', path: `/api/escrow/${encodeURIComponent(escrowId)}/settlement/beneficiaries/${encodeURIComponent(beneficiary.id)}/authorize-transfer`, body, label: `Authorize ${beneficiary.role} escrow transfer`, execute: (challengeId, exactBody) => { submitted.current = true; return escrowFinanceSettlementService.authorizeTransfer(escrowId, beneficiary.id, exactBody, challengeId); } });
    if (started) setAuthorizationCode('');
  };
  const complete = async (code: string) => {
    const outcome = await stepUp.complete(code);
    if (!outcome.ok) {
      if (submitted.current) { setMustRefresh(true); await refresh(); }
      setError(outcome.error ?? 'We could not confirm the settlement action. Refresh its status before trying again.');
      return false;
    }
    setNotice(outcome.value.settlement?.state === 'completed' ? "The recipient's payment is complete." : 'The transfer is still in progress. Check each recipient and review the existing transfer references.');
    setSelectedBeneficiary(''); await refresh();
    return true;
  };

  if (!canRead) return null;
  return <section className="mt-6 rounded-xl border bg-white p-5" aria-labelledby="escrow-settlement-heading">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="escrow-settlement-heading" className="text-xl font-bold">Beneficiary transfers</h2><Button type="button" variant="secondary" disabled={loading} onClick={() => void refresh()}>Refresh transfer status</Button></div>
    <p className="mt-2 text-sm text-secondary">A buyer’s payment or return from a payment page does not confirm that each recipient has been paid.</p>
    {loading ? <p role="status" className="mt-2 text-sm">Loading beneficiary transfers…</p> : null}
    {error ? <p role="alert" className="mt-2 text-sm text-error">{error}</p> : null}{notice ? <p role="status" className="mt-2 text-sm">{notice}</p> : null}
    {mustRefresh ? <p role="alert" className="mt-2 text-sm">The last transfer may still be processing. Refresh its status before taking another action.</p> : null}
      {result?.settlement ? <>
      <p className="mt-3 text-sm">Transfer status: <strong>{transferStatusLabel(result.settlement.state)}</strong>{result.reconciliationRequired ? ' · Payment details need review' : ''}</p>
      <ul className="mt-3 space-y-2">{result.settlement.beneficiaries.map((beneficiary) => <li key={beneficiary.id} className="rounded-lg bg-surface-container-low p-3 text-sm"><strong>{beneficiary.role}</strong> · {formatMoneyMinor(beneficiary.amountMinor, beneficiary.currency)} · {transferStatusLabel(beneficiary.state)}<p className="mt-1 text-xs text-secondary">{beneficiary.destinationBankName ?? 'Bank not provided'} · {beneficiary.destinationMasked ?? 'Bank account unavailable'}{beneficiary.transferReference ? ` · Transfer reference ${beneficiary.transferReference}` : ''}</p></li>)}</ul>
      {!result.settlement.beneficiaries.length ? <p className="mt-2 text-sm text-secondary">No recipient transfers are available yet.</p> : null}
      {canManage ? <div className="mt-4 space-y-3">{result.settlement.actionEligibility.reconcile ? <Button type="button" variant="secondary" disabled={mustRefresh || loading || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginReconcile()}>Review transfer status</Button> : null}
        {result.settlement.actionEligibility.authorizeTransferBeneficiaryIds.length ? <div className="flex flex-wrap items-end gap-2"><label className="text-sm">Choose a transfer<select className="mt-1 block rounded-lg border p-2" value={selectedBeneficiary} onChange={(event) => { setSelectedBeneficiary(event.target.value); setAuthorizationCode(''); }}><option value="">Choose transfer</option>{result.settlement.beneficiaries.filter((item) => item.state === 'pending_authorization' && result.settlement?.actionEligibility.authorizeTransferBeneficiaryIds.includes(item.id)).map((item) => <option key={item.id} value={item.id}>{item.role} · {formatMoneyMinor(item.amountMinor, item.currency)} · {item.destinationMasked ?? 'Bank account unavailable'}</option>)}</select></label><label className="text-sm">Bank authorisation code<input className="mt-1 block rounded-lg border p-2" type="password" inputMode="numeric" autoComplete="off" value={authorizationCode} onChange={(event) => setAuthorizationCode(event.target.value)} /></label><Button type="button" disabled={!selectedBeneficiary || !/^\d{4,10}$/.test(authorizationCode.trim()) || mustRefresh || loading || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginAuthorize()}>Confirm transfer securely</Button></div> : null}
      </div> : null}
    </> : !loading && !error ? <p className="mt-3 text-sm text-secondary">Payment details are not available for this escrow yet.</p> : null}
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={stepUp.cancel} onSubmit={complete} />
  </section>;
};

export default EscrowFinanceSettlement;
