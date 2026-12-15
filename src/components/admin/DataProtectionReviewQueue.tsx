import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { dataProtectionService, type DataProtectionExecution, type DataProtectionHistoryPage, type DataProtectionNoticeDecision, type StaffDataProtectionDecision, type StaffDataProtectionRequest } from '../../services/dataProtectionService';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import { confirmAction } from '../../utils/appDialog';
import { privacySetupBlocked, staffPrivacyActions } from '../../utils/dataProtectionActions';
import StepUpDialog from '../auth/StepUpDialog';
import Button from '../ui/Button';

const states = ['submitted', 'under_review', 'queued', 'processing', 'waiting_for_policy', 'completed', 'partially_blocked', 'failed', 'rejected', 'withdrawn'];
const label = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const date = (value?: string | null) => value ? new Date(value).toLocaleString('en-NG') : 'Not set';
const reasons = ['IDENTITY_CHECK_REQUIRED', 'AUTHORITY_CHECK_REQUIRED', 'RETENTION_POLICY_REQUIRED', 'OUTSIDE_SCOPE', 'DUPLICATE_REQUEST'];
const decisionPrompts: Record<StaffDataProtectionDecision['action'], { title: string; message: string; button: string }> = {
  claim: { title: 'Claim this privacy request?', message: 'You will become its assigned reviewer. The request will still need a separate decision.', button: 'Claim request' },
  approve: { title: 'Approve this request for processing?', message: 'Processing may take time. Approval does not mean the requested work is complete.', button: 'Approve request' },
  retry: { title: 'Retry this request?', message: 'The latest request status will be checked before processing starts again.', button: 'Retry processing' },
  reject: { title: 'Decline this request?', message: 'The selected reason will be recorded with your decision.', button: 'Decline request' },
  policy_hold: { title: 'Wait for a policy decision?', message: 'This request will remain on hold until the required policy decision is available.', button: 'Place on hold' },
};
const statusStyle = (state: string) => {
  if (['failed', 'rejected', 'partially_blocked'].includes(state)) return 'bg-error/10 text-error';
  if (['completed', 'approved'].includes(state)) return 'bg-emerald-50 text-emerald-800';
  if (['under_review', 'processing', 'queued'].includes(state)) return 'bg-primary/10 text-primary';
  return 'bg-surface-container-high text-on-surface';
};

type PendingReviewFlow =
  | { kind: 'decision'; action: StaffDataProtectionDecision['action'] | null; phase: 'checking' | 'preparing' | 'submitting' }
  | { kind: 'notice'; phase: 'checking' | 'preparing' | 'submitting' };

const pendingLabel = (phase: PendingReviewFlow['phase']) => {
  if (phase === 'checking') return 'Checking latest status…';
  if (phase === 'preparing') return 'Preparing confirmation…';
  return 'Finishing securely…';
};

const DataProtectionReviewQueue = () => {
  const { id: linkedId } = useParams();
  const { adminAccess } = useAuth();
  const stepUp = useBoundStepUp<StaffDataProtectionRequest>();
  const noticeStepUp = useBoundStepUp<NonNullable<DataProtectionExecution['completionNotice']>>();
  const [filter, setFilter] = useState('submitted');
  const [requests, setRequests] = useState<StaffDataProtectionRequest[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<StaffDataProtectionRequest | null>(null);
  const [history, setHistory] = useState<DataProtectionHistoryPage | null>(null);
  const [execution, setExecution] = useState<DataProtectionExecution | null>(null);
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [noticeDecision, setNoticeDecision] = useState<DataProtectionNoticeDecision['decision']>('not_accepted');
  const [providerReference, setProviderReference] = useState('');
  const [pendingFlow, setPendingFlow] = useState<PendingReviewFlow | null>(null);
  const flowInProgressRef = useRef(false);
  const activeReviewActionRef = useRef<StaffDataProtectionDecision['action'] | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const canRead = Boolean(adminAccess?.effectiveDepartments.includes('compliance_data_protection'));
  const canDecide = canRead && !adminAccess?.readOnly && !adminAccess?.isInternalAudit && Boolean(adminAccess?.capabilities.includes('privacy.manage'));
  const assigned = selected?.assignment?.reviewerIdentityId === adminAccess?.accountId && selected?.assignment?.reviewerProfileId === adminAccess?.profileId;
  const actions = staffPrivacyActions(selected, execution, assigned, canDecide);
  const reviewFlowLocked = Boolean(pendingFlow) || stepUp.busy || noticeStepUp.busy || Boolean(stepUp.challenge || noticeStepUp.challenge);
  const diagnosticContext = useCallback((reviewerAssignmentMatchesActor?: boolean) => ({
    selectedProfileId: adminAccess?.profileId,
    staff: {
      isAdmin: Boolean(adminAccess),
      hasComplianceDataProtection: Boolean(adminAccess?.effectiveDepartments.includes('compliance_data_protection')),
      isInternalAudit: Boolean(adminAccess?.isInternalAudit),
      readOnly: Boolean(adminAccess?.readOnly),
      isExecutive: Boolean(adminAccess?.isExecutive),
      ...(reviewerAssignmentMatchesActor !== undefined ? { reviewerAssignmentMatchesActor } : {}),
    },
  }), [adminAccess]);

  const load = useCallback(async (next?: string) => {
    if (!canRead) return;
    setLoading(true); setError(null);
    try {
      const page = await dataProtectionService.adminList({ limit: 25, state: filter || undefined, cursor: next }, diagnosticContext());
      setRequests((current) => next ? [...current, ...page.requests] : page.requests);
      setCursor(page.nextQueueCursor);
    } catch (raw) { setError(apiErrorMessage(raw, 'The privacy request list could not be loaded.')); }
    finally { setLoading(false); }
  }, [canRead, diagnosticContext, filter]);

  const open = useCallback(async (id: string) => {
    selectedIdRef.current = id;
    setOpening(true); setDetailError(null); setSelected(null); setHistory(null); setExecution(null); setReason('');
    try {
      const request = await dataProtectionService.adminDetail(id, diagnosticContext());
      if (selectedIdRef.current !== id) return;
      setSelected(request);
      const loadedAssigned = request.assignment?.reviewerIdentityId === adminAccess?.accountId && request.assignment?.reviewerProfileId === adminAccess?.profileId;
      const staffContext = diagnosticContext(request.assignment ? loadedAssigned : false);
      const [historyResult, executionResult] = await Promise.allSettled([dataProtectionService.adminHistory(id, undefined, staffContext), dataProtectionService.adminExecution(id, staffContext)]);
      if (selectedIdRef.current !== id) return;
      if (historyResult.status === 'fulfilled') setHistory(historyResult.value);
      if (executionResult.status === 'fulfilled') setExecution(executionResult.value);
      else setDetailError(apiErrorMessage(executionResult.reason, 'The latest progress could not be loaded. Refresh before reviewing.'));
    } catch (raw) { if (selectedIdRef.current === id) setDetailError(apiErrorMessage(raw, 'This privacy request could not be opened.')); }
    finally { if (selectedIdRef.current === id) setOpening(false); }
  }, [adminAccess?.accountId, adminAccess?.profileId, diagnosticContext]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (canRead && linkedId) void open(linkedId); }, [canRead, linkedId, open]);

  const begin = async (action: StaffDataProtectionDecision['action']) => {
    if (!selected || !actions.includes(action) || stepUp.busy || stepUp.challenge || noticeStepUp.busy || noticeStepUp.challenge || flowInProgressRef.current) return;
    if ((action === 'reject' || action === 'policy_hold') && !reason) return;
    const id = selected.id;
    flowInProgressRef.current = true;
    try {
      const prompt = decisionPrompts[action];
      if (!await confirmAction(prompt.message, prompt.button, prompt.title)) return;

      setDetailError(null);
      setPendingFlow({ kind: 'decision', action, phase: 'checking' });
      let current: StaffDataProtectionRequest;
      let currentExecution: DataProtectionExecution;
      [current, currentExecution] = await Promise.all([
        dataProtectionService.adminDetail(id, diagnosticContext(assigned)),
        dataProtectionService.adminExecution(id, diagnosticContext(assigned)),
      ]);
      if (selectedIdRef.current !== id) return;
      setSelected(current); setExecution(currentExecution); setDetailError(null);
      const currentAssigned = current.assignment?.reviewerIdentityId === adminAccess?.accountId && current.assignment?.reviewerProfileId === adminAccess?.profileId;
      if (!staffPrivacyActions(current, currentExecution, currentAssigned, canDecide).includes(action)) {
        setDetailError('This request changed. Review its latest status and available actions.'); return;
      }
      if (action === 'retry' && privacySetupBlocked(currentExecution)) {
        setDetailError('The issue that stopped processing needs to be resolved before trying again.'); return;
      }
      setPendingFlow({ kind: 'decision', action, phase: 'preparing' });
      const body: StaffDataProtectionDecision = action === 'reject' || action === 'policy_hold'
        ? { action, expectedVersion: current.version, reasonCode: reason }
        : { action, expectedVersion: current.version };
      activeReviewActionRef.current = action;
      const challengeReady = await stepUp.begin({ method: 'POST', path: `/api/admin/data-protection-requests/${encodeURIComponent(id)}/decision`, body, label: `${label(action)} privacy request`, diagnosticContext: diagnosticContext(assigned), execute: (challengeId, exactBody) => dataProtectionService.adminDecision(id, exactBody, challengeId, diagnosticContext(assigned)) });
      if (!challengeReady) activeReviewActionRef.current = null;
    } catch (raw) { setDetailError(apiErrorMessage(raw, 'The latest request status could not be checked.')); }
    finally { flowInProgressRef.current = false; setPendingFlow(null); }
  };

  const beginNotice = async () => {
    if (!selected || !assigned || !canDecide || !execution?.completionNotice || !/^[A-Za-z0-9:_-]{4,160}$/.test(providerReference) || stepUp.busy || stepUp.challenge || noticeStepUp.busy || noticeStepUp.challenge || flowInProgressRef.current) return;
    const id = selected.id;
    flowInProgressRef.current = true;
    try {
      if (!await confirmAction('Confirm this result only after checking the delivery provider record.', 'Confirm notice result', 'Reconcile deletion notice?')) return;
      setDetailError(null);
      setPendingFlow({ kind: 'notice', phase: 'checking' });
      const [current, latest] = await Promise.all([dataProtectionService.adminDetail(id, diagnosticContext(true)), dataProtectionService.adminExecution(id, diagnosticContext(true))]);
      if (selectedIdRef.current !== id) return;
      setSelected(current); setExecution(latest);
      if (current.requestType !== 'deletion' || !latest.completionNotice || current.assignment?.reviewerIdentityId !== adminAccess?.accountId || current.assignment?.reviewerProfileId !== adminAccess?.profileId) {
        setDetailError('This request changed. Review its latest status before confirming the notice.');
        return;
      }
      const body: DataProtectionNoticeDecision = { expectedVersion: current.version, decision: noticeDecision, providerReference };
      setPendingFlow({ kind: 'notice', phase: 'preparing' });
      await noticeStepUp.begin({ method: 'POST', path: `/api/admin/data-protection-requests/${encodeURIComponent(id)}/notice/reconcile`, body, label: 'Confirm deletion notice result', diagnosticContext: diagnosticContext(true), execute: (challengeId, exactBody) => dataProtectionService.adminReconcileNotice(id, exactBody, challengeId, diagnosticContext(true)) });
    } catch (raw) { setDetailError(apiErrorMessage(raw, 'The latest notice status could not be checked.')); }
    finally { flowInProgressRef.current = false; setPendingFlow(null); }
  };

  const loadEarlierHistory = async () => {
    if (!selected || !history?.nextCursor) return;
    try {
      const page = await dataProtectionService.adminHistory(selected.id, history.nextCursor, diagnosticContext(assigned));
      if (selectedIdRef.current !== selected.id) return;
      setHistory((current) => current ? { events: [...current.events, ...page.events], nextCursor: page.nextCursor } : page);
    } catch (raw) { setDetailError(apiErrorMessage(raw, 'Earlier request updates could not be loaded.')); }
  };

  const complete = async (code: string) => {
    if (flowInProgressRef.current) return false;
    flowInProgressRef.current = true;
    setPendingFlow({ kind: 'decision', action: activeReviewActionRef.current, phase: 'submitting' });
    try {
      const result = await stepUp.complete(code);
      if (!result.ok) {
        if (!['AUTH_FACTOR_CODE_INVALID', 'AUTH_FACTOR_RATE_LIMITED', 'AUTH_CHALLENGE_RATE_LIMITED'].includes(result.code ?? '')) activeReviewActionRef.current = null;
        if (selected && (result.code?.startsWith('CONFLICT_DATA_PROTECTION_') || result.code === 'PERMISSION_CASE_REVIEWER_REQUIRED' || !result.status)) { void open(selected.id); void load(); }
        return false;
      }
      activeReviewActionRef.current = null;
      await Promise.all([open(result.value.id), load()]);
      if (result.value.state !== 'under_review' && ['failed', 'partially_blocked', 'waiting_for_policy'].includes(selected?.state ?? '')) setDetailError('The request did not reopen for review. Check its latest status before continuing.');
      return true;
    } finally { flowInProgressRef.current = false; setPendingFlow(null); }
  };

  const completeNotice = async (code: string) => {
    if (flowInProgressRef.current) return false;
    flowInProgressRef.current = true;
    setPendingFlow({ kind: 'notice', phase: 'submitting' });
    try {
      const result = await noticeStepUp.complete(code);
      if (!result.ok) { if (selected && (result.status === 409 || !result.status)) await open(selected.id); return false; }
      setProviderReference('');
      if (selected) await open(selected.id);
      return true;
    } finally { flowInProgressRef.current = false; setPendingFlow(null); }
  };

  const stepUpStatus = (kind: PendingReviewFlow['kind']) => {
    if (!pendingFlow || pendingFlow.kind !== kind) return null;
    if (pendingFlow.phase === 'checking') return { title: 'Checking the latest request', message: 'Please wait while we confirm the request is still eligible for this action.' };
    if (pendingFlow.phase === 'preparing') return { title: 'Preparing secure confirmation', message: 'Your request is ready. We are preparing the one-time authenticator confirmation.' };
    return { title: 'Finishing this action securely', message: 'Your code is being checked and the latest request update is being saved.' };
  };

  if (!canRead) return <section className="rounded-2xl border border-outline-variant/20 bg-white p-6 text-sm text-on-surface" role="status">Select an authorized Compliance &amp; Data Protection staff profile to view privacy requests.</section>;

  return <div className="grid items-start gap-5 xl:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.4fr)]">
    <section className="min-w-0 overflow-hidden rounded-2xl border border-outline-variant/20 bg-white shadow-sm" aria-labelledby="privacy-queue-title">
      <div className="border-b border-outline-variant/20 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-primary">Review queue</p>
            <h2 id="privacy-queue-title" className="mt-1 font-headline text-xl font-bold text-on-surface">Requests to review</h2>
          </div>
          <span className="rounded-full bg-surface-container-low px-3 py-1 text-xs font-semibold text-secondary">{requests.length} shown</span>
        </div>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-sm font-semibold text-on-surface" htmlFor="privacy-request-status">Request status
            <select id="privacy-request-status" className="mt-1.5 block w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 font-normal text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30" value={filter} onChange={(event) => { setFilter(event.target.value); setRequests([]); setCursor(null); }}>
              <option value="">All requests</option>{states.map((state) => <option key={state} value={state}>{label(state)}</option>)}
            </select>
          </label>
          <Button type="button" variant="secondary" className="shrink-0" disabled={loading} onClick={() => void load()}><span aria-hidden="true" className="material-symbols-outlined text-lg">refresh</span>Refresh</Button>
        </div>
      </div>
      {error ? <div className="m-5 rounded-xl bg-error/10 p-4 text-sm text-error" role="alert">{error}<button type="button" className="ml-2 font-bold underline" onClick={() => void load()}>Try again</button></div> : null}
      {loading && !requests.length ? <p role="status" className="p-6 text-sm text-secondary">Loading requests…</p> : null}
      {!loading && !requests.length && !error ? <div className="px-6 py-12 text-center"><span aria-hidden="true" className="material-symbols-outlined text-4xl text-primary/50">inbox</span><p className="mt-3 font-semibold">No requests in this view</p><p className="mt-1 text-sm text-secondary">Choose another status to see more requests.</p></div> : null}
      <div className="divide-y divide-outline-variant/15" aria-label="Privacy request queue">
        {requests.map((item) => <button key={item.id} type="button" aria-pressed={selected?.id === item.id} onClick={() => void open(item.id)} className={`group flex w-full flex-col gap-2 border-l-4 px-5 py-4 text-left transition-colors hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:px-6 ${selected?.id === item.id ? 'border-primary bg-primary/5' : 'border-transparent'}`}>
          <span className="flex w-full flex-wrap items-center justify-between gap-2"><span className="font-semibold text-on-surface">{label(item.requestType)} · {label(item.state)}</span><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle(item.state)}`}>{label(item.state)}</span></span>
          <span className="text-xs text-secondary">Submitted {date(item.submittedAt)}</span>
          <span className="flex w-full items-center justify-between gap-2 text-xs text-secondary"><span>{item.queue?.deadlineState === 'unconfigured' ? 'Review date not set' : item.queue?.dueAt ? `Review by ${date(item.queue.dueAt)}` : 'No review date'}</span><span aria-hidden="true" className="material-symbols-outlined text-lg text-primary">chevron_right</span></span>
        </button>)}
      </div>
      {cursor ? <div className="border-t border-outline-variant/20 p-4 text-center"><Button type="button" variant="ghost" disabled={loading} onClick={() => void load(cursor)}>Load more</Button></div> : null}
    </section>

    <section className="min-w-0 overflow-hidden rounded-2xl border border-outline-variant/20 bg-white shadow-sm" aria-label="Selected privacy request">
      <div className="border-b border-outline-variant/20 px-5 py-5 sm:px-7">
        <p className="text-xs font-bold uppercase tracking-widest text-primary">Selected request</p>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-headline text-2xl font-bold text-on-surface">{selected ? label(selected.requestType) : 'Request details'}</h2><p className="mt-1 text-sm text-secondary">Review the request, its latest progress, and available actions.</p></div>{selected ? <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${statusStyle(selected.state)}`}>{label(selected.state)}</span> : null}</div>
      </div>
      {opening ? <p role="status" className="p-7 text-sm text-secondary">Loading request…</p> : null}
      {detailError ? <p role="alert" className="m-6 rounded-xl bg-error/10 p-4 text-sm text-error">{detailError}</p> : null}
      {!selected && !opening && !detailError ? <div className="px-6 py-16 text-center"><span aria-hidden="true" className="material-symbols-outlined text-4xl text-primary/50">fact_check</span><p className="mt-3 font-semibold">Choose a request from the queue</p><p className="mt-1 text-sm text-secondary">Its details and review options will appear here.</p></div> : null}
      {selected ? <div className="divide-y divide-outline-variant/20 text-sm">
        <div className="p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-headline text-lg font-bold">Overview</h3><Button type="button" variant="ghost" className="!px-3 !py-2" onClick={() => void open(selected.id)}><span aria-hidden="true" className="material-symbols-outlined text-lg">refresh</span>Refresh details</Button></div>
          <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2"><div><dt className="text-xs font-semibold uppercase tracking-wide text-secondary">Submitted</dt><dd className="mt-1 font-medium">{date(selected.submittedAt)}</dd></div><div><dt className="text-xs font-semibold uppercase tracking-wide text-secondary">Review by</dt><dd className="mt-1 font-medium">{date(selected.queue?.dueAt)}</dd></div><div><dt className="text-xs font-semibold uppercase tracking-wide text-secondary">Reviewer</dt><dd className="mt-1 font-medium">{selected.assignment ? assigned ? 'Assigned to you' : 'Assigned to another reviewer' : 'Not assigned'}</dd></div><div><dt className="text-xs font-semibold uppercase tracking-wide text-secondary">Included information</dt><dd className="mt-1 font-medium">{selected.scopes?.map(label).join(', ') || 'No details supplied'}</dd></div>{selected.correctionFields?.length ? <div className="sm:col-span-2"><dt className="text-xs font-semibold uppercase tracking-wide text-secondary">Fields to correct</dt><dd className="mt-1 font-medium">{selected.correctionFields.map(label).join(', ')}</dd></div> : null}</dl>
          {assigned && selected.state === 'under_review' && selected.correctionReview ? <div className="mt-5 rounded-xl bg-surface-container-low p-4"><h4 className="font-bold">Requested correction</h4>{selected.correctionReview.fields.map((field) => <p key={field.field} className="mt-2 break-words"><span className="font-semibold">{label(field.field)}:</span> {typeof field.proposedValue === 'string' ? field.proposedValue : 'Review this value in the authorized source record.'}</p>)}</div> : null}
        </div>

        {actions.length ? <div className="bg-surface-container-low/60 p-5 sm:p-7"><h3 className="font-headline text-lg font-bold">Review actions</h3><p className="mt-1 text-sm text-secondary">The latest request status and your access are checked when you continue.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {actions.includes('claim') ? <Button type="button" disabled={reviewFlowLocked} loading={pendingFlow?.kind === 'decision' && pendingFlow.action === 'claim'} loadingLabel={pendingFlow?.kind === 'decision' ? pendingLabel(pendingFlow.phase) : undefined} onClick={() => void begin('claim')}>{selected.state === 'submitted' ? 'Claim request' : 'Claim for review'}</Button> : null}
            {actions.includes('approve') ? <Button type="button" disabled={reviewFlowLocked} loading={pendingFlow?.kind === 'decision' && pendingFlow.action === 'approve'} loadingLabel={pendingFlow?.kind === 'decision' ? pendingLabel(pendingFlow.phase) : undefined} onClick={() => void begin('approve')}>Approve for processing</Button> : null}
            {actions.includes('retry') && !privacySetupBlocked(execution) ? <Button type="button" disabled={reviewFlowLocked} loading={pendingFlow?.kind === 'decision' && pendingFlow.action === 'retry'} loadingLabel={pendingFlow?.kind === 'decision' ? pendingLabel(pendingFlow.phase) : undefined} onClick={() => void begin('retry')}>Retry processing</Button> : null}
          </div>
          {actions.includes('retry') && privacySetupBlocked(execution) ? <p className="mt-2 text-sm text-amber-900">The issue that stopped processing needs to be resolved before trying again.</p> : null}
          {actions.includes('reject') || actions.includes('policy_hold') ? <div className="mt-5 border-t border-outline-variant/20 pt-5"><label className="block font-semibold" htmlFor="privacy-decision-reason">Decision reason</label><select id="privacy-decision-reason" disabled={reviewFlowLocked} className="mt-2 block w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-primary/30" value={reason} onChange={(event) => setReason(event.target.value)}><option value="">Choose a reason</option>{reasons.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select><div className="mt-3 flex flex-wrap gap-2">{actions.includes('reject') ? <Button type="button" variant="secondary" disabled={!reason || reviewFlowLocked} loading={pendingFlow?.kind === 'decision' && pendingFlow.action === 'reject'} loadingLabel={pendingFlow?.kind === 'decision' ? pendingLabel(pendingFlow.phase) : undefined} onClick={() => void begin('reject')}>Decline request</Button> : null}{actions.includes('policy_hold') ? <Button type="button" variant="secondary" disabled={reason !== 'RETENTION_POLICY_REQUIRED' || reviewFlowLocked} loading={pendingFlow?.kind === 'decision' && pendingFlow.action === 'policy_hold'} loadingLabel={pendingFlow?.kind === 'decision' ? pendingLabel(pendingFlow.phase) : undefined} onClick={() => void begin('policy_hold')}>Wait for policy review</Button> : null}</div></div> : null}
          {stepUp.error && !stepUp.challenge && !stepUp.busy ? <p role="alert" className="mt-4 rounded-lg bg-error/10 p-3 text-sm text-error">{stepUp.error}</p> : null}
        </div> : null}

        <div className="p-5 sm:p-7"><h3 className="font-headline text-lg font-bold">Progress and results</h3>{execution ? <div className="mt-4 space-y-4"><div className="flex flex-wrap items-center gap-3"><span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${statusStyle(execution.state)}`}>{label(execution.state)}</span>{execution.completedAt ? <span className="text-xs text-secondary">Completed {date(execution.completedAt)}</span> : null}</div>{execution.job ? <p className="text-secondary">{execution.job.progress.completed} completed · {execution.job.progress.preserved} kept · {execution.job.progress.blocked} need review · {execution.job.progress.processing} in progress</p> : <p className="text-secondary">No processing results yet.</p>}{execution.deletion ? <div className="space-y-2"><p className="font-semibold">Record update summary</p><p className="text-secondary">{execution.deletion.counts.completed} updated · {execution.deletion.counts.preserved} kept · {execution.deletion.counts.held} protected</p>{execution.deletion.outcomes.map((outcome, index) => <div key={`${outcome.recordKind}-${index}`} className="rounded-lg bg-surface-container-low px-4 py-3"><p className="font-semibold">{label(outcome.recordKind)} · {label(outcome.category)}</p><p className="mt-1 text-secondary">{outcome.count} {label(outcome.state)} · {label(outcome.proposedAction)}</p></div>)}</div> : null}{execution.correction?.fields?.length ? <div><p className="font-semibold">Correction results</p><ul className="mt-2 space-y-1 text-secondary">{execution.correction.fields.map((field) => <li key={field.field}>{label(field.field)}: {label(field.state)}</li>)}</ul></div> : null}</div> : <p className="mt-3 text-secondary">No processing results yet.</p>}</div>
        {execution && (execution.job?.lastErrorCode || execution.export?.errorCode || execution.job?.state === 'failed') ? <div className="p-5 sm:p-7"><h3 className="font-headline text-lg font-bold">Processing issue</h3><p className="mt-2 text-secondary">{privacySetupBlocked(execution) ? 'A required setting or storage service needs attention before processing can continue.' : 'Processing stopped. Review the latest result before deciding the next step.'}</p><details className="mt-3 rounded-lg bg-surface-container-low p-3"><summary className="cursor-pointer font-semibold">Staff diagnostic details</summary><dl className="mt-2 space-y-1 text-xs"><div><dt className="inline font-semibold">Job: </dt><dd className="inline">{label(execution.job?.state ?? 'not started')}</dd></div><div><dt className="inline font-semibold">Attempts: </dt><dd className="inline">{execution.job?.attempts ?? 0}</dd></div>{execution.job?.lastErrorCode ? <div><dt className="inline font-semibold">Job code: </dt><dd className="inline font-mono">{execution.job.lastErrorCode}</dd></div> : null}{execution.export?.errorCode ? <div><dt className="inline font-semibold">Export code: </dt><dd className="inline font-mono">{execution.export.errorCode}</dd></div> : null}</dl></details></div> : null}
        {selected.requestType === 'deletion' && execution?.completionNotice ? <div className="p-5 sm:p-7"><h3 className="font-headline text-lg font-bold">Deletion notice</h3><p className="mt-2 text-secondary">Current status: {label(execution.completionNotice.state)}. Confirm the provider result before recording an outcome here.</p>{assigned && canDecide ? <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Provider result<select disabled={reviewFlowLocked} className="mt-1 block w-full rounded-lg border border-outline-variant/30 p-2" value={noticeDecision} onChange={(event) => setNoticeDecision(event.target.value as DataProtectionNoticeDecision['decision'])}><option value="not_accepted">Not accepted</option><option value="accepted">Accepted</option></select></label><label className="text-sm font-semibold">Provider reference<input disabled={reviewFlowLocked} className="mt-1 block w-full rounded-lg border border-outline-variant/30 p-2" value={providerReference} onChange={(event) => setProviderReference(event.target.value)} maxLength={160} pattern="[A-Za-z0-9:_-]{4,160}" /></label><div className="sm:col-span-2"><Button type="button" disabled={!/^[A-Za-z0-9:_-]{4,160}$/.test(providerReference) || reviewFlowLocked} loading={pendingFlow?.kind === 'notice'} loadingLabel={pendingFlow?.kind === 'notice' ? pendingLabel(pendingFlow.phase) : undefined} onClick={() => void beginNotice()}>Confirm notice result</Button></div></div> : null}</div> : null}
        {noticeStepUp.error ? <p role="alert" className="px-5 py-2 text-sm text-error">{noticeStepUp.error}</p> : null}
        <div className="p-5 sm:p-7"><h3 className="font-headline text-lg font-bold">Request history</h3>{history?.events.length ? <ol className="mt-4 space-y-3 border-l-2 border-outline-variant/30 pl-5">{history.events.map((event, index) => <li key={String(event.id ?? index)} className="relative"><span className="absolute -left-[1.65rem] top-1.5 h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" /><p className="font-semibold">{label(String(event.action ?? 'Updated'))}</p><p className="mt-0.5 text-xs text-secondary">{date(typeof event.at === 'string' ? event.at : null)}</p></li>)}</ol> : <p className="mt-3 text-secondary">No updates available.</p>}{history?.nextCursor ? <Button type="button" variant="ghost" className="mt-4 !px-3" onClick={() => void loadEarlierHistory()}>Earlier updates</Button> : null}</div>
      </div> : null}
    </section>
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} status={stepUpStatus('decision')} onCancel={() => { activeReviewActionRef.current = null; stepUp.cancel(); }} onSubmit={complete} />
    {noticeStepUp.challenge || pendingFlow?.kind === 'notice' ? <StepUpDialog challenge={noticeStepUp.challenge} busy={noticeStepUp.busy} error={noticeStepUp.error} status={stepUpStatus('notice')} onCancel={noticeStepUp.cancel} onSubmit={completeNotice} /> : null}
  </div>;
};

export default DataProtectionReviewQueue;
