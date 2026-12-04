import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import BuyerPortalLayout from '../../components/layout/BuyerPortalLayout';
import SellerPortalLayout from '../../components/layout/LandlordPortalLayout';
import Button from '../../components/ui/Button';
import StepUpDialog from '../../components/auth/StepUpDialog';
import ProfilePayoutSetup from '../../components/billing/ProfilePayoutSetup';
import ProfileCampaigns from '../../components/billing/ProfileCampaigns';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { ApiRequestError } from '../../lib/axios';
import { revenueFoundationService, type DirectDebitSetupResponse, type PaymentAuthorization, type PublicationCatalogue, type PublicationChangeQuote, type PublicationEntitlement, type PublicationPurchase, type RenewalPreference, type RevenueDocument } from '../../services/revenueFoundationService';
import { renewalMethodAvailable } from '../../services/renewalAvailability';
import { clearDirectDebitOperationKey, DIRECT_DEBIT_CALLBACK_PATH, directDebitOperationStorageKey, isPendingDirectDebitState, isTerminalDirectDebitState, isValidDirectDebitOperationKey } from '../../utils/directDebit';
import { formatMoneyMinor } from '../../utils/moneyMinor';

type BillingResult = { kind: 'purchase'; purchase: PublicationPurchase } | { kind: 'preference'; preference: RenewalPreference } | { kind: 'authorization'; authorization: PaymentAuthorization; redirectUrl?: string | null } | { kind: 'direct-debit'; setup: DirectDebitSetupResponse } | { kind: 'invoice'; payment: { reference: string; state: string; redirectUrl: string | null } };
const pendingStates = new Set(['initializing', 'pending', 'outcome_unknown', 'review_required']);
const billingStatusLabel = (state: string) => ({ initializing: 'Starting', pending: 'Waiting', pending_payment: 'Waiting for payment', processing: 'In progress', outcome_unknown: 'Payment status is being checked', reconciliation_required: 'Payment status is being checked', review_required: 'Payment status is being reviewed', active: 'Active', paid: 'Paid', completed: 'Completed', failed: 'Could not complete', canceled: 'Cancelled', cancelled: 'Cancelled', issued: 'Issued', disabled: 'Off', queued: 'Waiting', unknown: 'Status unavailable' }[state] ?? 'Status update');
const billingMethodLabel = (method: string) => ({ manual: 'Pay manually', saved_card: 'Saved card', transfer_invoice: 'Bank transfer', direct_debit: 'Direct Debit' }[method] ?? 'Other payment method');
const billingItemLabel = (kind: string) => ({ publication_plan: 'Publication plan', seat: 'Additional team member' }[kind] ?? 'Billing item');
const billingDocumentLabel = (kind: string) => ({ invoice: 'Invoice', receipt: 'Receipt', credit_note: 'Credit note' }[kind] ?? 'Billing document');
const providerLink = (url: string | null | undefined): string | null => {
  if (!url) return null;
  try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; }
};
const errorMessage = (error: unknown) => error instanceof ApiRequestError ? `${error.message}${error.requestId ? ` · Support reference: ${error.requestId}` : ''}` : error instanceof Error ? error.message : 'Your billing details could not be loaded. Please try again.';
const directDebitErrorMessage = (message: string, code?: string) => {
  const normalizedCode = code?.toUpperCase() ?? '';
  if (normalizedCode.includes('FEATURE_PAYSTACK_DIRECT_DEBIT_UNAVAILABLE') || normalizedCode.includes('DIRECT_DEBIT_UNAVAILABLE')) return 'Direct Debit setup is unavailable right now. No payment instruction was started.';
  if (normalizedCode.includes('CONTACT') || normalizedCode.includes('VERIFICATION_REQUIRED')) return 'Confirm the current profile’s contact details before setting up Direct Debit. No payment instruction was started.';
  if (normalizedCode.startsWith('PERMISSION_') || normalizedCode === 'AUTH_PROFILE_FORBIDDEN') return 'This profile can’t set up Direct Debit. Switch to a profile with billing access.';
  if (normalizedCode.includes('PENDING') || normalizedCode.includes('OUTCOME_UNKNOWN') || normalizedCode.includes('UNRESOLVED')) return 'The setup is still being checked. Please wait for the latest status before trying again.';
  return message;
};

const ProfileBilling = () => {
  const { user, activeProfile, token } = useAuth();
  const profileId = activeProfile?.id;
  const purchaseOperationStorageKey = profileId ? `realtiq.publicationPurchaseOperation:${profileId}` : '';
  const directDebitStorageKey = profileId ? directDebitOperationStorageKey(profileId) : '';
  const permissions = Array.isArray(activeProfile?.permissions) ? activeProfile.permissions : [];
  const canManage = permissions.includes('team.manage');
  const eligibleKind = activeProfile && ['developer', 'agency', 'legal_partner', 'engineering_survey_partner', 'inspection_partner', 'valuation_partner', 'buyers_agent', 'sellers_agent'].includes(activeProfile.kind);
  const [catalogue, setCatalogue] = useState<PublicationCatalogue | null>(null);
  const [currentPlan, setCurrentPlan] = useState<PublicationEntitlement | null>(null);
  const [purchases, setPurchases] = useState<PublicationPurchase[]>([]);
  const [purchaseCursor, setPurchaseCursor] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<RenewalPreference[]>([]);
  const [authorizations, setAuthorizations] = useState<PaymentAuthorization[]>([]);
  const [authorizationStateKnown, setAuthorizationStateKnown] = useState(false);
  const [documents, setDocuments] = useState<RevenueDocument[]>([]);
  const [documentCursor, setDocumentCursor] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState('');
  const [period, setPeriod] = useState<'monthly' | 'annual'>('monthly');
  const [changeQuote, setChangeQuote] = useState<PublicationChangeQuote | null>(null);
  const [notice, setNotice] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [providerUrl, setProviderUrl] = useState<string | null>(null);
  const [draftMethod, setDraftMethod] = useState<RenewalPreference['method']>('manual');
  const [draftAuthorization, setDraftAuthorization] = useState('');
  const [draftAutoRenew, setDraftAutoRenew] = useState(false);
  const [saveCardAuthorization, setSaveCardAuthorization] = useState(false);
  const [directDebitConsent, setDirectDebitConsent] = useState(false);
  const [directDebitOutcomeUncertain, setDirectDebitOutcomeUncertain] = useState(false);
  const loadVersion = useRef(0);
  const purchaseKey = useRef<{ signature: string; key: string } | null>(null);
  const directDebitKey = useRef<string | null>(null);
  const directDebitRequestAttempted = useRef(false);
  const directDebitSubmission = useRef(false);
  const directDebitPriorProviderReferences = useRef<Set<string>>(new Set());
  const directDebitAttemptAuthorizationId = useRef<string | null>(null);
  const invoiceKeys = useRef<Record<string, string>>({});
  const stepUp = useBoundStepUp<BillingResult>();

  const refresh = useCallback(async () => {
    const version = ++loadVersion.current;
    const sessionToken = token ?? localStorage.getItem('token');
    setLoading(true);
    setLoadingMore(false);
    setErrors([]);
    const reads = await Promise.allSettled([
      eligibleKind ? revenueFoundationService.listPublicationPlans() : Promise.resolve(null),
      eligibleKind ? revenueFoundationService.getPublicationPlan() : Promise.resolve(null),
      eligibleKind ? revenueFoundationService.listPublicationPurchases({ limit: 25 }) : Promise.resolve(null),
      eligibleKind ? revenueFoundationService.listRenewalPreferences() : Promise.resolve([]),
      eligibleKind ? revenueFoundationService.listPaymentAuthorizations() : Promise.resolve([]),
      revenueFoundationService.listRevenueDocuments({ limit: 25 }),
    ]);
    if (version !== loadVersion.current || localStorage.getItem('activeProfileId') !== profileId || localStorage.getItem('token') !== sessionToken) return;
    const [catalogueResult, planResult, purchasesResult, preferencesResult, authorizationsResult, documentsResult] = reads;
    if (catalogueResult.status === 'fulfilled') setCatalogue(catalogueResult.value);
    if (planResult.status === 'fulfilled') setCurrentPlan(planResult.value);
    if (purchasesResult.status === 'fulfilled' && purchasesResult.value) { setPurchases(purchasesResult.value.purchases); setPurchaseCursor(purchasesResult.value.nextCursor); }
    if (preferencesResult.status === 'fulfilled') setPreferences(preferencesResult.value);
    if (authorizationsResult.status === 'fulfilled') {
      setAuthorizations(authorizationsResult.value);
      setAuthorizationStateKnown(true);
    } else {
      setAuthorizationStateKnown(false);
    }
    if (documentsResult.status === 'fulfilled') { setDocuments(documentsResult.value.documents); setDocumentCursor(documentsResult.value.nextCursor); }
    setErrors(reads.filter((result): result is PromiseRejectedResult => result.status === 'rejected').map((result) => errorMessage(result.reason)));
    setLoading(false);
  }, [eligibleKind, profileId, token]);

  useEffect(() => {
    loadVersion.current += 1;
    setCatalogue(null); setCurrentPlan(null); setPurchases([]); setPurchaseCursor(null); setPreferences([]); setAuthorizations([]); setAuthorizationStateKnown(false); setDocuments([]); setDocumentCursor(null);
    setSelectedPlan(''); setPeriod('monthly'); setChangeQuote(null); setNotice(''); setProviderUrl(null); setErrors([]); setSaveCardAuthorization(false); setDirectDebitConsent(false); setDirectDebitOutcomeUncertain(false);
    purchaseKey.current = null; directDebitKey.current = null; directDebitRequestAttempted.current = false; directDebitSubmission.current = false; directDebitPriorProviderReferences.current = new Set(); directDebitAttemptAuthorizationId.current = null; invoiceKeys.current = {};
    if (profileId) void refresh();
    return () => { loadVersion.current += 1; };
  }, [profileId, refresh, token]);

  const currentSelection = catalogue?.plans.find((plan) => plan.key === selectedPlan);
  const selectedTerm = currentSelection?.terms.find((term) => term.period === period);
  const existingPending = purchases.find((purchase) => pendingStates.has(purchase.state));
  const directDebitAuthorizations = authorizations.filter((authorization) => authorization.method === 'direct_debit');
  const existingMandatePending = directDebitAuthorizations.some((authorization) => isPendingDirectDebitState(authorization.state));
  const renewalAvailability = catalogue?.renewalAvailability;
  const canSetUpCard = renewalAvailability?.unavailableMethods.some((item) => item.method === 'saved_card' && item.reasonCode === 'PAYMENT_AUTHORIZATION_REQUIRED') === true;
  const canSetUpDirectDebit = renewalAvailability?.unavailableMethods.some((item) => item.method === 'direct_debit' && item.reasonCode === 'PAYMENT_AUTHORIZATION_REQUIRED') === true;

  useEffect(() => {
    if (!profileId || !authorizationStateKnown) return;
    const currentDirectDebitAuthorizations = authorizations.filter((authorization) => authorization.method === 'direct_debit');
    const pending = currentDirectDebitAuthorizations.some((authorization) => isPendingDirectDebitState(authorization.state));
    const attemptId = directDebitAttemptAuthorizationId.current;
    const terminalForAttempt = currentDirectDebitAuthorizations.some((authorization) =>
      isTerminalDirectDebitState(authorization.state) &&
      (attemptId ? authorization.id === attemptId : directDebitOutcomeUncertain && !directDebitPriorProviderReferences.current.has(authorization.providerReference)),
    );
    if (!pending && terminalForAttempt) {
      setDirectDebitOutcomeUncertain(false);
      directDebitKey.current = null;
      directDebitAttemptAuthorizationId.current = null;
      directDebitPriorProviderReferences.current = new Set();
      clearDirectDebitOperationKey(profileId);
    }
  }, [authorizationStateKnown, authorizations, directDebitOutcomeUncertain, profileId]);

  const resolvePurchaseKey = (signature: string): string | null => {
    const stored = purchaseOperationStorageKey ? sessionStorage.getItem(purchaseOperationStorageKey) : null;
    let prior: { signature: string; key: string } | null = null;
    if (stored) {
      try { const parsed = JSON.parse(stored) as { signature?: unknown; key?: unknown }; if (typeof parsed.signature === 'string' && typeof parsed.key === 'string') prior = { signature: parsed.signature, key: parsed.key }; }
      catch { setErrors(['We couldn’t check a previous purchase. Review your purchases before starting another.']); return null; }
      if (!prior) { setErrors(['We couldn’t confirm a previous purchase. Review your purchases before starting another.']); return null; }
    }
    if (prior && prior.signature !== signature) { setErrors(['A previous purchase is still being checked. Check its status before changing your plan or billing period.']); return null; }
    if (purchaseKey.current?.signature !== signature) purchaseKey.current = prior ?? { signature, key: `publication_${crypto.randomUUID()}` };
    return purchaseKey.current.key;
  };

  const quoteUpgrade = async () => {
    if (!selectedTerm || !profileId || !canManage) return;
    const signature = `${profileId}:${selectedPlan}:${period}:${saveCardAuthorization}`;
    const operationKey = resolvePurchaseKey(signature);
    if (!operationKey) return;
    setChangeQuote(null); setNotice('');
    try {
      const quote = await revenueFoundationService.quotePublicationChange({ planKey: selectedPlan, billingPeriod: period, operationKey });
      if (localStorage.getItem('activeProfileId') === profileId) setChangeQuote(quote);
    } catch (error) { if (localStorage.getItem('activeProfileId') === profileId) setErrors([errorMessage(error)]); }
  };

  const beginPurchase = async () => {
    if (!selectedTerm || !canManage || existingPending || stepUp.busy || stepUp.challenge || !profileId) return;
    const signature = `${profileId}:${selectedPlan}:${period}:${saveCardAuthorization}`;
    const operationKey = resolvePurchaseKey(signature);
    if (!operationKey) return;
    const body = { planKey: selectedPlan, billingPeriod: period, operationKey, ...(changeQuote?.planKey === selectedPlan && changeQuote.billingPeriod === period ? { quoteId: changeQuote.id } : {}), ...(saveCardAuthorization ? { saveAuthorizationForRenewal: true } : {}) };
    await stepUp.begin({ method: 'POST', path: '/api/profiles/current/publication-plan-purchases', body, label: `Purchase ${currentSelection?.label ?? selectedPlan}`, execute: async (challengeId, exactBody) => { if (purchaseOperationStorageKey) sessionStorage.setItem(purchaseOperationStorageKey, JSON.stringify({ signature, key: exactBody.operationKey })); return { kind: 'purchase', purchase: await revenueFoundationService.purchasePublicationPlan(exactBody, challengeId) }; } });
  };

  const beginPurchaseAction = async (purchase: PublicationPurchase, action: 'cancel' | 'reconcile') => {
    if (!canManage || stepUp.busy || stepUp.challenge) return;
    const path = `/api/profiles/current/publication-plan-purchases/${encodeURIComponent(purchase.id)}/${action}`;
    await stepUp.begin({ method: 'POST', path, body: {}, label: `${action === 'cancel' ? 'Cancel' : 'Reconcile'} publication-plan purchase`, execute: async (challengeId) => ({ kind: 'purchase', purchase: action === 'cancel' ? await revenueFoundationService.cancelPublicationPurchase(purchase.id, challengeId) : await revenueFoundationService.reconcilePublicationPurchase(purchase.id, challengeId) }) });
  };

  const beginPreference = async () => {
    if (!selectedTerm || !catalogue?.category || !canManage || stepUp.busy || stepUp.challenge) return;
    if (!renewalMethodAvailable(renewalAvailability, draftMethod)) { setErrors(['The selected renewal method is not currently available. Refresh your billing details and choose an available payment method.']); return; }
    const current = preferences.find((item) => item.kind === 'publication_plan' && item.category === catalogue.category);
    const authorization = authorizations.find((item) => item.id === draftAuthorization && item.state === 'active' && item.reusable);
    if ((draftMethod === 'saved_card' || draftMethod === 'direct_debit') && (!authorization || authorization.method !== draftMethod)) { setErrors(['Choose an active saved payment method that can be used again for automatic renewals.']); return; }
    const body = { kind: 'publication_plan' as const, targetId: catalogue.category, planKey: selectedPlan, billingPeriod: period, method: draftMethod, ...(authorization ? { authorizationId: authorization.id } : {}), autoRenew: draftAutoRenew && Boolean(authorization), expectedVersion: current?.version ?? 0 };
    await stepUp.begin({ method: 'PUT', path: '/api/profiles/current/billing/renewal-preferences', body, label: 'Save renewal preference', execute: async (challengeId, exactBody) => ({ kind: 'preference', preference: await revenueFoundationService.saveRenewalPreference(exactBody, challengeId) }) });
  };

  const beginDirectDebit = async () => {
    if (directDebitSubmission.current || !canManage || !canSetUpDirectDebit || !authorizationStateKnown || existingMandatePending || directDebitOutcomeUncertain || stepUp.busy || stepUp.challenge) return;
    if (!directDebitConsent) {
      setErrors(['Confirm the Direct Debit consent before continuing.']);
      return;
    }

    let operationKey: string;
    try {
      const storedKey = directDebitStorageKey ? sessionStorage.getItem(directDebitStorageKey) : null;
      if (storedKey && !isValidDirectDebitOperationKey(storedKey)) {
        setErrors(['We couldn’t check the previous Direct Debit setup. Check its status before trying again.']);
        return;
      }
      operationKey = directDebitKey.current ?? storedKey ?? `mandate_${crypto.randomUUID()}`;
      if (!isValidDirectDebitOperationKey(operationKey)) {
        setErrors(['We couldn’t start Direct Debit setup. Please try again.']);
        return;
      }
      if (!directDebitStorageKey) {
        setErrors(['Select a billing profile before setting up Direct Debit.']);
        return;
      }
      sessionStorage.setItem(directDebitStorageKey, operationKey);
      directDebitKey.current = operationKey;
    } catch {
      setErrors(['We couldn’t remember the last Direct Debit setup. No payment instruction was started. Check your browser settings or contact support.']);
      return;
    }

    const body = { operationKey, consent: true as const };
    setErrors([]);
    setNotice('');
    setProviderUrl(null);
    directDebitSubmission.current = true;
    directDebitRequestAttempted.current = false;
    const started = await stepUp.begin({
      method: 'POST',
      path: '/api/profiles/current/billing/payment-authorizations/direct-debit',
      body,
      label: 'Start Direct Debit authorization',
      execute: async (challengeId, exactBody) => {
        directDebitRequestAttempted.current = true;
        directDebitPriorProviderReferences.current = new Set(directDebitAuthorizations.map((authorization) => authorization.providerReference));
        setDirectDebitOutcomeUncertain(true);
        return { kind: 'direct-debit', setup: await revenueFoundationService.startDirectDebit(exactBody, challengeId) };
      },
    });
    if (!started) {
      directDebitSubmission.current = false;
      const message = stepUp.getError();
      if (message) setErrors([message]);
    }
  };

  const beginInvoicePay = async (document: RevenueDocument) => {
    if (stepUp.busy || stepUp.challenge || document.kind !== 'invoice' || document.state !== 'issued') return;
    const invoiceStorageKey = profileId ? `realtiq.invoicePaymentOperation:${profileId}:${document.id}` : '';
    invoiceKeys.current[document.id] ??= (invoiceStorageKey ? sessionStorage.getItem(invoiceStorageKey) : null) || `invoice_${crypto.randomUUID()}`;
    const body = { operationKey: invoiceKeys.current[document.id] };
    await stepUp.begin({ method: 'POST', path: `/api/revenue-documents/${encodeURIComponent(document.id)}/pay`, body, label: `Pay invoice ${document.number}`, execute: async (challengeId, exactBody) => { if (invoiceStorageKey) sessionStorage.setItem(invoiceStorageKey, exactBody.operationKey); return { kind: 'invoice', payment: await revenueFoundationService.payRevenueDocument(document.id, exactBody, challengeId) }; } });
  };

  const complete = async (code: string) => {
    const result = await stepUp.complete(code);
    if (!result.ok) {
      const setupWasAttempted = directDebitRequestAttempted.current;
      directDebitRequestAttempted.current = false;
      const message = directDebitErrorMessage(result.error ?? 'We couldn’t confirm this change. Check the latest status before trying again.', result.code);
      if (setupWasAttempted) {
        directDebitSubmission.current = false;
        const definitelyRejected = result.status === 400 || result.status === 401 || result.status === 403 || result.status === 404 || result.status === 422 || Boolean(result.code && (result.code.startsWith('PERMISSION_') || result.code.includes('CONTACT') || result.code.includes('VERIFICATION_REQUIRED') || result.code.includes('FEATURE_PAYSTACK_DIRECT_DEBIT_UNAVAILABLE')));
        setDirectDebitOutcomeUncertain(!definitelyRejected);
        await refresh();
        setErrors((current) => [...new Set([...current, message])]);
      } else {
        setErrors([message]);
      }
      return false;
    }
    if (result.value.kind === 'purchase') {
      const purchase = result.value.purchase;
      setNotice(`Your purchase is ${billingStatusLabel(purchase.state).toLowerCase()}. Your plan will start after payment is confirmed.`);
      setProviderUrl(providerLink(purchase.redirectUrl));
      if (!pendingStates.has(purchase.state)) { purchaseKey.current = null; if (purchaseOperationStorageKey) sessionStorage.removeItem(purchaseOperationStorageKey); }
    } else if (result.value.kind === 'authorization') {
      setNotice(`Direct Debit status: ${billingStatusLabel(result.value.authorization.state).toLowerCase()}. It can be used for renewals once active.`);
      setProviderUrl(providerLink(result.value.redirectUrl));
      if (result.value.authorization.state === 'active' && directDebitStorageKey) sessionStorage.removeItem(directDebitStorageKey);
    } else if (result.value.kind === 'direct-debit') {
      directDebitRequestAttempted.current = false;
      directDebitSubmission.current = false;
      setDirectDebitConsent(false);
      const { authorization, redirectUrl, pending, idempotent } = result.value.setup;
      directDebitAttemptAuthorizationId.current = authorization.id;
      const safeRedirectUrl = providerLink(redirectUrl);
      setProviderUrl(null);
      setNotice(`Direct Debit setup ${idempotent ? 'was already started' : 'has started'}. Its current status is ${billingStatusLabel(authorization.state).toLowerCase()}. It can be used for renewals once active.`);
      setDirectDebitOutcomeUncertain(isPendingDirectDebitState(authorization.state) || (!isTerminalDirectDebitState(authorization.state) && !safeRedirectUrl));
      if (safeRedirectUrl) {
        setNotice('Opening the payment service to finish Direct Debit setup. It is ready for renewals only after REALTIQ confirms it is active.');
        window.location.assign(safeRedirectUrl);
        return true;
      }
      if (redirectUrl) {
        setErrors(['We could not safely open the payment link. Check your saved payment method before taking another action.']);
        setDirectDebitOutcomeUncertain(true);
      } else if (pending || isPendingDirectDebitState(authorization.state)) {
        setNotice('Direct Debit setup is still being checked. We haven’t started another setup.');
        setDirectDebitOutcomeUncertain(true);
      }
      await refresh();
    } else if (result.value.kind === 'preference') {
      setNotice(`Renewal setting: ${billingStatusLabel(result.value.preference.state)}.`);
    } else {
      setNotice(`Invoice payment: ${billingStatusLabel(result.value.payment.state)}. Refresh the invoice after the payment service confirms it.`);
      setProviderUrl(providerLink(result.value.payment.redirectUrl));
    }
    if (result.value.kind !== 'direct-debit') await refresh();
    return true;
  };

  const loadMore = async (kind: 'purchases' | 'documents') => {
    const cursor = kind === 'purchases' ? purchaseCursor : documentCursor;
    if (!cursor || !profileId || loadingMore) return;
    const version = loadVersion.current;
    setLoadingMore(true);
    try {
      if (kind === 'purchases') {
        const page = await revenueFoundationService.listPublicationPurchases({ limit: 25, before: cursor });
        if (version === loadVersion.current && localStorage.getItem('activeProfileId') === profileId) { setPurchases((current) => [...current, ...page.purchases.filter((item) => !current.some((old) => old.id === item.id))]); setPurchaseCursor(page.nextCursor); }
      } else {
        const page = await revenueFoundationService.listRevenueDocuments({ limit: 25, before: cursor });
        if (version === loadVersion.current && localStorage.getItem('activeProfileId') === profileId) { setDocuments((current) => [...current, ...page.documents.filter((item) => !current.some((old) => old.id === item.id))]); setDocumentCursor(page.nextCursor); }
      }
    } catch (error) { if (version === loadVersion.current && localStorage.getItem('activeProfileId') === profileId) setErrors([errorMessage(error)]); }
    finally { if (version === loadVersion.current && localStorage.getItem('activeProfileId') === profileId) setLoadingMore(false); }
  };

  const content = <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
    <header><h1 className="text-3xl font-black">Billing</h1><p className="mt-2 text-sm text-secondary">Prices and plan access depend on your current profile. Returning from a payment page does not confirm payment.</p></header>
    <div className="flex flex-wrap gap-3"><Button type="button" variant="secondary" disabled={loading} onClick={() => void refresh()}>Refresh billing details</Button>{loading ? <p role="status">Loading your billing details…</p> : null}</div>
    {errors.map((error, index) => <p role="alert" key={`${index}:${error}`} className="rounded-lg bg-error-container p-3 text-sm text-on-error-container">{error}</p>)}
    {notice ? <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm">{notice}</p> : null}
    {providerUrl ? <a href={providerUrl} className="inline-block rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary">Continue to payment</a> : null}
    {eligibleKind ? <section className="rounded-xl border bg-white p-5" aria-labelledby="publication-billing-heading">
      <h2 id="publication-billing-heading" className="text-xl font-bold">Publication plan</h2>
      {currentPlan ? <p className="mt-2 text-sm">Publication allowed by current plan: {currentPlan.publicationAllowedByPlan ? 'Yes' : 'No'} · Active projects: {currentPlan.usage.activeProjects} · Active listings: {currentPlan.usage.activeListings} · Units: {currentPlan.usage.units}</p> : null}
      {catalogue?.state !== 'configured' ? <p role="status" className="mt-3 text-sm">Publication plans are {catalogue?.state === 'configured' ? 'available' : 'not available yet'}. Prices are shown only when confirmed.</p> : <>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">{catalogue.plans.map((plan) => <article key={plan.key} className="rounded-lg bg-surface-container-low p-4"><h3 className="font-bold">{plan.label}</h3>{plan.terms.map((term) => <p key={term.period} className="text-sm">{term.period}: {formatMoneyMinor(term.grossMinor, term.currency)} gross · {formatMoneyMinor(term.netMinor, term.currency)} net · {formatMoneyMinor(term.vatMinor, term.currency)} VAT</p>)}<p className="mt-2 text-xs">Includes {plan.entitlements.activeProjects} active projects, {plan.entitlements.activeListings} listings and {plan.entitlements.units} units. Plan access updated.</p></article>)}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-bold">Plan<select className="mt-1 block w-full rounded-lg border p-2" value={selectedPlan} onChange={(event) => { setSelectedPlan(event.target.value); setChangeQuote(null); }}><option value="">Choose a plan</option>{catalogue.plans.map((plan) => <option key={plan.key} value={plan.key}>{plan.label}</option>)}</select></label><label className="text-sm font-bold">Billing period<select className="mt-1 block w-full rounded-lg border p-2" value={period} onChange={(event) => { setPeriod(event.target.value as 'monthly' | 'annual'); setChangeQuote(null); }}>{currentSelection?.terms.map((term) => <option key={term.period} value={term.period}>{term.period} · {formatMoneyMinor(term.grossMinor, term.currency)}</option>)}</select></label></div>
        {selectedTerm ? <p className="mt-3 text-sm">Selected price: {formatMoneyMinor(selectedTerm.grossMinor, selectedTerm.currency)} before tax. This is the price that will apply to this purchase.</p> : null}
        {canSetUpCard ? <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={saveCardAuthorization} onChange={(event) => setSaveCardAuthorization(event.target.checked)} />Save this payment method for future renewals</label> : null}
        {existingPending ? <p role="status" className="mt-3 text-sm text-amber-900">A purchase is already {billingStatusLabel(existingPending.state).toLowerCase()}. Check its status before starting another purchase.</p> : null}
        <div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={!canManage || !selectedTerm || Boolean(existingPending)} onClick={() => void quoteUpgrade()}>Quote immediate upgrade</Button><Button type="button" disabled={!canManage || !selectedTerm || Boolean(existingPending) || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginPurchase()}>Purchase after confirming with your authenticator app</Button></div>
        {changeQuote ? <p role="status" className="mt-3 text-sm">Upgrade quote: {formatMoneyMinor(changeQuote.grossDueMinor, changeQuote.currency)} gross due through {new Date(changeQuote.periodEndsAt).toLocaleDateString('en-GB')}. This quote does not charge or activate the plan.</p> : null}
        {!canManage ? <p className="mt-2 text-sm text-secondary">This profile does not have permission to manage billing.</p> : null}
      </>}
      <h3 className="mt-6 font-bold">Purchases</h3>{purchases.length ? <ul className="mt-2 space-y-2">{purchases.map((purchase) => <li key={purchase.id} className="rounded-lg bg-surface-container-low p-3 text-sm"><strong>{purchase.plan.label}</strong> · {billingStatusLabel(purchase.state)} · {formatMoneyMinor(purchase.plan.grossMinor ?? purchase.plan.amountMinor, purchase.plan.currency)} · Payment reference {purchase.reference}<div className="mt-2 flex gap-2">{providerLink(purchase.redirectUrl) ? <a className="underline" href={providerLink(purchase.redirectUrl)!}>Continue payment</a> : null}<Button type="button" variant="secondary" disabled={!canManage || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginPurchaseAction(purchase, 'reconcile')}>Check purchase status</Button>{pendingStates.has(purchase.state) ? <Button type="button" variant="ghost" disabled={!canManage || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginPurchaseAction(purchase, 'cancel')}>Request cancellation</Button> : null}</div></li>)}</ul> : <p className="mt-2 text-sm text-secondary">No publication purchases yet.</p>}{purchaseCursor ? <Button type="button" variant="secondary" className="mt-3" disabled={loadingMore} onClick={() => void loadMore('purchases')}>Load more purchases</Button> : null}
    </section> : null}
    {eligibleKind ? <section className="rounded-xl border bg-white p-5" aria-labelledby="renewal-heading"><h2 id="renewal-heading" className="text-xl font-bold">Renewal preferences</h2><p className="mt-1 text-sm text-secondary">Automatic renewals are available only with a saved payment method you approved for future use. Bank transfer invoices will not charge automatically.</p>
      {renewalAvailability ? <p role="status" className="mt-2 text-sm">Renewal options are {renewalAvailability.state === 'available' ? 'available' : 'being checked'}.</p> : <p role="status" className="mt-2 text-sm">We couldn’t check which renewal options are available. Refresh before saving a preference.</p>}
      {renewalAvailability?.unavailableMethods.map((item) => <p key={item.method} className="mt-1 text-sm text-secondary">{billingMethodLabel(item.method)} is unavailable: {item.reasonCode === 'PAYMENT_AUTHORIZATION_REQUIRED' ? 'Approve future charges for this payment method first.' : 'Please try again later.'}</p>)}
      {preferences.map((preference) => <article key={preference.id} className="mt-3 rounded-lg bg-surface-container-low p-3 text-sm"><strong>{billingItemLabel(preference.kind)}</strong> · {billingMethodLabel(preference.method)} · {billingStatusLabel(preference.state)}{preference.lastAttempt ? <p>Last payment: {billingStatusLabel(preference.lastAttempt.state)} · {formatMoneyMinor(preference.lastAttempt.amountMinor, preference.lastAttempt.currency)}</p> : null}<Button type="button" variant="ghost" disabled={!canManage || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void stepUp.begin({ method: 'POST', path: `/api/profiles/current/billing/renewal-preferences/${encodeURIComponent(preference.id)}/disable`, body: {}, label: 'Disable renewal preference', execute: async (challengeId) => ({ kind: 'preference', preference: await revenueFoundationService.disableRenewalPreference(preference.id, challengeId) }) })}>Turn off renewal</Button></article>)}
      {catalogue?.state === 'configured' && selectedTerm && renewalAvailability ? <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-bold">Renewal method<select className="mt-1 block w-full rounded-lg border p-2" value={draftMethod} onChange={(event) => { setDraftMethod(event.target.value as RenewalPreference['method']); setDraftAuthorization(''); setDraftAutoRenew(false); }}>{renewalAvailability.manual.available ? <option value="manual">Manual</option> : null}{renewalAvailability.methods.map((item) => <option key={item.method} value={item.method}>{billingMethodLabel(item.method)}</option>)}{!renewalMethodAvailable(renewalAvailability, draftMethod) ? <option value={draftMethod} disabled>{billingMethodLabel(draftMethod)} (not available)</option> : null}</select></label>{draftMethod === 'saved_card' || draftMethod === 'direct_debit' ? <label className="text-sm font-bold">Saved payment method<select className="mt-1 block w-full rounded-lg border p-2" value={draftAuthorization} onChange={(event) => setDraftAuthorization(event.target.value)}><option value="">Choose a saved payment method</option>{authorizations.filter((item) => item.method === draftMethod && item.state === 'active' && item.reusable).map((item, index) => <option key={item.id} value={item.id}>Saved {billingMethodLabel(item.method).toLowerCase()} {index + 1}</option>)}</select></label> : null}<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draftAutoRenew} disabled={!draftAuthorization || (draftMethod !== 'saved_card' && draftMethod !== 'direct_debit')} onChange={(event) => setDraftAutoRenew(event.target.checked)} />Automatic renewal</label><Button type="button" disabled={!canManage || !renewalMethodAvailable(renewalAvailability, draftMethod) || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginPreference()}>Save preference after confirming with your authenticator app</Button></div> : null}
      <h3 className="mt-6 font-bold">Saved payment methods</h3>
      {authorizations.map((item) => <div key={item.id} className="mt-2 rounded-lg bg-surface-container-low p-3 text-sm">{billingMethodLabel(item.method)} · {billingStatusLabel(item.state)} · {item.reusable ? 'Can be reused' : 'One-time use'}<Button type="button" variant="ghost" className="ml-3" disabled={!canManage || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void stepUp.begin({ method: 'POST', path: `/api/profiles/current/billing/payment-authorizations/${encodeURIComponent(item.id)}/revoke`, body: {}, label: 'Revoke payment authorization', execute: async (challengeId) => ({ kind: 'authorization', authorization: await revenueFoundationService.revokePaymentAuthorization(item.id, challengeId) }) })}>Revoke</Button></div>)}
      {existingMandatePending ? <p role="status" className="mt-2 text-sm text-amber-900">A Direct Debit setup is still in progress. Check its status before starting another setup.</p> : null}
      {directDebitOutcomeUncertain ? <p role="status" className="mt-2 text-sm text-amber-900">The last Direct Debit setup is still being checked. Wait for its status before trying again.</p> : null}
      {!authorizationStateKnown && !loading ? <p role="alert" className="mt-2 text-sm text-amber-900">We couldn’t check your saved payment methods. Refresh your billing details before starting a new setup.</p> : null}
      {canSetUpDirectDebit ? <div className="mt-4 rounded-lg border border-outline-variant/20 p-4">
        <h4 className="font-bold">Set up Paystack Direct Debit</h4>
        <p className="mt-1 text-sm text-secondary">This starts Direct Debit setup with our payment service. It does not turn on automatic renewal. You can choose automatic renewal after setup is active.</p>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={directDebitConsent} onChange={(event) => setDirectDebitConsent(event.target.checked)} />
          <span>I agree to start Direct Debit setup for this profile. I’ll continue to our payment service.</span>
        </label>
        <div className="mt-3 flex flex-wrap gap-3">
          <Button type="button" variant="secondary" disabled={!canManage || !authorizationStateKnown || loading || existingMandatePending || directDebitOutcomeUncertain || !directDebitConsent || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginDirectDebit()}>
            {stepUp.busy ? 'Preparing secure setup…' : 'Continue after confirming with your authenticator app'}
          </Button>
          <Link to={DIRECT_DEBIT_CALLBACK_PATH} className="inline-flex items-center rounded-lg border border-outline-variant/30 px-4 py-2 text-sm font-bold">Check Direct Debit setup</Link>
        </div>
        {!canManage ? <p className="mt-2 text-sm text-secondary">The selected profile does not have billing management permission.</p> : null}
      </div> : null}
      {renewalAvailability?.unavailableMethods.some((item) => item.method === 'direct_debit' && item.reasonCode === 'FEATURE_PAYSTACK_DIRECT_DEBIT_UNAVAILABLE') ? <p role="status" className="mt-3 text-sm text-secondary">Direct Debit is unavailable right now. We couldn’t start setup.</p> : null}
      {directDebitAuthorizations.length > 0 && !existingMandatePending ? <Link to={DIRECT_DEBIT_CALLBACK_PATH} className="mt-3 inline-block text-sm font-bold underline">Check the latest Direct Debit setup status</Link> : null}
    </section> : null}
    <section className="rounded-xl border bg-white p-5" aria-labelledby="documents-heading"><h2 id="documents-heading" className="text-xl font-bold">REALTIQ invoices, receipts and credit notes</h2><p className="mt-1 text-sm text-secondary">Credit notes are accounting records, not a spendable balance. Payment is confirmed after the invoice is updated.</p>{documents.length ? <ul className="mt-3 space-y-2">{documents.map((document) => <li key={document.id} className="rounded-lg bg-surface-container-low p-3 text-sm"><strong>{billingDocumentLabel(document.kind)} {document.number}</strong> · {billingStatusLabel(document.state)} · {formatMoneyMinor(document.grossMinor, document.currency)} · issued {new Date(document.issuedAt).toLocaleDateString('en-GB')}{document.kind === 'invoice' && document.state === 'issued' ? <Button type="button" variant="secondary" className="ml-3" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginInvoicePay(document)}>Pay after confirming with your authenticator app</Button> : null}</li>)}</ul> : <p className="mt-3 text-sm text-secondary">No revenue documents yet.</p>}{documentCursor ? <Button type="button" variant="secondary" className="mt-3" disabled={loadingMore} onClick={() => void loadMore('documents')}>Load more documents</Button> : null}</section>
    {activeProfile && ['owner', 'agency', 'developer', 'legal_partner', 'engineering_survey_partner', 'inspection_partner', 'valuation_partner', 'buyers_agent', 'sellers_agent'].includes(activeProfile.kind) ? <ProfilePayoutSetup key={activeProfile.id} /> : null}
    {activeProfile && Array.isArray(activeProfile.permissions) && activeProfile.permissions.includes('listing.boost') ? <ProfileCampaigns key={activeProfile.id} /> : null}
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={() => { directDebitSubmission.current = false; stepUp.cancel(); }} onSubmit={complete} />
  </div>;
  const layout: ReactNode = user?.role === 'owner' ? <SellerPortalLayout active="billing" title="Billing">{content}</SellerPortalLayout> : <BuyerPortalLayout pageTitle="Billing" pageSubtitle="Your current profile's invoices and payment settings">{content}</BuyerPortalLayout>;
  return layout;
};

export default ProfileBilling;
