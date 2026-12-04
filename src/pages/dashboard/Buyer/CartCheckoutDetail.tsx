import { Link, useParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import BuyerPortalLayout from '../../../components/layout/BuyerPortalLayout';
import Button from '../../../components/ui/Button';
import ErrorState from '../../../components/ui/ErrorState';
import LoadingState from '../../../components/ui/LoadingState';
import { useAsync } from '../../../hooks/useAsync';
import { cartService } from '../../../services/cartService';
import { paymentService } from '../../../services/paymentService';
import { apiErrorMessage } from '../../../utils/apiErrorMessage';
import type { CartCheckoutStatus } from '../../../types';
import { cartItemTypeLabel, checkoutStatusClasses, checkoutStatusLabel, formatNgn } from '../../../utils/cartFormatters';

const statusMessage = (status?: CartCheckoutStatus) => {
  if (status === 'completed') return 'Payment received and all services are active.';
  if (status === 'allocation_processing') return 'Payment received; your services are being activated.';
  if (status === 'partially_failed') return 'Payment succeeded, but one or more services still need attention. No additional payment is required.';
  if (status === 'failed') return 'This payment did not complete. Check the latest payment and service status before trying again.';
  if (status === 'paid') return 'Payment confirmed. Your services are being prepared.';
  return 'Your latest checkout status is shown here.';
};
const initializationStateLabel = (state?: string | null) => ({ pending: 'In progress', payment_initialized: 'Payment started', outcome_unknown: 'Not confirmed', confirmed: 'Confirmed', failed: 'Not completed' }[state ?? ''] ?? 'Status unavailable');

const CartCheckoutDetail = () => {
  const { checkoutId = '' } = useParams();
  const { data, loading, error, execute } = useAsync(() => cartService.getCartCheckout(checkoutId), Boolean(checkoutId));
  const [pollCount, setPollCount] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!data || pollCount >= 6) return;
    const needsRefresh = ['pending', 'payment_initialized', 'partially_paid', 'reconciliation_required', 'paid', 'allocation_processing'].includes(data.status) || ['pending', 'outcome_unknown'].includes(data.initializationState ?? '') || data.paymentParts?.some((part) => ['reserved', 'initializing', 'outcome_unknown'].includes(part.state));
    if (!needsRefresh) return;
    const timer = window.setTimeout(() => {
      void execute({ silent: true }).then((next) => { if (next) setPollCount((count) => count + 1); });
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [data, execute, pollCount]);

  const verifyAndRefresh = async (reference: string) => {
    if (!reference || verifying) return;
    setVerifying(true); setVerifyMessage(null);
    try {
      const result = await paymentService.verifyPayment(reference);
      if (!result.verified) setVerifyMessage('The payment is not confirmed yet. We are checking with the payment service; refresh again later.');
      else { setVerifyMessage('Payment confirmed. Refreshing your service status.'); toast.success('Payment confirmed. Updating your service status.'); }
      const refreshed = await execute();
      if (!refreshed) setVerifyMessage((current) => `${current ?? ''} Checkout details could not be refreshed.`);
      setPollCount(0);
    } catch (raw) {
      setVerifyMessage(apiErrorMessage(raw, 'Unable to check payment status.'));
    } finally { setVerifying(false); }
  };

  return (
    <BuyerPortalLayout
      pageTitle="Service checkout"
      pageSubtitle="Payment and status details for the services you selected."
      topbarRight={<Link className="rounded-lg bg-surface-container-low px-4 py-2 text-sm font-bold" to="/dashboard/buyer/cart-checkouts">Checkout history</Link>}
    >
      <div className="max-w-5xl space-y-6">
        {loading ? <LoadingState label="Loading receipt..." /> : null}
        {error ? <ErrorState message={error} onRetry={() => void execute()} /> : null}
        {data ? (
          <>
            <section className="rounded-xl border border-outline-variant/10 bg-white p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-secondary">{data.paymentReference || 'Payment reference unavailable'}</p>
                  <h3 className="mt-2 text-3xl font-black">{formatNgn(data.totalAmount)}</h3>
                  <p className="mt-3 max-w-2xl text-sm text-secondary">{data.initializationState === 'outcome_unknown' ? 'We could not confirm whether payment started. Do not try again yet. Refresh the payment status or contact support.' : statusMessage(data.status)}</p>
                  {data.initializationState ? <p className="mt-2 text-xs font-semibold text-secondary">Payment setup: {initializationStateLabel(data.initializationState)}</p> : null}
                </div>
                <span className={`w-fit rounded-full px-3 py-1 text-xs font-bold ${checkoutStatusClasses(data.status)}`}>
                  {checkoutStatusLabel(data.status)}
                </span>
              </div>
            </section>
            <section className="flex flex-wrap items-center gap-3 rounded-xl border border-outline-variant/10 bg-white p-4">
              <Button type="button" variant="secondary" disabled={loading} onClick={() => { setPollCount(0); void execute(); }}>Refresh checkout status</Button>
              {data.paymentReference && !data.paymentParts?.length && !['completed', 'partially_failed'].includes(data.status) ? <Button type="button" disabled={verifying || loading} loading={verifying} loadingLabel="Checking payment…" onClick={() => void verifyAndRefresh(data.paymentReference!)}>Check payment and refresh service status</Button> : null}
              {verifyMessage ? <p role="status" className="text-sm text-secondary">{verifyMessage}</p> : null}
              {pollCount >= 6 ? <p className="text-xs text-secondary">Automatic status refresh paused after six checks. Use Refresh checkout status to continue.</p> : null}
            </section>
            <section className="rounded-xl border border-outline-variant/10 bg-white p-5" aria-labelledby="payment-parts-heading">
              <h3 id="payment-parts-heading" className="text-xl font-black">Payment parts</h3>
              <p className="mt-1 text-sm text-secondary">Each payment has its own reference. Checkout is complete when every service has been confirmed.</p>
              {data.paymentParts?.length ? <ul className="mt-3 space-y-3">{data.paymentParts.map((part) => <li key={part.key} className="rounded-lg bg-surface-container-low p-3 text-sm">
                <strong>{part.custody === 'segregated_escrow' ? 'Protected payment' : 'Payment'}</strong> · {formatNgn(part.amount)} · {checkoutStatusLabel(part.state)}
                <p className="mt-1 text-xs text-secondary">Reference {part.reference}</p>
                <div className="mt-2 flex flex-wrap gap-3">
                  {part.state === 'initialized' && part.redirectUrl && /^https:\/\//i.test(part.redirectUrl) ? <a className="font-bold text-primary underline" href={part.redirectUrl}>Continue this payment</a> : null}
                  {['initialized', 'outcome_unknown', 'paid'].includes(part.state) ? <Button type="button" variant="secondary" disabled={verifying || loading} onClick={() => void verifyAndRefresh(part.reference)}>Check this reference</Button> : null}
                </div>
              </li>)}</ul> : <p className="mt-3 text-sm text-secondary">Payment details are not available yet. Refresh this checkout before paying.</p>}
            </section>
            <section className="rounded-xl border border-outline-variant/10 bg-white">
              <div className="border-b border-outline-variant/10 p-5">
                <h3 className="text-xl font-black">Services in this checkout</h3>
              </div>
              <div className="divide-y divide-outline-variant/10">
                {data.items.map((item) => (
                  <article key={item.id} className="p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-widest text-secondary">{cartItemTypeLabel(item.type)}</p>
                        <h4 className="mt-1 font-bold">{item.description || 'Service details unavailable'}</h4>
                        {item.failureReason ? <p className="mt-2 text-sm text-amber-800">{item.failureReason}</p> : null}
                      </div>
                      <div className="flex items-center gap-3">
                        <strong>{formatNgn(item.amount)}</strong>
                        <span className={`rounded-full px-3 py-1 text-xs font-bold ${checkoutStatusClasses(item.status)}`}>
                          {checkoutStatusLabel(item.status)}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </BuyerPortalLayout>
  );
};

export default CartCheckoutDetail;
