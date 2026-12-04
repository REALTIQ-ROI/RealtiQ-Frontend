import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import AdminLayout from '../../../components/layout/AdminLayout';
import Button from '../../../components/ui/Button';
import ErrorState from '../../../components/ui/ErrorState';
import LoadingState from '../../../components/ui/LoadingState';
import ModalPortal from '../../../components/ui/ModalPortal';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import { useAuth } from '../../../contexts/AuthContext';
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { ApiRequestError } from '../../../lib/axios';
import { hasAdminCapability } from '../../../services/adminAccessService';
import {
  dataRetentionSuggestionService,
  type DataRetentionDecision,
  type DataRetentionRecord,
  type DataRetentionSuggestionDetail as DataRetentionDetail,
  type DataRetentionSuggestionSummary,
} from '../../../services/dataRetentionSuggestionService';

const queuePath = '/admin/data-retention-suggestions';
const readable = (value: string) => value.replaceAll(/[_-]+/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase());
const dateText = (value: string | null | undefined) => {
  if (!value) return 'not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'not provided' : new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};
const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

const apiMessage = (raw: unknown, context: 'queue' | 'detail' | 'decision') => {
  if (!(raw instanceof ApiRequestError)) return raw instanceof Error ? raw.message : `Unable to load the retention ${context}.`;
  const request = raw.requestId ? ` Support reference: ${raw.requestId}.` : '';
  if (raw.status === 401) return `Your Admin session expired. Sign in again before continuing.${request}`;
  if (raw.status === 403) return `This retention review is restricted to authorized Compliance & Data Protection staff. Check your active staff profile and access.${request}`;
  if (raw.status === 404) return context === 'detail'
    ? `This retention suggestion is no longer available. Refresh the review queue.${request}`
    : `The requested retention resource is no longer available.${request}`;
  if (raw.status === 409) return `The retention review changed while you were viewing it. The latest details have been loaded. Review them before deciding again.${request}`;
  if (raw.status === 503) return `The retention service is temporarily unavailable. Try again later.${request}`;
  return `${raw.message}${request}`;
};

const reasonText = (reason: unknown): string => {
  if (typeof reason === 'string') return readable(reason);
  const value = asRecord(reason);
  if (!value) return 'No reason was provided.';
  for (const key of ['label', 'title', 'reason', 'code', 'reasonCode']) {
    const candidate = value[key];
    if (typeof candidate === 'string' && candidate.trim()) return readable(candidate.trim());
  }
  return 'No reason was provided.';
};

const displayName = (value: unknown, fallback: string) => {
  const record = asRecord(value);
  const name = record?.displayName ?? record?.name ?? record?.label ?? record?.title;
  const kind = record?.kind ?? record?.profileType ?? record?.type;
  const status = record?.state ?? record?.status;
  return [typeof name === 'string' ? name : typeof kind === 'string' ? readable(kind) : fallback,
    typeof status === 'string' ? readable(status) : null].filter(Boolean).join(' · ');
};

const detailFields = (details: Record<string, unknown> | null) => {
  if (!details) return [];
  const sensitive = /document|evidence|kyc|provider|payload|token|secret|identity|national|email|phone|account|address|content|raw|file|url|name|card|bank|reference/i;
  return Object.entries(details)
    .filter(([key, value]) => !sensitive.test(key) && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'))
    .slice(0, 10);
};

const eventTitle = (event: unknown) => {
  const record = asRecord(event);
  if (!record) return 'Review event';
  for (const key of ['decision', 'action', 'state', 'event', 'type']) {
    if (typeof record[key] === 'string' && record[key]) return readable(record[key] as string);
  }
  return 'Review event';
};

const eventDate = (event: unknown) => {
  const record = asRecord(event);
  for (const key of ['at', 'createdAt', 'reviewedAt', 'decidedAt', 'occurredAt']) {
    if (typeof record?.[key] === 'string') return dateText(record[key] as string);
  }
  return 'Date not provided';
};

const QueueContent = () => {
  const { activeProfile } = useAuth();
  const [suggestions, setSuggestions] = useState<DataRetentionSuggestionSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async (before?: string, append = false) => {
    const currentRequest = ++requestId.current;
    if (append) setLoadingMore(true);
    else { setLoading(true); setError(null); }
    try {
      const result = await dataRetentionSuggestionService.list({ limit: 25, ...(before ? { before } : {}) });
      if (currentRequest !== requestId.current) return;
      setSuggestions((current) => append ? [...current, ...result.suggestions.filter((item) => !current.some((existing) => existing.id === item.id))] : result.suggestions);
      setNextCursor(result.nextCursor);
    } catch (raw) {
      if (currentRequest === requestId.current) setError(apiMessage(raw, 'queue'));
    } finally {
      if (currentRequest === requestId.current) { setLoading(false); setLoadingMore(false); }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [activeProfile?.id, load]);

  return <AdminLayout><main className="mx-auto min-h-screen max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-xs font-bold uppercase tracking-widest text-secondary">Compliance & Data Protection</p><h1 className="mt-2 text-3xl font-black text-primary">Data Retention Reviews</h1><p className="mt-2 max-w-3xl text-sm text-secondary">Review accounts recommended for retention or deletion. Each decision is recorded and confirmed after confirming with your authenticator app.</p></div>
      <Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>{loading ? 'Refreshing…' : 'Refresh queue'}</Button>
    </header>

    <section className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-outline-variant/10 bg-white p-4"><p className="text-xs font-bold uppercase tracking-widest text-secondary">Review cycle</p><p className="mt-2 text-sm">Inactive accounts are suggested after 365 days. Accounts without a recorded sign-in date are monitored for a full period from the start of tracking.</p></div>
      <div className="rounded-xl border border-outline-variant/10 bg-white p-4"><p className="text-xs font-bold uppercase tracking-widest text-secondary">Preserve</p><p className="mt-2 text-sm">A still-inactive preserved account is reviewed again in 30 days. A successful login resolves the suggestion.</p></div>
      <div className="rounded-xl border border-outline-variant/10 bg-white p-4"><p className="text-xs font-bold uppercase tracking-widest text-secondary">Financial records</p><p className="mt-2 text-sm">The 2,555-day financial-record period alone does not suggest deleting an active account. Ledger evidence is retained during approved personal-data redaction.</p></div>
    </section>

    {error ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><p>{error}</p><button type="button" className="mt-2 font-bold underline" onClick={() => void load()}>Try again</button></div> : null}
    {loading && !suggestions.length ? <LoadingState label="Loading account-retention reviews…" /> : null}
    {!loading && !error && suggestions.length === 0 ? <div className="rounded-2xl border border-dashed border-outline-variant/30 bg-white p-10 text-center"><span aria-hidden="true" className="material-symbols-outlined text-4xl text-secondary">task_alt</span><h2 className="mt-2 text-lg font-bold">No reviews are waiting</h2><p className="mt-1 text-sm text-secondary">New account-retention reviews appear here when an account has been inactive long enough.</p></div> : null}

    {suggestions.length ? <div className="overflow-hidden rounded-2xl border border-outline-variant/10 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4"><div><h2 className="font-black">Review queue</h2><p className="text-xs text-secondary">{suggestions.length} review{suggestions.length === 1 ? '' : 's'} loaded</p></div><p className="text-xs text-secondary">Account data is visible only to authorized Compliance staff.</p></div>
      <div className="divide-y divide-outline-variant/10">
        {suggestions.map((item) => <article key={item.id} className="grid gap-4 p-4 sm:p-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_auto] xl:items-center">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate font-black">{item.account.name || 'Account name unavailable'}</h3><span className="rounded-full bg-surface-container-low px-2.5 py-1 text-xs font-bold">{readable(item.state)}</span></div><p className="mt-1 break-all text-sm text-secondary">{item.account.email}</p><p className="mt-1 text-xs text-secondary">Account status: {readable(item.account.accountStatus)}</p></div>
          <div className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-3">
  <div><p className="text-[11px] font-bold uppercase tracking-wide text-secondary">Reason</p><p>{item.reasons.length ? item.reasons.map(reasonText).join(' · ') : 'No reason was provided.'}</p></div>
            <div><p className="text-[11px] font-bold uppercase tracking-wide text-secondary">Tracking started</p><p>{dateText(item.activityAt)}</p></div>
            <div><p className="text-[11px] font-bold uppercase tracking-wide text-secondary">Eligible from</p><p>{dateText(item.eligibleAt)}</p></div>
            <div><p className="text-[11px] font-bold uppercase tracking-wide text-secondary">Profiles</p><p>{item.profileCount}</p></div>
            <div><p className="text-[11px] font-bold uppercase tracking-wide text-secondary">Mature financial records</p><p>{item.maturedFinancialRecordCount}</p></div>
            <div><p className="text-[11px] font-bold uppercase tracking-wide text-secondary">Next review</p><p>{dateText(item.nextReviewAt)}</p></div>
          </div>
          <Link to={`${queuePath}/${encodeURIComponent(item.id)}`} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary hover:brightness-110">Review account <span aria-hidden="true" className="material-symbols-outlined text-lg">arrow_forward</span></Link>
        </article>)}
      </div>
      {nextCursor ? <div className="border-t p-4 text-center"><Button type="button" variant="secondary" loading={loadingMore} loadingLabel="Loading more…" disabled={loadingMore} onClick={() => void load(nextCursor, true)}>Load more reviews</Button></div> : null}
    </div> : null}
  </main></AdminLayout>;
};

const RecordCard = ({ record }: { record: DataRetentionRecord }) => {
  const safeDetails = detailFields(record.details);
  const isFinancial = /financial|ledger|transaction/i.test(`${record.recordKind} ${record.category}`);
  return <article className="rounded-xl border border-outline-variant/10 bg-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="font-black">{readable(record.recordKind || 'Unknown record type')}</h4><p className="mt-1 text-sm text-secondary">{readable(record.category || 'Uncategorized')}</p></div><span className="rounded-full bg-surface-container-low px-2.5 py-1 text-xs font-bold">{readable(record.state || 'State not provided')}</span></div>
    <dl className="mt-4 grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      <div><dt className="text-xs font-bold text-secondary">Proposed action</dt><dd>{readable(record.proposedAction || 'not provided')}</dd></div>
      <div><dt className="text-xs font-bold text-secondary">Reason</dt><dd>{record.reasonCode ? readable(record.reasonCode) : 'not provided'}</dd></div>
      <div><dt className="text-xs font-bold text-secondary">Activity date</dt><dd>{dateText(record.triggerAt)}</dd></div>
      <div><dt className="text-xs font-bold text-secondary">Eligible date</dt><dd>{dateText(record.eligibleAt)}</dd></div>
    </dl>
        {safeDetails.length ? <dl className="mt-4 grid gap-3 border-t pt-3 text-sm sm:grid-cols-2">{safeDetails.map(([key, value]) => <div key={key}><dt className="text-xs font-bold text-secondary">{readable(key)}</dt><dd>{typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}</dd></div>)}</dl> : <p className="mt-4 border-t pt-3 text-xs text-secondary">No additional details are available.</p>}
    {isFinancial ? <p className="mt-4 rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-950">Financial records are kept as required. Personal and payment-service details that can be removed are handled through the approved deletion process, subject to legal holds.</p> : null}
  </article>;
};

const DetailContent = () => {
  const { id = '' } = useParams();
  const { activeProfile, adminAccess, refreshAdminAccess } = useAuth();
  const navigate = useNavigate();
  const canDecide = Boolean(adminAccess && !adminAccess.readOnly && hasAdminCapability(adminAccess, 'privacy.manage'));
  const [detail, setDetail] = useState<DataRetentionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [decisionNotice, setDecisionNotice] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<DataRetentionDecision | null>(null);
  const [recordKindFilter, setRecordKindFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const requestId = useRef(0);
  const stepUp = useBoundStepUp<void>();

  const loadDetail = useCallback(async (before?: string, append = false) => {
    const currentRequest = ++requestId.current;
    if (append) setLoadingMore(true);
    else { setLoading(true); setError(null); }
    try {
      const result = await dataRetentionSuggestionService.detail(id, { limit: 100, ...(before ? { before } : {}) });
      if (currentRequest !== requestId.current) return result;
      setDetail((current) => {
        if (!append || !current) return result;
        const records = [...current.records];
        const seen = new Set(records.map((record) => record.id));
        result.records.forEach((record) => { if (!seen.has(record.id)) records.push(record); });
        return { ...result, records };
      });
      return result;
    } catch (raw) {
      if (currentRequest === requestId.current) setError(apiMessage(raw, 'detail'));
      return null;
    } finally {
      if (currentRequest === requestId.current) { setLoading(false); setLoadingMore(false); }
    }
  }, [id]);

  useEffect(() => {
    setDetail(null);
    setDecisionNotice(null);
    setDecisionError(null);
    void loadDetail();
    return () => { requestId.current += 1; };
  }, [activeProfile?.id, id, loadDetail]);

  const records = useMemo(() => detail?.records ?? [], [detail?.records]);
  const recordKinds = useMemo(() => [...new Set(records.map((record) => record.recordKind).filter(Boolean))].sort(), [records]);
  const categories = useMemo(() => [...new Set(records.map((record) => record.category).filter(Boolean))].sort(), [records]);
  const visibleRecords = records.filter((record) => (recordKindFilter === 'all' || record.recordKind === recordKindFilter) && (categoryFilter === 'all' || record.category === categoryFilter));
  const policyBlockers = detail ? [
    ...(!detail.policy.approved ? ['The retention policy is not approved.'] : []),
    ...(!detail.policy.executionEnabled ? ['Deletion execution is disabled.'] : []),
    ...(!detail.policy.legalHoldEnforcementEnabled ? ['Legal-hold enforcement is disabled.'] : []),
  ] : [];
  const preserveAlreadyResolved = ['preserved', 'queued'].includes(detail?.suggestion.state.toLowerCase() ?? '');

  const refreshAfterDecision = async () => {
    const [detailResult, queueResult] = await Promise.allSettled([
      dataRetentionSuggestionService.detail(id, { limit: 100 }),
      dataRetentionSuggestionService.list({ limit: 25 }),
    ]);
    if (detailResult.status === 'fulfilled') setDetail(detailResult.value);
    else setError(apiMessage(detailResult.reason, 'detail'));
    if (queueResult.status === 'rejected') setDecisionNotice('The decision was submitted, but the queue could not refresh. Use Refresh to check the latest state.');
    return detailResult.status === 'fulfilled';
  };

  const beginDecision = async (decision: DataRetentionDecision) => {
    if (!detail || !canDecide || stepUp.busy || stepUp.challenge) return;
    if (decision === 'delete' && !detail.deleteAllowed) return;
    setPendingDecision(decision);
    setDecisionError(null);
    setDecisionNotice(null);
    const body = { expectedVersion: detail.suggestion.version, decision };
    const started = await stepUp.begin({
      method: 'POST',
      path: `/api/admin/data-retention-suggestions/${encodeURIComponent(id)}/decision`,
      body,
      label: decision === 'delete' ? 'Request account removal after the waiting period' : 'Keep this account for another review',
      execute: (challengeId, exactBody) => dataRetentionSuggestionService.decide(id, exactBody, challengeId),
    });
    if (!started) {
      setDecisionError(stepUp.getError() ?? 'Unable to start the protected retention decision.');
      setPendingDecision(null);
      if (stepUp.errorCode?.startsWith('PERMISSION_')) await refreshAdminAccess(activeProfile?.id ?? '').catch(() => undefined);
    }
  };

  const submitStepUp = async (code: string): Promise<boolean> => {
    const result = await stepUp.complete(code);
    if (!result.ok) {
      setDecisionError(result.error ?? 'The retention decision was not completed.');
      if (result.status === 409 || result.code?.startsWith('CONFLICT_')) {
        setDecisionNotice('The account activity or review details changed. Review the latest information before deciding again.');
        await refreshAfterDecision();
      } else if (result.status === 403 || result.code?.startsWith('PERMISSION_')) {
        await refreshAdminAccess(activeProfile?.id ?? '').catch(() => undefined);
      }
      setPendingDecision(null);
      return false;
    }
    const decision = pendingDecision;
    setPendingDecision(null);
    setDecisionError(null);
    setDecisionNotice('The decision was submitted. The current account and queue have been refreshed.');
    if (decision === 'delete') toast.success('Account removal has been requested. The waiting period will begin.');
    else toast.success('Preserve decision saved. The account may be reviewed again based on recent activity.');
    await refreshAfterDecision();
    return true;
  };

  const account = detail?.account;
  const suggestion = detail?.suggestion;
  const activityAt = account?.lastSuccessfulLoginAt || suggestion?.activityAt;
  const activityLabel = account?.lastSuccessfulLoginAt ? 'Last successful login' : 'Tracking started';

  if (loading && !detail) return <AdminLayout><main className="p-4 sm:p-8"><LoadingState label="Loading account-retention review…" /></main></AdminLayout>;
  if (error && !detail) return <AdminLayout><main className="mx-auto max-w-4xl space-y-4 p-4 sm:p-8"><Link to={queuePath} className="text-sm font-bold text-primary underline">← Back to review queue</Link><ErrorState message={error} onRetry={() => void loadDetail()} /></main></AdminLayout>;
  if (!detail || !account || !suggestion) return <AdminLayout><main className="mx-auto max-w-4xl space-y-4 p-4 sm:p-8"><Link to={queuePath} className="text-sm font-bold text-primary underline">← Back to review queue</Link><p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm">This retention suggestion is no longer available. Refresh the review queue.</p><Button type="button" variant="secondary" onClick={() => void navigate(queuePath)}>Return to queue</Button></main></AdminLayout>;

  return <AdminLayout><main className="mx-auto min-h-screen max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><Link to={queuePath} className="inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline"><span aria-hidden="true">←</span> Data Retention Reviews</Link><p className="mt-4 text-xs font-bold uppercase tracking-widest text-secondary">Account-retention review · cycle {suggestion.cycle}</p><h1 className="mt-2 text-3xl font-black text-primary">{account.name || 'Account review'}</h1><p className="mt-1 break-all text-sm text-secondary">{account.email}</p></div><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-surface-container-low px-3 py-1.5 text-sm font-bold">{readable(suggestion.state)}</span><Button type="button" variant="secondary" disabled={loading} onClick={() => void loadDetail()}>{loading ? 'Refreshing…' : 'Refresh review'}</Button></div></header>

    {error ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><p>{error}</p><button type="button" className="mt-2 font-bold underline" onClick={() => void loadDetail()}>Reload review</button></div> : null}
    {decisionNotice ? <p role="status" className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">{decisionNotice}</p> : null}
    {decisionError ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">{decisionError}</p> : null}

    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.7fr)]">
      <section className="rounded-2xl border border-outline-variant/10 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-secondary">Account summary</p><h2 className="mt-1 text-xl font-black">{account.name || 'Name not provided'}</h2><p className="mt-1 break-all text-sm text-secondary">{account.email || 'Email not provided'}</p></div><span className="rounded-full bg-surface-container-low px-3 py-1.5 text-xs font-bold">{readable(account.accountStatus || 'Status not provided')}</span></div>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3"><div><dt className="font-bold text-secondary">{activityLabel}</dt><dd>{dateText(activityAt)}</dd></div><div><dt className="font-bold text-secondary">Eligible from</dt><dd>{dateText(suggestion.eligibleAt)}</dd></div><div><dt className="font-bold text-secondary">Next review</dt><dd>{dateText(suggestion.nextReviewAt)}</dd></div><div><dt className="font-bold text-secondary">Review status</dt><dd>{readable(suggestion.state)}</dd></div><div><dt className="font-bold text-secondary">Financial records eligible for review</dt><dd>{suggestion.maturedFinancialRecordCount}</dd></div><div><dt className="font-bold text-secondary">Last reviewed</dt><dd>{dateText(suggestion.reviewedAt)}</dd></div></dl>
        {suggestion.reasons.length ? <div className="mt-5"><h3 className="text-sm font-black">Why this account was suggested</h3><ul className="mt-2 space-y-2">{suggestion.reasons.map((reason, index) => <li key={`${reasonText(reason)}-${index}`} className="rounded-lg bg-surface-container-low p-3 text-sm">{reasonText(reason)}</li>)}</ul></div> : null}
        {suggestion.maturedFinancialRecordCount > 0 ? <p className="mt-5 rounded-xl border border-outline-variant/20 bg-surface-container-low p-4 text-sm leading-6"><strong>Financial records:</strong> Required financial records will be kept. Personal details connected to them may be removed only through the approved account removal process. Legal holds and record-specific rules still apply. This period alone does not mean an active account should be removed.</p> : null}
      </section>

      <div className="space-y-5">
        <section className="rounded-2xl border border-outline-variant/10 bg-white p-5"><h2 className="text-lg font-black">Retention policy status</h2><p className="mt-1 text-xs text-secondary">Current policy</p><dl className="mt-4 space-y-3 text-sm"><div className="flex items-center justify-between gap-3"><dt>Policy approved</dt><dd className={detail.policy.approved ? 'font-bold text-green-800' : 'font-bold text-amber-800'}>{detail.policy.approved ? 'Yes' : 'No'}</dd></div><div className="flex items-center justify-between gap-3"><dt>Deletion execution enabled</dt><dd className={detail.policy.executionEnabled ? 'font-bold text-green-800' : 'font-bold text-amber-800'}>{detail.policy.executionEnabled ? 'Yes' : 'No'}</dd></div><div className="flex items-center justify-between gap-3"><dt>Legal-hold enforcement enabled</dt><dd className={detail.policy.legalHoldEnforcementEnabled ? 'font-bold text-green-800' : 'font-bold text-amber-800'}>{detail.policy.legalHoldEnforcementEnabled ? 'Yes' : 'No'}</dd></div></dl></section>
        <section className="rounded-2xl border border-outline-variant/10 bg-white p-5"><h2 className="text-lg font-black">Profiles</h2>{detail.profiles.length ? <ul className="mt-3 space-y-2">{detail.profiles.map((profile, index) => <li key={index} className="rounded-lg bg-surface-container-low p-3 text-sm">{displayName(profile, `Profile ${index + 1}`)}</li>)}</ul> : <p className="mt-2 text-sm text-secondary">No profile details are available.</p>}</section>
        <section className="rounded-2xl border border-outline-variant/10 bg-white p-5"><h2 className="text-lg font-black">Related account removal requests</h2>{detail.deletionRequests.length ? <ul className="mt-3 space-y-2">{detail.deletionRequests.map((request, index) => <li key={index} className="rounded-lg bg-surface-container-low p-3 text-sm"><p className="font-bold">Account removal request</p>{(() => { const record = asRecord(request); const state = record?.state ?? record?.status; const submittedAt = record?.submittedAt ?? record?.createdAt; return <p className="mt-1 text-xs text-secondary">{typeof state === 'string' ? readable(state) : 'Status unavailable'}{typeof submittedAt === 'string' ? ` · Submitted ${dateText(submittedAt)}` : ''}</p>; })()}</li>)}</ul> : <p className="mt-2 text-sm text-secondary">No related account removal requests were found.</p>}</section>
      </div>
    </div>

    <section className="space-y-4 rounded-2xl border border-outline-variant/10 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-black">Record inventory</h2><p className="mt-1 text-sm text-secondary">Review proposed actions, states and eligibility dates. Private documents, KYC evidence, and payment-service details are not shown here.</p></div><span className="rounded-full bg-surface-container-low px-3 py-1 text-xs font-bold">{records.length} records loaded</span></div>
      {detail.inventoryErrorCode ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Some inventory details could not be loaded. Refresh this review to request the current inventory.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold">Filter by record type<select aria-label="Filter by record type" value={recordKindFilter} onChange={(event) => setRecordKindFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-outline-variant/20 bg-white p-2 text-sm font-normal"><option value="all">All record types</option>{recordKinds.map((kind) => <option value={kind} key={kind}>{readable(kind)}</option>)}</select></label><label className="text-xs font-bold">Filter by category<select aria-label="Filter by category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-outline-variant/20 bg-white p-2 text-sm font-normal"><option value="all">All categories</option>{categories.map((category) => <option value={category} key={category}>{readable(category)}</option>)}</select></label></div>
      {visibleRecords.length ? <div className="grid gap-3">{visibleRecords.map((record) => <RecordCard key={record.id} record={record} />)}</div> : <p className="rounded-lg bg-surface-container-low p-4 text-sm text-secondary">{records.length ? 'No records match these filters.' : 'There are no records to review.'}</p>}
      {detail.nextCursor ? <div className="text-center"><Button type="button" variant="secondary" loading={loadingMore} loadingLabel="Loading records…" disabled={loadingMore} onClick={() => void loadDetail(detail.nextCursor ?? undefined, true)}>Load more records</Button></div> : null}
    </section>

    <section className="grid gap-5 lg:grid-cols-2">
      <section className="rounded-2xl border border-outline-variant/10 bg-white p-5"><h2 className="text-lg font-black">Review history</h2>{detail.history.length ? <ol className="mt-4 space-y-3">{detail.history.map((event, index) => <li key={index} className="border-l-2 border-primary/20 pl-4"><p className="font-bold">{eventTitle(event)}</p><p className="text-xs text-secondary">{eventDate(event)}</p></li>)}</ol> : <p className="mt-2 text-sm text-secondary">No review history is available.</p>}</section>
      <section className="space-y-4 rounded-2xl border border-outline-variant/10 bg-white p-5"><div><h2 className="text-lg font-black">Decision</h2><p className="mt-1 text-sm text-secondary">Preserving schedules another review in 30 days if the account remains inactive. Deleting queues the existing workflow; it does not delete the account immediately.</p></div>
        {!canDecide ? <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm text-secondary">This staff profile is read-only or does not have privacy management authority. Decisions are unavailable.</p> : <>
          <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={preserveAlreadyResolved || stepUp.busy || Boolean(stepUp.challenge)} loading={stepUp.busy && pendingDecision === 'preserve'} onClick={() => void beginDecision('preserve')}>Preserve for now</Button><Button type="button" disabled={!detail.deleteAllowed || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => setDeleteConfirmationOpen(true)}>Delete account</Button></div>
          {preserveAlreadyResolved ? <p role="status" className="text-xs text-secondary">This suggestion has already been preserved or queued. Refresh to view its current cycle.</p> : null}
          {!detail.deleteAllowed ? <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950"><p className="font-bold">Deletion is unavailable under the current retention rules.</p>{policyBlockers.length ? <ul className="mt-1 list-disc pl-5">{policyBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul> : <p className="mt-1">Deletion is not available for this review right now. Refresh to see the latest status.</p>}</div> : <p className="text-xs text-secondary">Before deletion is scheduled, we check the current rules, account activity, legal holds and review details.</p>}
        </>}
      </section>
    </section>

    {deleteConfirmationOpen ? <ModalPortal><div className="fixed inset-0 z-[1900] flex items-center justify-center bg-black/65 p-4" role="presentation" onClick={() => setDeleteConfirmationOpen(false)}><section role="alertdialog" aria-modal="true" aria-labelledby="retention-delete-title" aria-describedby="retention-delete-description" className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}><div><p className="text-xs font-bold uppercase tracking-widest text-amber-800">Confirm account removal</p><h2 id="retention-delete-title" className="mt-2 text-2xl font-black">Start the account removal process?</h2><p id="retention-delete-description" className="mt-3 text-sm leading-6 text-secondary">The account will not be removed immediately. A waiting period will begin. Legal holds and record-specific rules still apply; some financial records may be kept while eligible personal details are removed.</p></div><div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setDeleteConfirmationOpen(false)}>Cancel</Button><Button type="button" disabled={!detail.deleteAllowed} onClick={() => { setDeleteConfirmationOpen(false); void beginDecision('delete'); }}>Continue</Button></div></section></div></ModalPortal> : null}
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={() => { stepUp.cancel(); setPendingDecision(null); }} onSubmit={submitStepUp} />
  </main></AdminLayout>;
};

const DataRetentionSuggestions = () => {
  const { activeProfile } = useAuth();
  const { id } = useParams();
  return id
    ? <DetailContent key={`${activeProfile?.id ?? 'none'}:${id}`} />
    : <QueueContent key={activeProfile?.id ?? 'none'} />;
};

export default DataRetentionSuggestions;
