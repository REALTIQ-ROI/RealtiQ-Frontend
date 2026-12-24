import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/AuthContext';
import StepUpDialog from '../auth/StepUpDialog';
import Button from '../ui/Button';
import Card from '../ui/Card';
import LoadingState from '../ui/LoadingState';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { useCanonicalFieldDictionary } from '../../hooks/useCanonicalFieldDictionary';
import { ApiRequestError, unexpectedStepUpRequiredMessage } from '../../lib/axios';
import { propertyService } from '../../services/propertyService';
import { projectService } from '../../services/projectService';
import { protectedMediaService, type ProtectedMediaAccessLevel, type ProtectedMediaAccessOptions, type ProtectedMediaGrant, type ProtectedMediaItem, type ProtectedMediaOrder, type ProtectedMediaResourceKind } from '../../services/protectedMediaService';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import type { ProjectDetail, Property } from '../../types';
import type { UnitTypeDto } from '../../services/projectService';

type MutationResult = ProtectedMediaItem | ProtectedMediaGrant | { order: ProtectedMediaOrder; idempotent: boolean } | Property | { associated: true };
interface ActiveViewer { item: ProtectedMediaItem; url: string; contentType: string; viewId: string | null; startedAt: number; profileId: string }
interface ProtectedMediaSectionProps {
  resourceKind: ProtectedMediaResourceKind;
  resourceId: string;
  title: string;
  sellerMode?: boolean;
  property?: Property;
  project?: ProjectDetail;
  unitType?: UnitTypeDto;
  onPropertyUpdated?: (property: Property) => void;
  onProjectUpdated?: (project: ProjectDetail) => void;
  onUnitTypeUpdated?: (unitType: UnitTypeDto) => void;
  unitTypeId?: string;
}

const pretty = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());
const readinessLabel = (value?: string): string => ({
  configured: 'Ready', configured_unverified: 'Ready to try', ready: 'Ready', not_required: 'Not needed',
  unavailable: 'Unavailable', unconfigured: 'Not set up',
}[value ?? ''] ?? 'Status unavailable');
const privateStorageLabel = (value?: string) => value === 'configured' ? 'Configured' : readinessLabel(value);
const purchaseStatusLabel = (value: string): string => ({
  pending: 'In progress', processing: 'In progress', held: 'Being checked', active: 'Available', paid: 'Confirmed',
  checkout_ready: 'Ready to pay', reconciliation_required: 'Being checked', consumed: 'Access used', fulfilled: 'Completed',
  failed: 'Could not complete', cancelled: 'Cancelled', canceled: 'Cancelled', unknown: 'Being checked',
}[value] ?? 'Status unavailable');
const accessRequestStateLabel = (value: string): string => ({
  requested: 'Waiting for review', pending: 'Waiting for review', approved: 'Approved', declined: 'Declined', revoked: 'Access ended',
}[value] ?? 'Status unavailable');
const isProjectDetail = (value: unknown): value is ProjectDetail => typeof value === 'object' && value !== null && '_id' in value && 'version' in value;
const priceText = (price?: { state: string; amountMinor?: number; currency?: string }) => price?.state === 'configured' && Number.isFinite(price.amountMinor) && price.currency
  ? new Intl.NumberFormat('en-NG', { style: 'currency', currency: price.currency }).format((price.amountMinor ?? 0) / 100)
  : 'Unavailable';
const inventoryFailure = (raw: unknown): { message: string; retry: boolean } => {
  if (raw instanceof ApiRequestError) {
    const reference = raw.requestId ? ` Reference: ${raw.requestId}` : '';
    if (raw.status === 503 && raw.code === 'FEATURE_POLICY_UNCONFIGURED') return {
      message: `Protected media access rules are unavailable for this view. If you own this listing, check that the correct workspace is selected.${reference}`, retry: true,
    };
    if (raw.status === 401) return { message: 'Sign in again to view protected media.', retry: false };
    if (raw.status === 403) return { message: `This profile does not have access to this media. Select an authorized workspace.${reference}`, retry: false };
    if (raw.status === 404) return { message: 'This resource is unavailable or cannot be accessed with the selected profile.', retry: false };
    if (raw.status === 422) return { message: `The resource or media query is invalid. Check the listing details.${reference}`, retry: false };
  }
  return { message: apiErrorMessage(raw, 'Protected media could not be loaded. Please try again.'), retry: true };
};
const ProtectedMediaSection = ({ resourceKind, resourceId, title, sellerMode = false, property, project, unitType, onPropertyUpdated, onProjectUpdated, onUnitTypeUpdated, unitTypeId }: ProtectedMediaSectionProps) => {
  const { activeProfile, token, isLoading: authLoading } = useAuth();
  const profileId = activeProfile?.id ?? '';
  const isBuyerProfile = activeProfile?.kind === 'buyer';
  const isSellerProfile = ['owner', 'developer', 'agency', 'sellers_agent'].includes(activeProfile?.kind ?? '');
  const profilePermissions = Array.isArray(activeProfile?.permissions) ? activeProfile.permissions : [];
  const canManageMedia = sellerMode && isSellerProfile && profilePermissions.includes('listing.media');
  const canReviewRequests = sellerMode && isSellerProfile && profilePermissions.includes('document.request.approve');
  const { dictionary } = useCanonicalFieldDictionary();
  const actionStepUp = useBoundStepUp<MutationResult>();
  const cancelActionStepUp = actionStepUp.cancel;
  const generation = useRef(0);
  const identity = useRef({ profileId, token, resourceKind, resourceId, unitTypeId });
  if (identity.current.profileId !== profileId || identity.current.token !== token ||
    identity.current.resourceKind !== resourceKind || identity.current.resourceId !== resourceId ||
    identity.current.unitTypeId !== unitTypeId) {
    identity.current = { profileId, token, resourceKind, resourceId, unitTypeId };
    generation.current += 1;
  }
  const cursorRef = useRef<string | null>(null);
  const viewerRef = useRef<ActiveViewer | null>(null);
  const [items, setItems] = useState<ProtectedMediaItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [options, setOptions] = useState<ProtectedMediaAccessOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; retry: boolean; append: boolean } | null>(null);
  const [optionsError, setOptionsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [mediaKind, setMediaKind] = useState('');
  const [accessLevel, setAccessLevel] = useState<ProtectedMediaAccessLevel | ''>('');
  const [itemTitle, setItemTitle] = useState('');
  const [capturedAt, setCapturedAt] = useState('');
  const [freeModels, setFreeModels] = useState<string[]>([]);
  const [chargeOnRequest, setChargeOnRequest] = useState(false);
  const [associateItemId, setAssociateItemId] = useState('');
  const [associateField, setAssociateField] = useState('');
  const [viewer, setViewer] = useState<ActiveViewer | null>(null);
  const [order, setOrder] = useState<ProtectedMediaOrder | null>(null);
  const [orderPaymentStatus, setOrderPaymentStatus] = useState('');
  const [orderAction, setOrderAction] = useState<'purchase' | 'sponsor' | 'pass' | null>(null);
  const [operationKeys, setOperationKeys] = useState<Record<string, string>>({});
  const [requestsByItem, setRequestsByItem] = useState<Record<string, ProtectedMediaGrant[]>>({});
  const [requestCursorsByItem, setRequestCursorsByItem] = useState<Record<string, string | null>>({});
  const [buyerRequestStates, setBuyerRequestStates] = useState<Record<string, string>>({});
  const orderKeyNameRef = useRef('');

  const eligibleMediaKinds = useMemo(() => (options?.levels ?? []).filter((entry) =>
    typeof entry?.mediaKind === 'string' && Array.isArray(entry.allowedLevels) && entry.allowedLevels.length > 0,
  ), [options]);
  const purchaseUsable = (kind: 'paidItem' | 'buyerPass' | 'sellerSponsored') => {
    const status = options?.readiness?.purchases?.[kind];
    if (status) return status.usableToAttempt === true;
    return options?.prices[kind].state === 'configured';
  };
  const currentMediaOptions = eligibleMediaKinds.find((entry) => entry.mediaKind === mediaKind);
  const associationTarget = unitType ? 'unit_type' : project ? 'project' : property ? 'property' : null;
  const associationFields = useMemo(() => (dictionary?.fields ?? []).filter((field) =>
    Boolean(associationTarget) && ['image_media', 'media_list'].includes(field.dataType) && field.editableTargets.includes(associationTarget!) && field.mutationOperations[associationTarget!]?.set === true && !field.systemOwned && !field.transitionManaged && !field.readOnly,
  ), [associationTarget, dictionary]);

  const closeViewer = useCallback(async () => {
    const current = viewerRef.current;
    if (!current) return;
    viewerRef.current = null;
    URL.revokeObjectURL(current.url);
    setViewer(null);
    if (current.viewId) {
      try { await protectedMediaService.completeView(current.item.id, current.viewId, { durationSeconds: Math.max(0, Math.min(86400, Math.floor((Date.now() - current.startedAt) / 1000))) }); }
      catch { /* The viewer is already closed; the server caps any completion time. */ }
    }
  }, []);

  const load = useCallback(async (append = false) => {
    if (authLoading || !resourceId || (sellerMode && (!token || !profileId))) { setItems([]); setLoading(authLoading); return; }
    const requestGeneration = ++generation.current;
    setLoading(true); setError(null);
    const currentCursor = cursorRef.current;
    if (append && currentCursor === null) { setLoading(false); return; }
    try {
      const page = await protectedMediaService.listItems(resourceKind, resourceId, {
        limit: 25, ...(append && currentCursor !== null ? { after: currentCursor } : {}), ...(unitTypeId ? { unitTypeId } : {}),
      }, token && profileId ? profileId : null);
      if (requestGeneration !== generation.current) return;
      setItems(current => append ? [...current, ...page.items] : page.items);
      setCursor(page.nextCursor);
      cursorRef.current = page.nextCursor;
      if (canReviewRequests) {
        const results = await Promise.allSettled(page.items.map(async item => [item.id, await protectedMediaService.listAccessRequests(item.id, { limit: 25 })] as const));
      if (requestGeneration === generation.current) {
        const requests = Object.fromEntries(results.flatMap(result => result.status === 'fulfilled' ? [[result.value[0], result.value[1].items]] : []));
        const cursors = Object.fromEntries(results.flatMap(result => result.status === 'fulfilled' ? [[result.value[0], result.value[1].nextCursor]] : []));
        setRequestsByItem(current => append ? { ...current, ...requests } : requests);
        setRequestCursorsByItem(current => append ? { ...current, ...cursors } : cursors);
      }
      }
    } catch (raw) {
      if (requestGeneration !== generation.current) return;
      setError({ ...inventoryFailure(raw), append });
      if (!append) { setItems([]); setCursor(null); cursorRef.current = null; }
    } finally {
      if (requestGeneration === generation.current) setLoading(false);
    }
  }, [authLoading, canReviewRequests, profileId, token, resourceId, resourceKind, sellerMode, unitTypeId]);

  useEffect(() => {
    let current = true;
    setOptions(null); setOptionsError('');
    void protectedMediaService.getAccessOptions().then(value => {
      if (current) setOptions(value);
    }).catch(raw => {
      if (current) setOptionsError(apiErrorMessage(raw, 'Media access options are unavailable. Try again later.'));
    });
    return () => { current = false; };
  }, [profileId, token]);

  useLayoutEffect(() => {
    cancelActionStepUp();
    setItems([]); setCursor(null); cursorRef.current = null; setRequestsByItem({}); setRequestCursorsByItem({}); setBuyerRequestStates({}); setViewer(null); setOrder(null); setOrderPaymentStatus(''); setOrderAction(null); setOperationKeys({}); orderKeyNameRef.current = ''; setFile(null); setUploadOpen(false); setBusy(false); setError(null);
    viewerRef.current = null;
    void load(false);
    return () => {
      generation.current += 1;
      const current = viewerRef.current;
      if (current) { URL.revokeObjectURL(current.url); if (current.viewId) void protectedMediaService.completeView(current.item.id, current.viewId, { durationSeconds: Math.max(0, Math.floor((Date.now() - current.startedAt) / 1000)) }).catch(() => undefined); }
      viewerRef.current = null;
    };
  }, [cancelActionStepUp, load, profileId]);

  useEffect(() => {
    const available = currentMediaOptions?.allowedLevels ?? [];
    if (accessLevel && !available.includes(accessLevel)) setAccessLevel('');
  }, [accessLevel, currentMediaOptions]);

  const beginUpload = async () => {
    if (!canManageMedia || !options || !file || !currentMediaOptions || !accessLevel || !itemTitle.trim() || !capturedAt || busy) return;
    if (!currentMediaOptions.allowedLevels.includes(accessLevel)) { toast.error('Choose one of the access options available for this media.'); return; }
    setBusy(true);
    try {
      const fields: Record<string, string> = {
        mediaKind,
        title: itemTitle.trim(),
        capturedAt,
        accessLevel,
        ...(freeModels.length ? { freeModels: JSON.stringify(freeModels.filter((model) => model !== 'seller_capture')) } : {}),
        ...(chargeOnRequest && accessLevel === 'On request' ? { chargeOnRequest: 'true' } : {}),
        ...(unitTypeId ? { unitTypeId } : {}),
      };
      const form = new FormData();
      form.append('file', file);
      Object.entries(fields).forEach(([key, value]) => form.append(key, value));
      const uploaded = await protectedMediaService.uploadItem(resourceKind, resourceId, form);
      setUploadOpen(false); setFile(null); setMediaKind(''); setAccessLevel(''); setItemTitle(''); setCapturedAt(''); setFreeModels([]); setChargeOnRequest(false);
      toast.success('Protected media was uploaded. Add it to the listing details before it appears with the property.');
      await load(false);
      setAssociateItemId(uploaded.id);
    } catch (raw) {
      if (raw instanceof ApiRequestError && raw.status === 409) toast.error('The listing changed before the upload finished. Refresh it before trying again.');
      else {
        const stepUpMessage = unexpectedStepUpRequiredMessage(raw, 'Uploading protected media');
        toast.error(stepUpMessage
          ? apiErrorMessage(new Error(stepUpMessage), 'The protected media file could not be uploaded.')
          : apiErrorMessage(raw, 'The protected media file could not be uploaded.'));
      }
    } finally { setBusy(false); }
  };

  const completeAction = async (code: string): Promise<boolean> => {
    const result = await actionStepUp.complete(code);
    if (!result.ok) { toast.error(result.error ?? 'The protected action was not confirmed.'); return false; }
    setBusy(false);
    if ('order' in result.value) {
      const createdOrder = result.value.order;
      setOrder(createdOrder); setOrderPaymentStatus('pending');
      protectedMediaService.persistPendingOrder(createdOrder.id, createdOrder.paymentReference, profileId);
      if (createdOrder.state === 'active') protectedMediaService.clearPendingOrder();
      if (createdOrder.state === 'failed') {
        protectedMediaService.clearPendingOrder();
        setOperationKeys((current) => { const next = { ...current }; if (orderKeyNameRef.current) delete next[orderKeyNameRef.current]; return next; });
      }
      if (createdOrder.checkoutUrl) {
        try { const checkout = new URL(createdOrder.checkoutUrl); if (checkout.protocol === 'https:') window.location.assign(checkout.href); }
        catch { toast.error('We could not open the checkout link safely. Check your order status before trying again.'); }
      }
      toast.info('Your payment request has started. Media access opens after payment is confirmed.');
      await load(false);
    } else if ('state' in result.value && 'downloadsAllowed' in result.value) {
      toast.success(`Access request updated: ${accessRequestStateLabel(result.value.state)}.`); await load(false);
    } else if ('version' in result.value && 'canonicalFields' in result.value) {
      onPropertyUpdated?.(result.value as Property); setAssociateItemId(''); toast.success('The media was added to the listing.');
    } else if ('versionId' in result.value) {
      toast.success('Protected media was updated.'); await load(false);
    }
    return true;
  };

  const requestAccess = async (item: ProtectedMediaItem) => {
    setBusy(true);
    try { const request = await protectedMediaService.requestAccess(item.id); setBuyerRequestStates((current) => ({ ...current, [item.id]: request.state })); toast.success('Access request sent. The seller must review it before access is granted.'); await load(false); }
    catch (raw) { toast.error(apiErrorMessage(raw, 'Access could not be requested.')); }
    finally { setBusy(false); }
  };

  const loadMoreRequests = async (item: ProtectedMediaItem) => {
    const after = requestCursorsByItem[item.id];
    if (!after || busy) return;
    setBusy(true);
    try {
      const page = await protectedMediaService.listAccessRequests(item.id, { limit: 25, after });
      setRequestsByItem((current) => ({ ...current, [item.id]: [...(current[item.id] ?? []), ...page.items] }));
      setRequestCursorsByItem((current) => ({ ...current, [item.id]: page.nextCursor }));
    } catch (raw) { toast.error(apiErrorMessage(raw, 'More access requests could not be loaded.')); }
    finally { setBusy(false); }
  };

  const openItem = async (item: ProtectedMediaItem, download = false) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await protectedMediaService.getContent(item.id, { download });
      if (!download && !['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'video/mp4'].includes(result.contentType)) throw new Error('This validated file type cannot be previewed in this viewer.');
      const next: ActiveViewer = { item, url: URL.createObjectURL(result.blob), contentType: result.contentType, viewId: result.viewId, startedAt: Date.now(), profileId };
      viewerRef.current = next; setViewer(next);
    } catch (raw) { toast.error(apiErrorMessage(raw, 'Protected media is unavailable.')); }
    finally { setBusy(false); }
  };

  const beginOrder = async (item: ProtectedMediaItem | null, kind: 'purchase' | 'sponsor' | 'pass') => {
    if (busy || actionStepUp.busy || actionStepUp.challenge) return;
    if (kind !== 'pass' && !item) return;
    const keyName = `${kind}:${item?.id ?? profileId}`;
    const idempotencyKey = operationKeys[keyName] ?? `protected_${kind}_${crypto.randomUUID()}`;
    orderKeyNameRef.current = keyName;
    setOrderAction(kind);
    setOperationKeys((current) => ({ ...current, [keyName]: idempotencyKey }));
    const path = kind === 'pass' ? '/api/media/buyer-passes/purchase' : `/api/media/items/${encodeURIComponent(item!.id)}/${kind}`;
    const body = { idempotencyKey };
    const started = await actionStepUp.begin({ method: 'POST', path, body, label: kind === 'purchase' ? 'Purchase access to protected media' : kind === 'sponsor' ? 'Sponsor access to this protected media' : 'Purchase a Buyer Pass', execute: (challengeId) => kind === 'pass' ? protectedMediaService.purchaseBuyerPass(body, challengeId) : kind === 'sponsor' ? protectedMediaService.sponsor(item!.id, body, challengeId) : protectedMediaService.purchase(item!.id, body, challengeId) });
    if (!started) toast.error(actionStepUp.error ?? 'We could not start the authenticator check. Please try again.');
  };

  const refreshOrder = async () => {
    if (!order || busy) return;
    setBusy(true);
    try {
      const result = await protectedMediaService.getOrder(order.id);
      setOrder(result.order); setOrderPaymentStatus(result.paymentStatus);
      if (result.order.state === 'active') { protectedMediaService.clearPendingOrder(); toast.success('Your media access is ready.'); await load(false); }
      else if (result.order.state === 'failed') {
        protectedMediaService.clearPendingOrder();
        setOperationKeys((current) => { const next = { ...current }; if (orderKeyNameRef.current) delete next[orderKeyNameRef.current]; return next; });
        toast.error('This order was not completed. You can try again if you still want access.');
      }
    }
    catch (raw) { toast.error(apiErrorMessage(raw, 'Purchase status could not be refreshed.')); }
    finally { setBusy(false); }
  };

  const associate = async () => {
    if (!associationTarget || !associateItemId || !associateField) return;
    const item = items.find((entry) => entry.id === associateItemId);
    const field = associationFields.find((entry) => entry.key === associateField);
    if (!item || !field) return;
    const currentFields = unitType?.canonicalFields ?? project?.canonicalFields ?? property?.canonicalFields;
    const raw = currentFields?.[field.key];
    let value: unknown;
    if (field.dataType === 'image_media') {
      if (raw !== undefined && raw !== null) { toast.error('An image is already attached here. Replace it from the listing details.'); return; }
      value = { assetId: item.id, versionId: item.versionId };
    } else {
      if (!Array.isArray(raw)) { toast.error('The current media details are unavailable. Refresh the property before adding this file.'); return; }
      if (raw.some((entry) => typeof entry === 'object' && entry !== null && 'assetId' in entry && entry.assetId === item.id)) { toast.error('This protected item is already associated with that field.'); return; }
      value = [...raw, { assetId: item.id, versionId: item.versionId }];
    }
    const mutation = [{ field: field.key, operation: 'set' as const, value }];
    const expectedVersion = unitType ? project?.version : project?.version ?? property?.version;
    if (!Number.isInteger(expectedVersion)) { toast.error('We couldn’t check the latest listing or project details. Refresh before associating this file.'); return; }
    const body = unitType
      ? { expectedVersion: expectedVersion!, expectedTypeVersion: unitType.version, canonicalFieldMutations: mutation }
      : { expectedVersion: expectedVersion!, canonicalFieldMutations: mutation };
    const resourceUrl = unitType
      ? `/api/projects/${encodeURIComponent(project!._id)}/unit-types/${encodeURIComponent(unitType.id)}`
      : project
        ? `/api/projects/${encodeURIComponent(project._id)}`
        : `/api/properties/${encodeURIComponent(property!._id)}`;
    const run = async (challengeId?: string) => {
      if (unitType) return projectService.updateUnitType(project!._id, unitType.id, body as { expectedVersion: number; expectedTypeVersion: number; canonicalFieldMutations: Array<{ field: string; operation: string; value?: unknown }> }, challengeId);
      if (project) return projectService.updateProject(project._id, body, challengeId);
      return propertyService.updateProperty(property!._id, body, challengeId);
    };
    setBusy(true);
    try {
      const updated = await run();
      if (unitType && 'unitType' in updated) onUnitTypeUpdated?.(updated.unitType);
      else if (project && 'project' in updated && isProjectDetail(updated.project)) onProjectUpdated?.(updated.project);
      else if ('version' in updated && 'canonicalFields' in updated) onPropertyUpdated?.(updated as Property);
      setAssociateItemId(''); toast.success('Protected media reference associated with the listing.');
    } catch (rawError) {
      if (rawError instanceof ApiRequestError && rawError.code === 'AUTH_STEP_UP_REQUIRED') {
        const started = await actionStepUp.begin({ method: 'PATCH', path: resourceUrl, body, label: 'Associate protected media with this listing', execute: async (challengeId) => {
          const response = await run(challengeId);
          if (unitType && 'unitType' in response) onUnitTypeUpdated?.(response.unitType);
          else if (project && 'project' in response && isProjectDetail(response.project)) onProjectUpdated?.(response.project);
          else if ('version' in response && 'canonicalFields' in response) onPropertyUpdated?.(response as Property);
          return { associated: true };
        } });
        if (!started) setBusy(false);
      } else if (rawError instanceof ApiRequestError && rawError.status === 409) { setBusy(false); toast.error('The listing changed. Refresh it before associating this media.'); }
      else { setBusy(false); toast.error(apiErrorMessage(rawError, 'The media could not be added to the listing.')); }
    }
  };

  const decideRequest = async (item: ProtectedMediaItem, grant: ProtectedMediaGrant, decision: 'approve' | 'decline' | 'revoke') => {
    const body = { decision, expectedVersion: grant.version };
    const path = `/api/media/items/${encodeURIComponent(item.id)}/access-requests/${encodeURIComponent(grant.id)}/decision`;
    const started = await actionStepUp.begin({ method: 'POST', path, body, label: `${pretty(decision)} media access request`, execute: (challengeId, exactBody) => protectedMediaService.decideAccessRequest(item.id, grant.id, exactBody, challengeId) });
    if (!started) toast.error(actionStepUp.error ?? 'We could not start the authenticator check. Please try again.');
  };

  const revokeItem = async (item: ProtectedMediaItem) => {
    const body = { expectedVersion: item.version };
    const started = await actionStepUp.begin({ method: 'POST', path: `/api/media/items/${encodeURIComponent(item.id)}/revoke`, body, label: 'Revoke protected media access', execute: (challengeId, exactBody) => protectedMediaService.revoke(item.id, exactBody, challengeId) });
    if (!started) toast.error(actionStepUp.error ?? 'We could not start the authenticator check. Please try again.');
  };

  return <Card className="space-y-4 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-black">Protected media</h2><p className="mt-1 text-sm text-secondary">{title}. Each file stays private until it is linked to the listing and access is approved.</p></div>{canManageMedia ? <Button type="button" disabled={!options || Boolean(optionsError) || busy} onClick={() => setUploadOpen((current) => !current)}>{uploadOpen ? 'Close upload' : 'Add protected media'}</Button> : null}</div>
    {optionsError ? <p role="status" className="rounded bg-amber-50 p-3 text-sm text-amber-950">Media access options are unavailable: {optionsError}</p> : null}
    {options?.readiness ? <div role="status" className="rounded-lg bg-surface-container-low p-3 text-sm"><p className="font-semibold">Media access availability</p><p className="mt-1 text-xs text-secondary">Access rules: {readinessLabel(options.readiness.policy?.state)} · Payments: {readinessLabel(options.readiness.collection?.state)} · Private files: {privateStorageLabel(options.readiness.privateStorage?.state)}{options.readiness.privateStorage?.provider === 'cloudinary' ? ' · Cloudinary' : ''} · Video viewing: {readinessLabel(options.readiness.videoRenderer?.state)}</p>{options.readiness.privateStorage?.runtimeVerified === false ? <p className="mt-1 text-xs text-secondary">Secure storage is configured, but an actual file operation has not been confirmed yet. You can continue; the result will be checked when you use the feature.</p> : null}{options.readiness.collection?.state === 'configured_unverified' || options.readiness.purchases?.paidItem?.state === 'configured_unverified' ? <p className="mt-1 text-xs text-secondary">Payment must be confirmed before access is available.</p> : null}{options.readiness.privateEnvelope?.state === 'unavailable' || options.readiness.privateStorage?.state === 'unavailable' ? <p className="mt-1 text-xs text-secondary">Protected files are unavailable right now. Please try again later.</p> : null}</div> : null}
    {uploadOpen && canManageMedia && options && eligibleMediaKinds.length === 0 ? <p role="status" className="rounded-lg bg-surface-container-low p-4 text-sm text-secondary">Uploads are unavailable for this media type right now. Please try again after an access option is added.</p> : null}
    {uploadOpen && canManageMedia && eligibleMediaKinds.length > 0 ? <div className="grid gap-3 rounded-lg bg-surface-container-low p-4 sm:grid-cols-2">
      <label className="text-sm font-semibold">Media type<select className="mt-1 block w-full rounded border px-3 py-2" value={mediaKind} onChange={(event) => { setMediaKind(event.target.value); setAccessLevel(''); setFreeModels([]); }}><option value="">Choose a type</option>{eligibleMediaKinds.map((entry) => <option key={entry.mediaKind} value={entry.mediaKind}>{pretty(entry.mediaKind)}</option>)}</select></label>
      <label className="text-sm font-semibold">Access level<select className="mt-1 block w-full rounded border px-3 py-2" value={accessLevel} onChange={(event) => setAccessLevel(event.target.value as ProtectedMediaAccessLevel)} disabled={!currentMediaOptions}><option value="">Choose access</option>{currentMediaOptions?.allowedLevels.map((level) => <option key={level} value={level}>{level}</option>)}</select></label>
      <label className="text-sm font-semibold">Display title<input className="mt-1 block w-full rounded border px-3 py-2" maxLength={160} value={itemTitle} onChange={(event) => setItemTitle(event.target.value)} /></label>
      <label className="text-sm font-semibold">Capture date<input className="mt-1 block w-full rounded border px-3 py-2" type="date" value={capturedAt} onChange={(event) => setCapturedAt(event.target.value)} /></label>
      <label className="text-sm font-semibold sm:col-span-2">Select one file<input className="mt-1 block w-full rounded border px-3 py-2" type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />{file ? <span className="mt-1 block text-xs text-secondary">{file.name} · {Math.ceil(file.size / 1024)} KB. Accepted file types and size limits are checked when you upload.</span> : null}</label>
      {options?.freeModels.filter((model) => model !== 'seller_capture').length && (accessLevel === 'Paid' || accessLevel === 'On request') ? <fieldset className="sm:col-span-2"><legend className="text-sm font-semibold">Optional included access models</legend><div className="mt-2 flex flex-wrap gap-3">{options.freeModels.filter((model) => model !== 'seller_capture').map((model) => <label key={model} className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={freeModels.includes(model)} onChange={(event) => setFreeModels((current) => event.target.checked ? [...current, model] : current.filter((entry) => entry !== model))} />{pretty(model)}</label>)}</div></fieldset> : null}
      {accessLevel === 'On request' ? <label className="inline-flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={chargeOnRequest} onChange={(event) => setChargeOnRequest(event.target.checked)} /><span>Require payment before approving an access request</span></label> : null}
      <div className="sm:col-span-2"><Button type="button" disabled={busy || !file || !mediaKind || !accessLevel || !itemTitle.trim() || !capturedAt} onClick={() => void beginUpload()}>{busy ? 'Uploading protected media…' : 'Upload protected media'}</Button></div>
    </div> : null}
    {error ? <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><p>{error.message}</p>{error.retry ? <Button className="mt-2" type="button" variant="secondary" onClick={() => void load(error.append)}>Retry inventory</Button> : null}</div> : null}
    {sellerMode && !authLoading && (!token || !profileId) ? <p role="status" className="rounded-lg border p-4 text-sm">Sign in and select the workspace that owns this listing to view its protected media.</p> : loading ? <LoadingState label="Loading protected media…" /> : error && !items.length ? null : items.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-secondary">{cursor !== null ? 'No visible items on this page. Load more to continue.' : 'No protected media is available for this resource.'}</p> : <div className="space-y-3">{items.map((item) => {
      const itemRequests = requestsByItem[item.id] ?? [];
      const requestState = buyerRequestStates[item.id];
      const orderPendingForItem = Boolean(order && order.itemId === item.id && ['pending', 'held'].includes(order.state));
      const canView = ['free', 'owner', 'staff', 'active'].includes(item.access.state);
      return <article key={item.id} className="rounded-lg border p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold">{item.title}</h3><p className="text-xs text-secondary">{pretty(item.mediaKind)} · {item.mimeType} · {Math.ceil(item.fileSizeBytes / 1024)} KB · {item.accessLevel}</p><p className="mt-1 text-xs text-secondary">Status: {pretty(item.state)} · Access: {pretty(item.access.state)}</p></div>{canView ? <Button type="button" disabled={busy} onClick={() => void openItem(item)}>{busy ? 'Opening…' : 'View protected file'}</Button> : null}</div>
        {!canView && item.access.state === 'request_available' && isBuyerProfile ? <Button className="mt-3" type="button" variant="secondary" disabled={busy || ['pending', 'approved'].includes(buyerRequestStates[item.id] ?? '')} onClick={() => void requestAccess(item)}>{['pending', 'approved'].includes(buyerRequestStates[item.id] ?? '') ? `Request ${accessRequestStateLabel(buyerRequestStates[item.id]!)}` : 'Request access'}</Button> : null}
        {!canView && item.access.state === 'request_available' && !isBuyerProfile ? <p className="mt-3 text-xs text-secondary">Sign in and select an eligible Buyer profile to request access.</p> : null}
        {!canView && item.access.state === 'purchase_available' && isBuyerProfile ? <><p className="mt-2 text-sm">{priceText(options?.prices.paidItem)}</p><Button className="mt-2" type="button" disabled={busy || actionStepUp.busy || !purchaseUsable('paidItem') || orderPendingForItem} onClick={() => void beginOrder(item, 'purchase')}>{orderPendingForItem ? 'Check the current order' : 'Purchase access'}</Button>{options?.readiness?.purchases?.paidItem?.reasonCodes?.length ? <p role="status" className="text-xs text-secondary">This purchase option is unavailable right now. Please try again later.</p> : null}</> : null}
        {!canView && item.access.state === 'purchase_available' && !isBuyerProfile ? <p className="mt-3 text-xs text-secondary">Sign in and select an eligible Buyer profile to purchase access.</p> : null}
        {requestState ? <p role="status" className="mt-2 text-xs text-secondary">Request status: {accessRequestStateLabel(requestState)}</p> : null}
        {canManageMedia && item.freeModels.includes('seller_sponsored') ? <div className="mt-3 flex flex-wrap gap-2"><p className="w-full text-xs text-secondary">Seller-sponsored price: {priceText(options?.prices.sellerSponsored)}</p><Button type="button" variant="secondary" disabled={busy || !purchaseUsable('sellerSponsored')} onClick={() => void beginOrder(item, 'sponsor')}>Sponsor free access</Button></div> : null}
        {canManageMedia && item.state !== 'revoked' ? <Button className="mt-3" type="button" variant="secondary" disabled={busy || actionStepUp.busy} onClick={() => void revokeItem(item)}>Revoke media access</Button> : null}
        {canReviewRequests && itemRequests.length ? <div className="mt-3 space-y-2 border-t pt-3"><p className="text-sm font-semibold">Access requests</p>{itemRequests.map((request) => <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>{purchaseStatusLabel(request.state)}</span><div className="flex gap-2">{request.state === 'pending' ? <><Button type="button" disabled={busy} onClick={() => void decideRequest(item, request, 'approve')}>Approve</Button><Button type="button" variant="secondary" disabled={busy} onClick={() => void decideRequest(item, request, 'decline')}>Decline</Button></> : request.state === 'approved' ? <Button type="button" variant="secondary" disabled={busy} onClick={() => void decideRequest(item, request, 'revoke')}>Revoke access</Button> : null}</div></div>)}{requestCursorsByItem[item.id] ? <Button type="button" variant="secondary" disabled={busy} onClick={() => void loadMoreRequests(item)}>Load more requests</Button> : null}</div> : null}
        {canManageMedia && associationTarget && associateItemId === item.id ? <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]"><label className="text-xs font-semibold">Associate with listing field<select className="mt-1 block w-full rounded border px-3 py-2" value={associateField} onChange={(event) => setAssociateField(event.target.value)}><option value="">Choose a compatible current field</option>{associationFields.map((field) => <option key={field.key} value={field.key}>{pretty(field.key)}</option>)}</select></label><Button type="button" disabled={!associateField || busy || !Number.isInteger(unitType ? project?.version : project?.version ?? property?.version)} onClick={() => void associate()}>Associate</Button></div> : null}
      </article>;
    })}</div>}
    {cursor !== null ? <Button type="button" variant="secondary" disabled={loading} onClick={() => void load(true)}>Load more</Button> : null}
    {options?.prices.buyerPass.state === 'configured' && purchaseUsable('buyerPass') && !sellerMode ? <div className="border-t pt-3"><p className="text-xs text-secondary">Buyer Pass · {priceText(options.prices.buyerPass)}{options.buyerPassDurationHours ? ` · ${options.buyerPassDurationHours} hours` : ''}</p>{isBuyerProfile ? <Button type="button" variant="secondary" disabled={busy || actionStepUp.busy || Boolean(order && ['pending', 'held'].includes(order.state))} onClick={() => void beginOrder(null, 'pass')}>{orderAction === 'pass' && order && ['pending', 'held'].includes(order.state) ? 'Check the current order' : 'Purchase Buyer Pass'}</Button> : <p className="mt-2 text-xs text-secondary">Sign in and select a Buyer profile to purchase a pass.</p>}</div> : options?.readiness?.purchases?.buyerPass?.state === 'unavailable' && !sellerMode ? <p role="status" className="border-t pt-3 text-xs text-secondary">Buyer Pass is unavailable right now. Please try again later.</p> : null}
    {order ? <div role="status" className="rounded-lg bg-surface-container-low p-3 text-sm"><p>Purchase status: {purchaseStatusLabel(order.state)}{orderPaymentStatus ? ` · Payment ${purchaseStatusLabel(orderPaymentStatus)}` : ''}. Access is available after your purchase is confirmed.</p><Button className="mt-2" type="button" variant="secondary" disabled={busy} onClick={() => void refreshOrder()}>Check purchase status</Button></div> : null}
    {viewer ? <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/90 p-3 sm:p-8" role="dialog" aria-modal="true" aria-label="Protected media viewer"><div className="flex max-h-full w-full max-w-6xl flex-col rounded-xl bg-white p-3"><div className="flex items-center justify-between gap-3"><h3 className="font-bold">{viewer.item.title}</h3><Button type="button" variant="secondary" onClick={() => void closeViewer()}>Close protected viewer</Button></div><div className="mt-3 min-h-0 flex-1 overflow-auto bg-slate-900 p-2">{viewer.contentType === 'application/pdf' ? <iframe title="Protected media PDF" src={`${viewer.url}#toolbar=0&navpanes=0`} className="h-[78vh] w-full bg-white" /> : viewer.contentType.startsWith('image/') ? <img alt={viewer.item.title} src={viewer.url} className="mx-auto max-h-[78vh] max-w-full object-contain" /> : <video controls className="mx-auto max-h-[78vh] max-w-full" src={viewer.url} />}</div></div></div> : null}
    <StepUpDialog challenge={actionStepUp.challenge} busy={actionStepUp.busy} error={actionStepUp.error} onCancel={() => { actionStepUp.cancel(); setBusy(false); }} onSubmit={completeAction} />
  </Card>;
};

export default ProtectedMediaSection;
