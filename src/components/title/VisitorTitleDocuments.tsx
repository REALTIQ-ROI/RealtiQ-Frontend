import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiRequestError } from '../../lib/axios';
import { titleDocumentService } from '../../services/titleDocumentService';
import type { PublicTitleDocument, TitleDocumentAccessStatus, TitleDocumentReference } from '../../types';
import { documentTypeLabel } from '../../utils/titleVerification';
import { queueVisitorTitleViewer } from '../../utils/titleViewerIntent';
import Button from '../ui/Button';
import Card from '../ui/Card';

interface Props {
  propertyId: string;
  onDocumentsLoaded?: (documents: PublicTitleDocument[]) => void;
  registryReferences?: TitleDocumentReference[];
}
type Action = 'payment' | 'request';
const guardKey = (id: string, action: Action) => `realtiq.titlePending.${action}.${id}`;
const hasGuard = (id: string, action: Action) => {
  try { return sessionStorage.getItem(guardKey(id, action)) === '1'; } catch { return true; }
};
const setGuard = (id: string, action: Action, pending: boolean) => {
  if (pending) sessionStorage.setItem(guardKey(id, action), '1');
  else sessionStorage.removeItem(guardKey(id, action));
};
const priceLabel = (price: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(price);
const safeCheckout = (value?: string | null) => {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; } catch { return null; }
};

export default function VisitorTitleDocuments({ propertyId, onDocumentsLoaded }: Props) {
  const navigate = useNavigate();
  const [documents, setDocuments] = useState<PublicTitleDocument[]>([]);
  const [statuses, setStatuses] = useState<Record<string, TitleDocumentAccessStatus>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState<{ id: string; action: Action } | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [guardRevision, setGuardRevision] = useState(0);
  const scope = useRef(0);
  const onLoaded = useRef(onDocumentsLoaded);
  onLoaded.current = onDocumentsLoaded;

  const check = useCallback(async (id: string, version: number) => {
    try {
      const status = await titleDocumentService.visitorAccessStatus(id);
      if (version !== scope.current) return;
      setStatuses(old => ({ ...old, [id]: status }));
      if (status.hasAccess || ['active', 'failed'].includes(status.purchaseState ?? '')) setGuard(id, 'payment', false);
      if (status.hasAccess || (status.requestState && status.requestState !== 'none')) setGuard(id, 'request', false);
      setGuardRevision(n => n + 1);
    } catch { /* A failed status check never authorizes a new action. */ }
  }, []);

  useEffect(() => {
    const version = ++scope.current;
    let timer: number | undefined;
    setLoading(true); setError(''); setDocuments([]); setStatuses({}); setForm(null); setEmail(''); setMessages({});
    const load = async () => {
      try {
        const result = await titleDocumentService.listVisitorDocuments(propertyId);
        if (version !== scope.current) return;
        const visible = result.filter(d => d.accessMode !== 'private' && d.verified !== false && ['approved', 'published'].includes(d.verificationStatus));
        setDocuments(visible); onLoaded.current?.(visible);
        // Establish the browser credential before checking several documents concurrently.
        if (visible[0]) await check(visible[0].id, version);
        await Promise.all(visible.slice(1).map(d => check(d.id, version)));
        let attempts = 0;
        const poll = async () => {
          if (version !== scope.current || attempts++ >= 24) return;
          await Promise.all(visible.filter(d => d.accessMode === 'on_request' || hasGuard(d.id, 'payment')).map(d => check(d.id, version)));
          if (version === scope.current) timer = window.setTimeout(() => void poll(), 5000);
        };
        timer = window.setTimeout(() => void poll(), 5000);
      } catch { if (version === scope.current) { setError('Title documents are temporarily unavailable. Please try again.'); onLoaded.current?.([]); } }
      finally { if (version === scope.current) setLoading(false); }
    };
    void load();
    return () => { scope.current++; if (timer !== undefined) window.clearTimeout(timer); };
  }, [propertyId, reload, check]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form || busy || !email.trim() || hasGuard(form.id, form.action)) return;
    const { id, action } = form;
    const version = scope.current;
    setBusy(id);
    try {
      // Record only the document and action before sending, so refresh cannot duplicate it.
      setGuard(id, action, true);
      if (action === 'request') {
        await titleDocumentService.visitorRequestAccess(id, email.trim());
        if (version !== scope.current) return;
        setMessages(old => ({ ...old, [id]: 'Request submitted. Waiting for the property owner.' }));
      } else {
        titleDocumentService.persistPendingPayment(id, propertyId);
        const result = await titleDocumentService.visitorPayment(id, email.trim());
        if (version !== scope.current) return;
        const url = result.nextAction === 'redirect_to_provider' && result.purchaseState === 'checkout_ready' ? safeCheckout(result.redirectUrl) : null;
        if (url) {
          titleDocumentService.persistPendingPayment(id, propertyId, result.reference ?? undefined);
          setEmail(''); setForm(null); window.location.assign(url); return;
        }
        setMessages(old => ({ ...old, [id]: result.hasAccess ? 'Document access is ready.' : 'Payment pending. Check its status before starting another payment.' }));
      }
      setForm(null); setEmail('');
      await check(id, version);
    } catch (raw) {
      if (version !== scope.current) return;
      const code = raw instanceof ApiRequestError ? raw.code : undefined;
      const definitive = raw instanceof ApiRequestError && Boolean(raw.status && raw.status >= 400 && raw.status < 500 && raw.status !== 409) &&
        !['DOCUMENT_CHECKOUT_PENDING', 'DOCUMENT_CHECKOUT_LEGACY_RECOVERY_REQUIRED'].includes(code ?? '');
      if (definitive) { setGuard(id, action, false); if (action === 'payment') titleDocumentService.clearPendingPayment(); }
      setMessages(old => ({ ...old, [id]: definitive ? 'This document is temporarily unavailable for this action. Check its status or try again later.' : 'We could not confirm the result. Check the current status before trying again.' }));
      setForm(null); setEmail('');
      await check(id, version);
    } finally { if (version === scope.current) { setBusy(null); setGuardRevision(n => n + 1); } }
  };

  const view = async (id: string) => {
    setBusy(id);
    try {
      const status = await titleDocumentService.visitorAccessStatus(id);
      if (!status.hasAccess) throw new Error('Access is not confirmed yet.');
      const viewerIntent = queueVisitorTitleViewer(id);
      navigate('/protected-title-viewer', { state: { viewerIntent, documentId: id, propertyId, returnPath: window.location.pathname } });
    } catch { setMessages(old => ({ ...old, [id]: 'This document is temporarily unavailable. Check its status again.' })); }
    finally { setBusy(null); }
  };

  if (loading) return <p role="status">Loading title documents…</p>;
  if (error) return <div role="status"><p>{error}</p><Button onClick={() => setReload(n => n + 1)}>Retry</Button></div>;
  if (!documents.length) return <p className="text-sm text-secondary">No title documents are available to view yet.</p>;
  return <div className="grid gap-4" data-status-revision={guardRevision}>{documents.map(doc => {
    const status = statuses[doc.id];
    const requestPending = ['requested', 'pending', 'approved'].includes(status?.requestState ?? '');
    const paymentPending = ['pending', 'processing', 'checkout_ready', 'reconciliation_required', 'unknown'].includes(status?.purchaseState ?? '');
    const blocked = hasGuard(doc.id, doc.accessMode === 'on_request' ? 'request' : 'payment');
    const checkoutUrl = status?.purchaseState === 'checkout_ready' ? safeCheckout(status.checkout?.checkoutUrl) : null;
    const paid = doc.accessMode === 'paid_view_once' || doc.accessMode === 'paid_view_multiple';
    const canPay = paid && status?.paymentRequired && status.pricingState !== 'unavailable' && !paymentPending && !blocked && typeof (status.price ?? doc.price) === 'number';
    const canRequest = doc.accessMode === 'on_request' && status?.canRequest && !requestPending && !blocked;
    return <Card key={doc.id} className="p-5">
      <p className="text-xs font-bold uppercase text-secondary">{documentTypeLabel(doc.documentType)}</p>
      <h3 className="mt-1 font-bold">{doc.title || documentTypeLabel(doc.documentType)}</h3>
      {doc.publicReference ? <p className="text-xs text-secondary">{doc.publicReference}</p> : null}
      <div className="mt-4 flex flex-wrap gap-3">
        {status?.hasAccess ? <Button disabled={busy === doc.id} onClick={() => void view(doc.id)}>View document</Button> : null}
        {canPay ? <Button disabled={Boolean(busy)} onClick={() => { setForm({ id: doc.id, action: 'payment' }); setEmail(''); }}>Pay {priceLabel((status!.price ?? doc.price)!)} to view</Button> : null}
        {canRequest ? <Button disabled={Boolean(busy)} onClick={() => { setForm({ id: doc.id, action: 'request' }); setEmail(''); }}>Request to view</Button> : null}
        {!status?.hasAccess && checkoutUrl ? <Button onClick={() => {
          titleDocumentService.persistPendingPayment(doc.id, propertyId, status?.checkout?.reference);
          window.location.assign(checkoutUrl);
        }}>Continue existing payment</Button> : null}
        {!status?.hasAccess && (!status || blocked || paymentPending || requestPending) ? <Button variant="secondary" onClick={() => void check(doc.id, scope.current)}>Check status</Button> : null}
      </div>
      {!status?.hasAccess && (paymentPending || blocked && paid) ? <p role="status" className="mt-3 text-sm">Payment pending. Check status before starting another payment.</p> : null}
      {!status?.hasAccess && requestPending ? <p role="status" className="mt-3 text-sm">{status?.requestState === 'approved' ? 'Approved — check access to view the document.' : 'Request submitted · Waiting for the property owner.'}</p> : null}
      {messages[doc.id] ? <p role="status" className="mt-3 text-sm">{messages[doc.id]}</p> : null}
      {form?.id === doc.id ? <form className="mt-4 space-y-3" onSubmit={event => void submit(event)}>
        <label className="block text-sm font-semibold">Email address<input className="mt-1 block w-full rounded-lg border border-outline-variant p-3" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} /></label>
        <div className="flex gap-2"><Button type="submit" loading={busy === doc.id}>{form.action === 'payment' ? 'Continue to payment' : 'Submit request'}</Button><Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => { setForm(null); setEmail(''); }}>Cancel</Button></div>
      </form> : null}
    </Card>;
  })}</div>;
}
