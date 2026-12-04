import { Link, useNavigate } from 'react-router-dom';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import BuyerPortalLayout from '../../../components/layout/BuyerPortalLayout';
import PublicLayout from '../../../components/layout/PublicLayout';
import Button from '../../../components/ui/Button';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import LoadingState from '../../../components/ui/LoadingState';
import { useAuth } from '../../../contexts/AuthContext';
import { useCart } from '../../../contexts/CartContext';
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { ApiRequestError } from '../../../lib/axios';
import { cartService } from '../../../services/cartService';
import { profileService } from '../../../services/profileService';
import type { CartCheckoutDetail, CartEligibilityResponse, CartItemResponse } from '../../../types';
import { cartItemTypeLabel, checkoutStatusLabel, formatNgn } from '../../../utils/cartFormatters';
import { apiErrorMessage } from '../../../utils/apiErrorMessage';
import { checkoutHasReference, checkoutHasUnresolvedProviderOutcome, checkoutNeedsReconciliation, isUnknownCheckoutInitialization } from '../../../utils/cartCheckoutRecovery';

interface InvalidCartItem {
  itemId?: string;
  itemType?: string;
  resourceId?: string;
  reason?: string;
}

const parseInvalidItems = (value: unknown): InvalidCartItem[] =>
  Array.isArray(value)
    ? value.filter((item): item is InvalidCartItem => typeof item === 'object' && item !== null)
    : [];

const EMPTY_CART_ITEMS: CartItemResponse[] = [];
const checkoutAttemptKey = (profileId: string) => `realtiq.cartCheckoutInitializationAttempt:${profileId}`;
const checkoutUnknownKey = (profileId: string) => `realtiq.cartCheckoutOutcomeUnknown:${profileId}`;
const checkoutUnknownReferenceKey = (profileId: string) => `realtiq.cartCheckoutUnknownReference:${profileId}`;
const eligibilityParams = (item: CartItemResponse) => {
  const rawAccessType = item.metadata?.accessType;
  const accessType = ['one_time', 'daily', 'monthly'].includes(String(rawAccessType)) ? rawAccessType as 'one_time' | 'daily' | 'monthly' : undefined;
  return { itemType: item.itemType, resourceId: item.resourceId, ...(accessType ? { accessType } : {}) };
};

const ServiceCart = () => {
  const navigate = useNavigate();
  const { isAuthenticated, activeProfile } = useAuth();
  const { cart, loading, refreshCart, removeItem, clearCart } = useCart();
  const [checkingOut, setCheckingOut] = useState(false);
  const [invalidItems, setInvalidItems] = useState<InvalidCartItem[]>([]);
  const [eligibility, setEligibility] = useState<Record<string, { result?: CartEligibilityResponse; error?: string }>>({});
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [checkouts, setCheckouts] = useState<CartCheckoutDetail[]>([]);
  const [checkoutOutcomeUnknown, setCheckoutOutcomeUnknown] = useState(false);
  const [checkoutRequestId, setCheckoutRequestId] = useState<string | null>(null);
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  const [recoveryReviewed, setRecoveryReviewed] = useState(false);
  const [recoveryAcknowledged, setRecoveryAcknowledged] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const checkoutStepUp = useBoundStepUp<Awaited<ReturnType<typeof cartService.initializeCartCheckout>>>();

  const locked = cart?.status === 'checkout_pending';
  const isBuyer = isAuthenticated && activeProfile?.kind === 'buyer';
  const cartItems = cart?.items ?? EMPTY_CART_ITEMS;
  const eligibilityItems = useMemo(() => cartItems.map((item) => ({ id: item.id, params: eligibilityParams(item) })), [cartItems]);
  const eligibilityProblems = cartItems.flatMap((item) => {
    const itemResult = eligibility[item.id];
    if (!itemResult) return [];
    if (itemResult.error) return [{ item, message: itemResult.error }];
    if (itemResult.result && !itemResult.result.eligible) return [{ item, message: itemResult.result.reason || 'This item is not currently eligible.' }];
    return [];
  });
  const eligibilityComplete = !isBuyer || eligibilityItems.every((item) => Boolean(eligibility[item.id]));
  const paidTourItems = cartItems.filter((item) => item.itemType === 'paid_virtual_tour');

  const inspectCheckouts = useCallback(async () => {
    const profileId = activeProfile?.id;
    setRecoveryError(null);
    try {
      const unknownReference = profileId ? sessionStorage.getItem(checkoutUnknownReferenceKey(profileId)) : null;
      const result = await cartService.listCartCheckouts({ page: 1, limit: 10, ...(unknownReference ? { paymentReference: unknownReference } : {}) });
      if (!profileId || localStorage.getItem('activeProfileId') !== profileId) return;
      setCheckouts(result.checkouts);
      const unresolved = result.checkouts.find(checkoutNeedsReconciliation);
      if (unresolved) {
        setCheckoutOutcomeUnknown(true);
        sessionStorage.setItem(checkoutUnknownKey(profileId), '1');
        if (!unknownReference && unresolved.paymentReference) sessionStorage.setItem(checkoutUnknownReferenceKey(profileId), unresolved.paymentReference);
      } else if (unknownReference && result.checkouts.some((checkout) => checkoutHasReference(checkout, unknownReference))) {
        setCheckoutOutcomeUnknown(false);
        sessionStorage.removeItem(checkoutUnknownKey(profileId));
        sessionStorage.removeItem(checkoutUnknownReferenceKey(profileId));
      }
      setRecoveryReviewed(true);
      setRecoveryAcknowledged(false);
    } catch (raw) {
      if (!profileId || localStorage.getItem('activeProfileId') !== profileId) return;
      setRecoveryError(raw instanceof Error ? raw.message : 'Unable to inspect recent checkout state.');
      setRecoveryReviewed(false);
    }
  }, [activeProfile?.id]);

  useEffect(() => {
    if (!isBuyer || !activeProfile?.id || !eligibilityItems.length) {
      setEligibility({});
      setEligibilityLoading(false);
      return;
    }
    let current = true;
    setEligibilityLoading(true);
    void Promise.all(eligibilityItems.map(async (item) => {
      try {
        const result = await cartService.checkCartEligibility(item.params);
        return [item.id, { result }] as const;
      } catch (raw) {
        return [item.id, { error: raw instanceof Error ? raw.message : 'Unable to confirm this item’s eligibility.' }] as const;
      }
    })).then((entries) => {
      if (current) setEligibility(Object.fromEntries(entries));
    }).finally(() => { if (current) setEligibilityLoading(false); });
    return () => { current = false; };
  }, [activeProfile?.id, eligibilityItems, isBuyer]);

  useEffect(() => {
    if (!activeProfile?.id || !isBuyer) {
      setRecoveryRequired(false);
      setRecoveryReviewed(false);
      setRecoveryAcknowledged(false);
      setCheckouts([]);
      setCheckoutOutcomeUnknown(false);
      return;
    }
    setCheckoutOutcomeUnknown(sessionStorage.getItem(checkoutUnknownKey(activeProfile.id)) === '1');
    const hasUnresolvedAttempt = sessionStorage.getItem(checkoutAttemptKey(activeProfile.id)) !== null;
    setRecoveryRequired(hasUnresolvedAttempt);
    setRecoveryReviewed(false);
    setRecoveryAcknowledged(false);
    if (hasUnresolvedAttempt || locked) {
      void inspectCheckouts();
    } else {
      setCheckouts([]);
    }
  }, [activeProfile?.id, inspectCheckouts, isBuyer, locked]);

  const handleRemove = async (item: CartItemResponse) => {
    try {
      await removeItem(item.id);
      toast.success('Item removed from cart.');
    } catch (raw) {
      toast.error(apiErrorMessage(raw, 'Could not remove this item.'));
      if (raw instanceof ApiRequestError && raw.status === 409) void refreshCart();
    }
  };

  const handleClear = async () => {
    try {
      await clearCart();
      setInvalidItems([]);
      toast.success('Cart cleared.');
    } catch (raw) {
      toast.error(apiErrorMessage(raw, 'Could not clear your cart.'));
      if (raw instanceof ApiRequestError && raw.status === 409) void refreshCart();
    }
  };

  const handleCheckout = async () => {
    if (!activeProfile?.id || checkingOut || checkoutStepUp.busy || checkoutStepUp.challenge || locked || checkoutOutcomeUnknown) return;
    if (recoveryRequired && (!recoveryReviewed || !recoveryAcknowledged)) return;
    if (paidTourItems.length) {
      toast.error('Paid or live tour purchases are not available in this cart workflow. Remove those items before checkout.');
      return;
    }
    if (eligibilityLoading) return;
    if (eligibilityProblems.length) {
      toast.error('Resolve every cart eligibility issue before checkout.');
      return;
    }
    setCheckingOut(true);
    setInvalidItems([]);
    try {
      const current = await profileService.current(activeProfile.id);
      if (current.profile.id !== activeProfile.id || current.profile.kind !== 'buyer') {
        throw new Error('Select the current buyer profile before starting checkout.');
      }
      if (localStorage.getItem('activeProfileId') !== activeProfile.id) throw new Error('The selected profile changed. Select the buyer profile again before checkout.');
      const freshEligibility = await Promise.all(cartItems.map(async (item) => ({ item, result: await cartService.checkCartEligibility(eligibilityParams(item)) })));
      const failed = freshEligibility.filter(({ item, result }) => item.itemType === 'paid_virtual_tour' || !result.eligible);
      if (failed.length) {
        setEligibility(Object.fromEntries(freshEligibility.map(({ item, result }) => [item.id, { result }])));
        throw new Error(failed.some(({ item }) => item.itemType === 'paid_virtual_tour')
          ? 'Paid or live tour purchases are not supported by this checkout workflow.'
          : 'One or more cart items are no longer eligible. Review the item-level reasons.');
      }
      const started = await checkoutStepUp.begin({
        method: 'POST', path: '/api/cart/checkout/initialize', body: {}, label: 'Initialize the current buyer cart checkout',
        execute: async (challengeId, exactBody) => {
          sessionStorage.setItem(checkoutAttemptKey(activeProfile.id), new Date().toISOString());
          try {
            return await cartService.initializeCartCheckout(exactBody, challengeId);
          } catch (raw) {
            setRecoveryRequired(true);
            setRecoveryReviewed(false);
            setRecoveryAcknowledged(false);
            if (isUnknownCheckoutInitialization(raw)) {
              setCheckoutOutcomeUnknown(true);
              setCheckoutRequestId(raw.requestId ?? null);
              sessionStorage.setItem(checkoutUnknownKey(activeProfile.id), '1');
              if (raw.reference) sessionStorage.setItem(checkoutUnknownReferenceKey(activeProfile.id), raw.reference);
            }
            const stale = raw instanceof ApiRequestError ? parseInvalidItems(raw.invalidItems) : [];
            if (stale.length) { setInvalidItems(stale); await refreshCart(); }
            void inspectCheckouts();
            throw raw;
          }
        },
      });
      if (!started && checkoutStepUp.error) toast.error(checkoutStepUp.error);
    } catch (raw) {
      toast.error(apiErrorMessage(raw, 'Could not start checkout.'));
    } finally {
      setCheckingOut(false);
    }
  };

  const completeCheckout = async (code: string): Promise<boolean> => {
    const result = await checkoutStepUp.complete(code);
    if (!result.ok) return false;
    const response = result.value;
    setServerTotal(response.totalAmount);
    if (response.reconciliationRequired || checkoutHasUnresolvedProviderOutcome(response.initializationState) || response.paymentParts.some((part) => part.state === 'outcome_unknown')) {
      setCheckoutOutcomeUnknown(true);
      sessionStorage.setItem(checkoutUnknownKey(activeProfile?.id ?? ''), '1');
      if (activeProfile?.id && response.reference) sessionStorage.setItem(checkoutUnknownReferenceKey(activeProfile.id), response.reference);
      setRecoveryRequired(true);
      setRecoveryError('We could not confirm whether payment started. Do not try again yet. Refresh the checkout status or contact support.');
      void inspectCheckouts();
      return true;
    }
    setRecoveryRequired(false);
    setRecoveryReviewed(false);
    setRecoveryAcknowledged(false);
    if (response.pending) toast.info('Continuing the existing pending cart checkout.');
    toast.info(`Checkout initialized for ${formatNgn(response.totalAmount)}. Payment is not confirmed yet.`);
    const actionablePart = response.paymentParts.find((part) => part.state === 'initialized' && part.redirectUrl);
    const redirect = actionablePart?.redirectUrl;
    if (!redirect) {
      setRecoveryRequired(true);
      setRecoveryReviewed(false);
      setRecoveryError('Your checkout is ready, but we could not open the payment page. Review your checkout history before doing anything else.');
      void inspectCheckouts();
      return false;
    }
    if (!/^https:\/\//i.test(redirect)) {
      setRecoveryRequired(true);
      setRecoveryError('We could not open the payment page. Review your existing checkout before continuing.');
      return false;
    }
    sessionStorage.removeItem(checkoutAttemptKey(activeProfile!.id));
    window.location.assign(redirect);
    return true;
  };

  const content = (
      <div className="max-w-5xl space-y-6">
        {loading ? <LoadingState label="Loading cart..." /> : null}
        {locked ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
            A checkout has already started for this cart. Review its current status in checkout history; do not initialize another payment for this cart.
            <div className="mt-2"><Link className="font-bold underline" to="/dashboard/buyer/cart-checkouts">Open checkout history</Link></div>
          </div>
        ) : null}
        {checkoutOutcomeUnknown ? <section role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-950"><h3 className="font-bold">We are checking this payment</h3><p className="mt-2">We could not confirm whether checkout started. Do not pay again yet. Refresh your checkout history. If the status is still unclear, contact support and share the payment reference{checkoutRequestId ? ` ${checkoutRequestId}` : ''}.</p><div className="mt-3 flex flex-wrap gap-3"><Button type="button" variant="secondary" disabled={checkingOut} onClick={() => void inspectCheckouts()}>Refresh checkout status</Button><Link className="font-bold underline" to="/dashboard/buyer/cart-checkouts">Open checkout history</Link></div>{checkouts.filter((checkout) => checkout.initializationState === 'outcome_unknown').map((checkout) => <Link key={checkout.checkoutId} className="mt-3 block font-bold underline" to={`/dashboard/buyer/cart-checkouts/${encodeURIComponent(checkout.checkoutId)}`}>{checkout.paymentReference ? `Payment reference ${checkout.paymentReference}` : 'Payment status needs review'}</Link>)}</section> : null}
        {recoveryRequired && !checkoutOutcomeUnknown ? <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Your last payment attempt needs a status check</h3><Button type="button" variant="secondary" disabled={checkingOut || checkoutStepUp.busy} onClick={() => void inspectCheckouts()}>Check latest checkout status</Button></div>
          <p className="mt-2">Your last attempt may have started a payment before the connection was interrupted. We will not try again until you check the latest status and confirm that you want to start another attempt.</p>
          {recoveryError ? <p role="alert" className="mt-2 text-error">{recoveryError}</p> : null}
          {recoveryReviewed ? <>
            {checkouts.length ? <div className="mt-3 space-y-2">{checkouts.slice(0, 5).map((checkout) => <div key={checkout.checkoutId} className="rounded-lg bg-white p-3"><p className="font-bold">{checkoutStatusLabel(checkout.status)} · {formatNgn(checkout.totalAmount)}</p><p className="mt-1 text-xs text-secondary">{checkout.paymentReference ? `Payment reference ${checkout.paymentReference}` : 'Payment reference unavailable'}</p><p className="mt-1 text-xs text-secondary">{checkout.items.map((item) => `${cartItemTypeLabel(item.type)}: ${checkoutStatusLabel(item.status)}`).join(' · ')}</p><Link className="mt-2 inline-block text-xs font-bold text-primary underline" to={`/dashboard/buyer/cart-checkouts/${encodeURIComponent(checkout.checkoutId)}`}>Review this checkout</Link></div>)}</div> : <p className="mt-3">No recent checkout is available yet. Check again before trying another payment.</p>}
            <label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={recoveryAcknowledged} onChange={(event) => setRecoveryAcknowledged(event.target.checked)} /><span>I checked the latest checkout status and understand another payment may create a separate charge.</span></label>
          </> : <p className="mt-3">Load your checkout history before trying again.</p>}
        </section> : null}
        {invalidItems.length ? (
          <section className="rounded-xl border border-red-200 bg-red-50 p-4">
            <h3 className="font-bold text-red-900">Some cart items need review</h3>
            <div className="mt-3 space-y-2">
              {invalidItems.map((item, index) => (
                <p key={`${item.itemId ?? item.resourceId ?? index}`} className="text-sm text-red-800">
                  {item.itemType ? `${item.itemType.replaceAll('_', ' ')}: ` : ''}{item.reason ?? 'No longer available.'}
                </p>
              ))}
            </div>
          </section>
        ) : null}
        <section className="rounded-xl border border-outline-variant/10 bg-white">
          <div className="flex flex-col gap-3 border-b border-outline-variant/10 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-xl font-black">Cart items</h3>
              <p className="text-sm text-secondary">{cart?.itemCount ?? 0} item{(cart?.itemCount ?? 0) === 1 ? '' : 's'} in your cart</p>
            </div>
            <Button type="button" variant="secondary" disabled={loading || checkingOut || Boolean(checkoutStepUp.challenge)} onClick={() => void refreshCart()}>
              Refresh
            </Button>
          </div>
          {cart?.items.length ? (
            <div className="divide-y divide-outline-variant/10">
              {cart.items.map((item) => (
                <article key={item.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-widest text-secondary">{cartItemTypeLabel(item.itemType)}</p>
                    <h4 className="mt-1 font-bold">{item.description || 'Item details unavailable'}</h4>
                    <p className="mt-1 text-xs text-secondary">
                      Quantity {item.quantity} - Unit {formatNgn(item.unitAmount)}
                    </p>
                    {isBuyer ? eligibilityLoading ? <p className="mt-1 text-xs text-secondary">Checking current eligibility…</p> : eligibility[item.id]?.result ? <p className={`mt-1 text-xs ${eligibility[item.id]?.result?.eligible ? 'text-emerald-700' : 'text-error'}`}>{eligibility[item.id]?.result?.eligible ? 'Eligible at checkout review' : eligibility[item.id]?.result?.reason || 'Not currently eligible'}</p> : eligibility[item.id]?.error ? <p className="mt-1 text-xs text-error">{eligibility[item.id]?.error}</p> : null : null}
                  </div>
                  <div className="flex items-center gap-3 sm:justify-end">
                    <strong>{formatNgn(item.amount)}</strong>
                    <Button type="button" variant="ghost" disabled={locked || checkingOut || Boolean(checkoutStepUp.challenge)} onClick={() => void handleRemove(item)}>
                      Remove
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="p-10 text-center text-secondary">
              Your service cart is empty.
            </div>
          )}
        </section>
        <section className="flex flex-col gap-4 rounded-xl border border-outline-variant/10 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-secondary">Subtotal</p>
            <p className="mt-1 text-3xl font-black">{formatNgn(cart?.subtotal ?? 0)}</p>
            <p className="mt-1 text-xs text-secondary">We will check the latest total and confirm each item is still available before payment.</p>
            {serverTotal !== null ? <p role="status" className="mt-2 text-xs font-semibold text-primary">Latest confirmed total: {formatNgn(serverTotal)} NGN</p> : null}
          </div>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:min-w-80">
            {!isAuthenticated ? <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><p>Sign in with a Buyer profile to continue to checkout. Guest checkout is not available.</p><Link className="mt-2 inline-block font-bold underline" to="/login-to-purchase" state={{ redirectTo: '/dashboard/buyer/cart' }}>Sign in as a Buyer</Link></div> : !isBuyer ? <p className="text-xs text-amber-800">Select an authorized Buyer profile to continue to checkout.</p> : <p className="text-xs text-secondary">Current profile: {activeProfile?.name} · {activeProfile?.verification?.status ?? 'verification status not provided'}; your purchase eligibility is checked before checkout.</p>}
            {eligibilityProblems.length ? <div className="rounded-lg bg-error-container p-3 text-xs text-on-error-container"><strong>Review these items before checkout:</strong><ul className="mt-1 list-disc pl-5">{eligibilityProblems.map(({ item, message }) => <li key={item.id}>{item.description || 'Service details unavailable'}: {message}</li>)}</ul></div> : null}
            {paidTourItems.length ? <p role="alert" className="text-xs text-error">Paid/live tour purchase is not enabled in this checkout flow. Remove the affected cart item to continue.</p> : null}
            <div className="flex flex-wrap gap-3 sm:justify-end">
            <Button type="button" variant="secondary" disabled={locked || checkingOut || Boolean(checkoutStepUp.challenge) || !cart?.items.length} onClick={() => void handleClear()}>
              Clear cart
            </Button>
            <Button type="button" disabled={!isBuyer || !cart?.items.length || locked || checkoutOutcomeUnknown || checkingOut || checkoutStepUp.busy || Boolean(checkoutStepUp.challenge) || eligibilityLoading || !eligibilityComplete || Boolean(eligibilityProblems.length) || Boolean(paidTourItems.length) || (recoveryRequired && (!recoveryReviewed || !recoveryAcknowledged))} onClick={() => void handleCheckout()}>
              {checkoutOutcomeUnknown ? 'Confirm payment status first' : checkingOut || checkoutStepUp.busy ? 'Preparing secure checkout…' : recoveryRequired ? 'Start a new payment attempt' : 'Continue to secure checkout'}
            </Button>
            </div>
            {checkoutStepUp.error ? <p role="alert" className="text-xs text-error">{checkoutStepUp.error}</p> : null}
            <p className="text-xs text-secondary">We are still checking this payment. Do not pay again until its status is confirmed. Refresh checkout history or contact support.</p>
          </div>
        </section>
        <Button type="button" variant="ghost" onClick={() => navigate('/properties')}>
          Browse eligible services
        </Button>
        <StepUpDialog challenge={checkoutStepUp.challenge} busy={checkoutStepUp.busy} error={checkoutStepUp.error} onCancel={checkoutStepUp.cancel} onSubmit={completeCheckout} />
      </div>
  );

  if (!isBuyer) {
    return (
      <PublicLayout>
        <section className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          <div className="mb-8">
            <p className="text-xs font-bold uppercase tracking-widest text-secondary">Service Cart</p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-primary sm:text-4xl">Service Cart</h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-on-surface-variant">
              Review optional service purchases. Your purchase may be split into separate payments for different recipients.
            </p>
          </div>
          {content}
        </section>
      </PublicLayout>
    );
  }

  return (
    <BuyerPortalLayout
      pageTitle="Service Cart"
      pageSubtitle="Review optional service purchases and their separate payment statuses."
      topbarRight={<Link className="rounded-lg bg-surface-container-low px-4 py-2 text-sm font-bold" to="/dashboard/buyer/cart-checkouts">Checkout history</Link>}
    >
      {content}
    </BuyerPortalLayout>
  );
};

export default ServiceCart;
