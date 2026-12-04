import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import AdminLayout from '../../../components/layout/AdminLayout';
import Button from '../../../components/ui/Button';
import ErrorState from '../../../components/ui/ErrorState';
import LoadingState from '../../../components/ui/LoadingState';
import { useAuth } from '../../../contexts/AuthContext';
import { hasAdminCapability } from '../../../services/adminAccessService';
import { ApiRequestError, unexpectedStepUpRequiredMessage } from '../../../lib/axios';
import { adminNotificationDeliveryService, type AdminNotificationDelivery, type NotificationDeliveryReconcileInput, type NotificationDeliveryState } from '../../../services/adminNotificationDeliveryService';
import { apiErrorMessage } from '../../../utils/apiErrorMessage';

const states: NotificationDeliveryState[] = ['outcome_unknown', 'activation_pending', 'failed', 'retry'];
const deliveryStateLabel = (state: string) => ({ outcome_unknown: 'Needs review', activation_pending: 'Waiting to start', failed: 'Not sent', retry: 'Will try again' }[state] ?? 'Status unavailable');
const receiptStateLabel = (state?: string | null) => ({ accepted: 'Accepted by delivery service', delivered: 'Delivered', failed: 'Not delivered', pending: 'Waiting for confirmation', unknown: 'Not confirmed' }[state ?? ''] ?? 'Not available');

const NotificationDeliveryReconciliation = () => {
  const { adminAccess } = useAuth();
  const canReconcile = Boolean(adminAccess && !adminAccess.readOnly && hasAdminCapability(adminAccess, 'notification_delivery.manage'));
  const [deliveries, setDeliveries] = useState<AdminNotificationDelivery[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState<NotificationDeliveryState | ''>('outcome_unknown');
  const [selected, setSelected] = useState<AdminNotificationDelivery | null>(null);
  const selectedId = useRef<string | null>(null);
  const [outcome, setOutcome] = useState<'accepted' | 'not_accepted'>('accepted');
  const [evidenceReference, setEvidenceReference] = useState('');
  const [providerMessageId, setProviderMessageId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async (before?: string, keepSelected?: AdminNotificationDelivery) => {
    setLoading(true);
    setError('');
    try {
      const page = await adminNotificationDeliveryService.list(filter || undefined, before);
      setDeliveries((current) => before ? [...current, ...page.deliveries] : page.deliveries);
      setCursor(page.nextCursor);
      if (selectedId.current && !before) {
        const refreshed = page.deliveries.find((item) => item.id === selectedId.current);
        if (refreshed) setSelected(refreshed);
        else if (keepSelected?.id === selectedId.current) setSelected(keepSelected);
        else { selectedId.current = null; setSelected(null); }
      }
    } catch (raw) {
      setError(apiErrorMessage(raw, 'Unable to load message delivery details.'));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  const beginReconcile = async (event: FormEvent) => {
    event.preventDefault();
    if (!canReconcile || !selected || selected.state !== 'outcome_unknown' || !evidenceReference.trim() || (outcome === 'accepted' && !providerMessageId.trim()) || submitting) return;
    const payload: NotificationDeliveryReconcileInput = {
      outcome,
      evidenceReference: evidenceReference.trim(),
      expectedUpdatedAt: selected.updatedAt,
      ...(outcome === 'accepted' ? { providerMessageId: providerMessageId.trim() } : {}),
    };
    const selectedIdAtSubmit = selected.id;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const result = await adminNotificationDeliveryService.reconcile(selectedIdAtSubmit, payload);
      setSelected(result);
      selectedId.current = result.id;
      setDeliveries((current) => current.map((item) => item.id === result.id ? result : item));
      setEvidenceReference('');
      setProviderMessageId('');
      setNotice('The delivery review has been saved. The latest delivery details are shown.');
      await load(undefined, result);
    } catch (raw) {
      if (raw instanceof ApiRequestError && raw.status === 409) {
        await load();
        setError('This delivery changed while you were reviewing it. The latest details are loaded; check them before trying again.');
      } else {
        const stepUpMessage = unexpectedStepUpRequiredMessage(raw, 'Reviewing this notification delivery');
        setError(stepUpMessage ? apiErrorMessage(new Error(stepUpMessage), 'We could not save the delivery review.') : apiErrorMessage(raw, 'We could not save the delivery review. Refresh the details and try again.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return <AdminLayout><main className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
    <header><p className="text-xs font-bold uppercase tracking-widest text-secondary">Notifications</p><h1 className="mt-2 text-3xl font-extrabold text-primary">Message delivery reviews</h1><p className="mt-2 max-w-3xl text-sm text-secondary">Review messages whose delivery is unclear and record what the delivery service reported. Saving a review does not send the message or confirm that it reached the recipient. Internal Audit can review these messages but cannot change their outcome.</p></header>
    {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
    {notice ? <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm">{notice}</p> : null}
    <section className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
      <div className="rounded-2xl border border-outline-variant/10 bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-3"><label className="text-xs font-bold">Delivery status<select value={filter} onChange={(event) => setFilter(event.target.value as NotificationDeliveryState | '')} className="mt-1 block rounded-lg border p-2 text-sm font-normal"><option value="">All statuses</option>{states.map((item) => <option key={item} value={item}>{deliveryStateLabel(item)}</option>)}</select></label><Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>Refresh</Button></div>
        {loading ? <LoadingState label="Loading notification deliveries…" /> : null}
        <div className="mt-4 space-y-2">{deliveries.map((delivery) => <button type="button" key={delivery.id} onClick={() => { selectedId.current = delivery.id; setSelected(delivery); }} className={`w-full rounded-lg border p-3 text-left ${selected?.id === delivery.id ? 'border-primary bg-primary/5' : 'border-outline-variant/20'}`}><span className="flex justify-between gap-3"><strong>{delivery.channel} · {deliveryStateLabel(delivery.state)}</strong><span className="text-xs text-secondary">{delivery.attempts} tries</span></span><span className="mt-1 block text-xs text-secondary">Updated {new Date(delivery.updatedAt).toLocaleString()}</span></button>)}{!loading && !deliveries.length ? <p className="rounded-lg border border-dashed p-4 text-sm text-secondary">No messages need review for this status.</p> : null}</div>
        {cursor ? <Button type="button" variant="secondary" className="mt-4" disabled={loading} onClick={() => void load(cursor)}>Load more</Button> : null}
      </div>
      <div className="rounded-2xl border border-outline-variant/10 bg-white p-5">{selected ? <><h2 className="text-lg font-bold">Delivery details</h2><dl className="mt-3 space-y-2 text-sm"><div className="flex justify-between gap-4 border-b pb-2"><dt className="text-secondary">Channel</dt><dd className="text-right font-semibold">{selected.channel}</dd></div><div className="flex justify-between gap-4 border-b pb-2"><dt className="text-secondary">Status</dt><dd className="text-right font-semibold">{deliveryStateLabel(selected.state)}</dd></div><div className="flex justify-between gap-4 border-b pb-2"><dt className="text-secondary">Attempts</dt><dd className="text-right font-semibold">{selected.attempts}</dd></div><div className="flex justify-between gap-4 border-b pb-2"><dt className="text-secondary">Scheduled</dt><dd className="text-right font-semibold">{selected.dueAt ? new Date(selected.dueAt).toLocaleString() : 'Not scheduled'}</dd></div><div className="flex justify-between gap-4 border-b pb-2"><dt className="text-secondary">Delivery service status</dt><dd className="text-right font-semibold">{receiptStateLabel(selected.receiptStatus)}</dd></div><div className="flex justify-between gap-4 border-b pb-2"><dt className="text-secondary">Last updated</dt><dd className="text-right font-semibold">{new Date(selected.updatedAt).toLocaleString()}</dd></div></dl>
        {selected.state === 'outcome_unknown' ? canReconcile ? <form onSubmit={(event) => void beginReconcile(event)} className="mt-4 space-y-3 border-t pt-4"><h3 className="font-bold">Add a delivery review</h3><p className="text-xs text-secondary">Enter the reference you used to check the delivery. Review the latest details before saving.</p><label className="block text-xs font-bold">Reference used to check this delivery<input required value={evidenceReference} onChange={(event) => setEvidenceReference(event.target.value)} className="mt-1 w-full rounded-lg border p-2 text-sm font-normal" /></label><label className="block text-xs font-bold">What did the delivery service report?<select value={outcome} onChange={(event) => setOutcome(event.target.value as 'accepted' | 'not_accepted')} className="mt-1 w-full rounded-lg border p-2 text-sm font-normal"><option value="accepted">It accepted the message</option><option value="not_accepted">It did not accept the message</option></select></label>{outcome === 'accepted' ? <label className="block text-xs font-bold">Message reference<input required aria-describedby="delivery-message-reference-help" value={providerMessageId} onChange={(event) => setProviderMessageId(event.target.value)} className="mt-1 w-full rounded-lg border p-2 text-sm font-normal" /><span id="delivery-message-reference-help" className="mt-1 block font-normal text-secondary">Enter the reference supplied by the delivery service.</span></label> : null}<Button type="submit" disabled={!evidenceReference.trim() || (outcome === 'accepted' && !providerMessageId.trim()) || submitting}>Save delivery review</Button></form> : <p className="mt-4 rounded-lg bg-surface-container-low p-3 text-sm text-secondary">You can review this delivery but do not have access to change its outcome.</p> : <p className="mt-4 text-sm text-secondary">This delivery does not need a review right now. Refresh if someone else may have updated it.</p>}</> : <p className="text-sm text-secondary">Select a delivery to review its details.</p>}</div>
    </section>
  </main></AdminLayout>;
};

export default NotificationDeliveryReconciliation;
