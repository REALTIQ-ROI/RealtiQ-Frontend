import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { financeRevenueService, type ProviderSettlementEvent, type ProviderSettlementReconciliation, type RevenueRange } from '../../services/financeRevenueService';
import { formatMoneyMinor } from '../../utils/moneyMinor';
import StepUpDialog from '../auth/StepUpDialog';
import Button from '../ui/Button';
import { apiErrorMessage } from '../../utils/apiErrorMessage';

const message = (raw: unknown) => apiErrorMessage(raw, 'Payment updates could not be loaded. Please try again.');
const settlementStateLabel = (value: string) => ({
  received: 'Received', pending: 'Waiting', processing: 'In progress', reconciled: 'Checked', completed: 'Completed',
  failed: 'Needs attention', reconciliation_required: 'Needs review', held: 'On hold', unknown: 'Status unavailable',
}[value] ?? 'Status unavailable');

const ProviderSettlementEvents = ({ range, canManage }: { range: RevenueRange; canManage: boolean }) => {
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.id;
  const [events, setEvents] = useState<ProviderSettlementEvent[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mustRefresh, setMustRefresh] = useState(false);
  const version = useRef(0);
  const submitted = useRef(false);
  const stepUp = useBoundStepUp<ProviderSettlementReconciliation>();

  const load = useCallback(async (after?: string) => {
    if (!profileId) return;
    const request = ++version.current;
    setLoading(true); setError('');
    try {
      const page = await financeRevenueService.getProviderSettlementEvents({ ...range, limit: 50, ...(after ? { after } : {}) });
      if (request !== version.current || localStorage.getItem('activeProfileId') !== profileId) return;
      setEvents((current) => after ? [...current, ...page.settlements.filter((item) => !current.some((old) => old.id === item.id))] : page.settlements);
      setCursor(page.nextCursor); setMustRefresh(false);
    } catch (raw) { if (request === version.current) setError(message(raw)); }
    finally { if (request === version.current) setLoading(false); }
  }, [profileId, range]);

  useEffect(() => {
    const current = version.current;
    queueMicrotask(() => { if (current === version.current) void load(); });
    return () => { version.current += 1; stepUp.cancel(); };
    // Parent keys this panel by the selected staff profile and report range.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, range.from, range.to]);

  const beginReconcile = async (event: ProviderSettlementEvent) => {
    if (!canManage || !event.reconcilable || mustRefresh || loading || stepUp.busy || stepUp.challenge) return;
    submitted.current = false;
    await stepUp.begin({ method: 'POST', path: `/api/admin/revenue/provider-settlements/${encodeURIComponent(event.id)}/reconcile`, body: {}, label: 'Check this payment update', execute: (challengeId) => { submitted.current = true; return financeRevenueService.reconcileProviderSettlementEvent(event.id, challengeId); } });
  };

  const complete = async (code: string) => {
    const result = await stepUp.complete(code);
    if (!result.ok) {
      if (submitted.current) { setMustRefresh(true); await load(); }
      setError(result.error ?? 'The settlement check was not confirmed. Refresh before another attempt.');
      return false;
    }
    setNotice(`Payment check: ${settlementStateLabel(result.value.state)}. ${result.value.discrepancyCount} payment differences found. Transfers to recipients: ${settlementStateLabel(result.value.beneficiarySettlement)}.`);
    setMustRefresh(true);
    await load();
    return true;
  };

  return <section className="rounded-xl border bg-white p-5" aria-labelledby="settlement-events-heading">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="settlement-events-heading" className="text-xl font-bold">Payment updates</h2><Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>Refresh updates</Button></div>
    <p className="mt-1 text-sm text-secondary">These updates show whether the payment service received a payment. They do not confirm that each recipient was paid.</p>
    {loading ? <p role="status" className="mt-2 text-sm">Loading payment updates…</p> : null}{error ? <p role="alert" className="mt-2 text-sm text-error">{error}</p> : null}{notice ? <p role="status" className="mt-2 text-sm">{notice}</p> : null}
    {mustRefresh ? <p role="alert" className="mt-2 text-sm">The payment check may still be processing. Refresh these updates before trying again.</p> : null}
    {events.length ? <ul className="mt-3 space-y-3">{events.map((event) => <li key={event.id} className="rounded-lg bg-surface-container-low p-3 text-sm"><strong>Payment update</strong> · {settlementStateLabel(event.state)} · received {new Date(event.receivedAt).toLocaleString('en-GB')}{event.details.reconciliation ? <p className="mt-1">Matched {event.details.reconciliation.matchedInternalPayments} of {event.details.reconciliation.providerTransactionCount} payments · {event.details.reconciliation.discrepancyCount} differences{event.details.currency ? ` · total ${formatMoneyMinor(event.details.reconciliation.providerGrossMinor, event.details.currency)}` : ''}</p> : null}{event.details.reconciliation?.discrepancies.length ? <p className="mt-1">Some payment details differ. Ask the Finance team to review them.</p> : null}{canManage && event.reconcilable ? <Button type="button" variant="secondary" className="mt-2" disabled={mustRefresh || loading || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginReconcile(event)}>Check payment status</Button> : null}{!event.reconcilable ? <p className="mt-1 text-secondary">This payment update cannot be checked yet. Contact the Finance team for help.</p> : null}</li>)}</ul> : !loading && !error ? <p className="mt-3 text-sm text-secondary">No payment updates were found for this period.</p> : null}
    {cursor ? <Button type="button" variant="secondary" className="mt-3" disabled={loading} onClick={() => void load(cursor)}>Show more updates</Button> : null}
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={stepUp.cancel} onSubmit={complete} />
  </section>;
};

export default ProviderSettlementEvents;
