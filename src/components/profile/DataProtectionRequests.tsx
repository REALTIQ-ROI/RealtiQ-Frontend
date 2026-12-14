import ModalPortal from '../ui/ModalPortal';
import { useEffect, useRef, useState } from 'react';
import { dataProtectionService, type DataProtectionCorrectionField, type DataProtectionExecution, type DataProtectionRequestSummary, type DataProtectionScope } from '../../services/dataProtectionService';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import StepUpDialog from '../auth/StepUpDialog';
import Button from '../ui/Button';
import { applicantCanDownload, applicantCanWithdraw } from '../../utils/dataProtectionActions';

const readable = (value: string) => value.replaceAll('_', ' ');
const historyLabel = (value: unknown) => {
  const labels: Record<string, string> = { submitted: 'Request submitted', claimed: 'Review started', approved: 'Approved for processing', rejected: 'Request declined', withdrawn: 'Request withdrawn', completed: 'Processing completed', failed: 'Processing stopped', retry: 'Processing restarted' };
  return typeof value === 'string' ? labels[value] ?? 'Request updated' : 'Request updated';
};
const requestTypeLabel = (value: string) => ({ access: 'Access my information', correction: 'Correct my information', deletion: 'Delete my information' }[value] ?? 'Privacy request');
const requestStateLabel = (value: string) => ({
  submitted: 'Submitted', under_review: 'Under review', queued: 'Waiting to begin', processing: 'In progress', completed: 'Completed',
  partially_blocked: 'Partly completed', waiting_for_policy: 'Waiting for review', failed: 'Could not be completed', rejected: 'Not approved', withdrawn: 'Withdrawn',
}[value] ?? 'Status updated');
const stateGuidance: Record<string, string> = {
  submitted: 'Submitted for review.',
  under_review: 'A reviewer is assessing the request.',
  queued: 'Your request is waiting to begin. Some records may still be in progress.',
  processing: 'Your request is being processed. Refresh to see updates.',
  completed: 'Processing is complete. Review what was updated or kept.',
  partially_blocked: 'Some records were updated; others were kept or need review. See the summary below.',
  waiting_for_policy: 'This request is waiting for a review before work can continue.',
  failed: 'We could not complete all of the requested work. Review the summary below or contact support.',
  rejected: 'The request was not approved. Review the history or contact support.',
  withdrawn: 'This request was withdrawn.',
};

const ScopedDataProtectionRequests = () => {
  const { activeProfile } = useAuth();
  const createStepUp = useBoundStepUp<DataProtectionRequestSummary>();
  const withdrawStepUp = useBoundStepUp<DataProtectionRequestSummary>();
  const [requests, setRequests] = useState<DataProtectionRequestSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<DataProtectionRequestSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [execution, setExecution] = useState<DataProtectionExecution | null>(null);
  const [executionLoading, setExecutionLoading] = useState(false);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [executionPollTick, setExecutionPollTick] = useState(0);
  const [requestType, setRequestType] = useState<'access' | 'correction' | 'deletion'>('access');
  const [correctionField, setCorrectionField] = useState<DataProtectionCorrectionField>('account_name');
  const [correctionValue, setCorrectionValue] = useState('');
  const [correctionDocumentId, setCorrectionDocumentId] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [confirmDeletion, setConfirmDeletion] = useState(false);
  const selectedId = useRef<string | null>(null);
  const executionPollCount = useRef(0);
  const operationKeyRef = useRef<string | null>(null);
  const scopes: Array<{ value: string; label: string }> = [
    { value: 'account_identity', label: 'Account identity' },
    { value: 'profile_data', label: 'Profile data' },
    { value: 'verification', label: 'Verification records' },
    { value: 'documents', label: 'Documents' },
    { value: 'communications', label: 'Communications' },
    { value: 'transactions', label: 'Transactions' },
    { value: 'listing_operations', label: 'Listing operations' },
  ];
  const permissions = Array.isArray(activeProfile?.permissions) ? activeProfile.permissions : [];
  const isOrganizationProfile = activeProfile?.structure !== 'individual';
  const canCreateRequest = Boolean(activeProfile && activeProfile.kind !== 'staff' && (!isOrganizationProfile || permissions.includes('team.manage')));
  const correctionScope: Record<DataProtectionCorrectionField, DataProtectionScope> = {
    account_name: 'account_identity', account_phone: 'account_identity', profile_name: 'profile_data',
    profile_details: 'profile_data', verification_record: 'verification', document_metadata: 'documents', listing_record: 'listing_operations',
  };
  const canWithdraw = Boolean(selected && applicantCanWithdraw(selected.state));

  const load = async (before?: string) => {
    setLoading(true);
    setError(null);
    try {
      const page = await dataProtectionService.list(before, { selectedProfileId: activeProfile?.id });
      setRequests((current) => before ? [...current, ...page.requests] : page.requests);
      setCursor(page.nextCursor);
    } catch (raw) {
      setError(raw instanceof Error ? raw.message : 'Unable to load data requests.');
      if (!before) {
        setRequests([]);
        setCursor(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const loadHistory = async (id: string, before?: string) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await dataProtectionService.history(id, before, { selectedProfileId: activeProfile?.id });
      if (selectedId.current !== id) return;
      setHistory((current) => before ? [...current, ...result.events] : result.events);
      setHistoryCursor(result.nextCursor);
    } catch (raw) {
      if (selectedId.current === id) setHistoryError(raw instanceof Error ? raw.message : 'Unable to load request history.');
    } finally {
      if (selectedId.current === id) setHistoryLoading(false);
    }
  };

  const loadExecution = async (id: string) => {
    executionPollCount.current = 0;
    setExecutionPollTick((tick) => tick + 1);
    setExecutionLoading(true);
    setExecutionError(null);
    try {
      const result = await dataProtectionService.execution(id, { selectedProfileId: activeProfile?.id });
      if (selectedId.current === id) setExecution(result);
    } catch (raw) {
      if (selectedId.current === id) setExecutionError(raw instanceof Error ? raw.message : 'Unable to load execution outcomes.');
    } finally {
      if (selectedId.current === id) setExecutionLoading(false);
    }
  };

  const executionJobState = execution?.job?.state ?? execution?.state;
  const activeRequestId = selected?.id;
  useEffect(() => {
    if (!activeRequestId || !executionJobState || ['completed', 'partially_blocked', 'failed', 'rejected', 'withdrawn'].includes(selected?.state ?? '') || !['queued', 'processing', 'waiting_for_policy'].includes(executionJobState) || executionPollCount.current >= 12) return;
    const id = activeRequestId;
    const timer = window.setTimeout(() => {
      executionPollCount.current += 1;
      void dataProtectionService.execution(id, { selectedProfileId: activeProfile?.id }).then((result) => { if (selectedId.current === id) { setExecution(result); setExecutionPollTick((tick) => tick + 1); } })
        .catch((raw: unknown) => { if (selectedId.current === id) setExecutionError(raw instanceof Error ? raw.message : 'Unable to refresh execution progress.'); });
    }, Math.min(10000 * 2 ** Math.min(executionPollCount.current, 3), 60000));
    return () => window.clearTimeout(timer);
  }, [activeProfile?.id, activeRequestId, executionJobState, executionPollTick, selected?.state]);

  const open = async (id: string) => {
    selectedId.current = id;
    setError(null);
    setSelected(null);
    setHistory([]);
    setHistoryCursor(null);
    setExecution(null);
    try {
      const result = await dataProtectionService.detail(id, { selectedProfileId: activeProfile?.id });
      if (selectedId.current !== id) return;
      setSelected(result);
      void loadHistory(id);
      void loadExecution(id);
    } catch (raw) {
      if (selectedId.current !== id) return;
      setSelected(null);
      setError(raw instanceof Error ? raw.message : 'Unable to load the request.');
    }
  };

  useEffect(() => {
    if (!loading && !selectedId.current && requests.length) void open(requests[0].id);
  }, [loading, open, requests]);

  const downloadExport = async (id: string) => {
    setDownloading(true);
    setError(null);
    try {
      const blob = await dataProtectionService.downloadExport(id, { selectedProfileId: activeProfile?.id });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'realtiq-data-export';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (raw) {
      setError(raw instanceof Error ? raw.message : 'Unable to download the access export.');
      await loadExecution(id);
    } finally {
      setDownloading(false);
    }
  };

  const beginCreate = async () => {
    const correctionValid = correctionField === 'document_metadata'
      ? Boolean(correctionDocumentId.trim() && correctionValue.trim())
      : Boolean(correctionValue.trim());
    if (!activeProfile || !canCreateRequest || (requestType !== 'correction' && !selectedScopes.length) || (requestType === 'correction' && !correctionValid) || createStepUp.busy || createStepUp.challenge) return;
    if (!Number.isInteger(activeProfile.version) || activeProfile.version < 0) {
      setError('The active profile version is unavailable. Refresh your profile before submitting this request.');
      return;
    }
    const operationKey = operationKeyRef.current ?? (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    operationKeyRef.current = operationKey;
    const common = {
      requestType,
      scopes: requestType === 'correction' ? [correctionScope[correctionField]] : [...new Set(selectedScopes)] as DataProtectionScope[],
      operationKey,
      expectedProfileVersion: activeProfile.version,
    };
    const correctionValueByField: string | Record<string, unknown> = correctionField === 'document_metadata'
      ? { documentId: correctionDocumentId.trim(), title: correctionValue.trim() }
      : correctionValue.trim();
    const payload = requestType === 'correction'
      ? { ...common, correctionFields: [correctionField], corrections: { [correctionField]: correctionValueByField } }
      : common;
    const started = await createStepUp.begin({
      method: 'POST',
      path: '/api/profiles/current/data-protection-requests',
      body: payload,
      label: requestType === 'deletion' ? 'Submit a profile data deletion request' : requestType === 'correction' ? 'Submit a data correction request' : 'Submit a profile data access request',
      execute: (challengeId, exactBody) => dataProtectionService.create(exactBody, challengeId, { selectedProfileId: activeProfile?.id }),
      diagnosticContext: { selectedProfileId: activeProfile?.id },
    });
    if (!started && createStepUp.error) setError(createStepUp.error);
  };

  const completeCreate = async (code: string) => {
    const result = await createStepUp.complete(code);
    if (!result.ok) {
      if (result.code === 'CONFLICT_DATA_PROTECTION_ACTIVE' || result.code === 'CONFLICT_DATA_PROTECTION_VERSION' || !result.status) {
        await load();
        setError('Check your existing privacy requests before starting another one. Your request may already have been received.');
      }
      return false;
    }
    operationKeyRef.current = null;
    setConfirmDeletion(false);
    setSelectedScopes([]);
    setCorrectionValue('');
    setCorrectionDocumentId('');
    setError(null);
    setRequests((current) => [result.value, ...current.filter((request) => request.id !== result.value.id)]);
    await load();
    await open(result.value.id);
    return true;
  };

  const beginWithdraw = async () => {
    if (!selected || !canWithdraw || withdrawStepUp.busy || withdrawStepUp.challenge) return;
    let latest: DataProtectionRequestSummary;
    try {
      latest = await dataProtectionService.detail(selected.id, { selectedProfileId: activeProfile?.id });
      setSelected(latest);
      if (!applicantCanWithdraw(latest.state)) return;
    } catch (raw) { setError(raw instanceof Error ? raw.message : 'The latest request status could not be checked.'); return; }
    const body = { expectedVersion: latest.version };
    await withdrawStepUp.begin({
      method: 'POST',
      path: `/api/profiles/current/data-protection-requests/${encodeURIComponent(latest.id)}/withdraw`,
      body,
      label: 'Withdraw this privacy request',
      execute: (challengeId, exactBody) => dataProtectionService.withdraw(latest.id, exactBody, challengeId, { selectedProfileId: activeProfile?.id }),
      diagnosticContext: { selectedProfileId: activeProfile?.id },
    });
  };

  const completeWithdraw = async (code: string) => {
    const result = await withdrawStepUp.complete(code);
    if (!result.ok) {
      if (selected && (result.code === 'CONFLICT_DATA_PROTECTION_VERSION' || result.code === 'CONFLICT_DATA_PROTECTION_STATE' || !result.status)) await open(selected.id);
      return false;
    }
    setSelected(result.value);
    setRequests((current) => current.map((request) => request.id === result.value.id ? result.value : request));
    await load();
    void loadHistory(result.value.id);
    void loadExecution(result.value.id);
    return true;
  };

  return (
    <section className="rounded-xl border border-outline-variant/10 bg-white p-6">
      <h3 className="text-lg font-bold">Data protection requests</h3>
      <p className="mt-1 text-sm text-secondary">Requests for your selected profile, with a summary of what was updated or kept.</p>
      <div className="mt-4 rounded-lg border border-outline-variant/20 p-4">
        <h4 className="font-bold">Submit a data protection request</h4>
        {!canCreateRequest ? <p role="status" className="mt-2 text-sm text-amber-800">Choose a personal, partner, or organization profile to submit a request. Organization profiles need access to manage their team.</p> : null}
        <p className="mt-1 text-xs text-secondary">Sending a request does not immediately download or delete information. Some information may need to be kept for legal or record-keeping reasons.</p>
        <form className="mt-3 space-y-3" onSubmit={(event) => { event.preventDefault(); if (requestType === 'deletion') setConfirmDeletion(true); else void beginCreate(); }}>
          <label className="block text-sm font-semibold">What would you like to do?<select className="mt-1 block w-full rounded-lg border border-outline-variant/20 p-2" value={requestType} disabled={!canCreateRequest || createStepUp.busy || Boolean(createStepUp.challenge)} onChange={(event) => { setRequestType(event.target.value as 'access' | 'correction' | 'deletion'); operationKeyRef.current = null; }}><option value="access">Get a copy of my information</option><option value="correction">Correct my information</option><option value="deletion">Ask to delete my information</option></select></label>
          {requestType === 'correction' ? <div className="space-y-3 rounded-lg bg-surface-container-low p-3">
            <p className="text-xs text-secondary">This submits a review request; it does not directly change the source record. The reviewer will validate the correction against the current record and policy.</p>
            <label className="block text-sm font-semibold">Correction field<select className="mt-1 block w-full rounded-lg border border-outline-variant/20 p-2" value={correctionField} disabled={!canCreateRequest || createStepUp.busy || Boolean(createStepUp.challenge)} onChange={(event) => { setCorrectionField(event.target.value as DataProtectionCorrectionField); setCorrectionValue(''); setCorrectionDocumentId(''); operationKeyRef.current = null; }}><option value="account_name">Account name</option><option value="account_phone">Account phone</option><option value="profile_name">Profile name</option><option value="document_metadata">Document title</option></select></label>
            {correctionField === 'document_metadata' ? <label className="block text-sm font-semibold">Document reference<input required value={correctionDocumentId} onChange={(event) => { setCorrectionDocumentId(event.target.value); operationKeyRef.current = null; }} disabled={!canCreateRequest || createStepUp.busy || Boolean(createStepUp.challenge)} className="mt-1 block w-full rounded-lg border border-outline-variant/20 p-2 font-normal" /></label> : null}
            <label className="block text-sm font-semibold">{correctionField === 'account_phone' ? 'Correct phone number' : correctionField === 'document_metadata' ? 'Correct document title' : `Correct ${readable(correctionField)}`}<input required type={correctionField === 'account_phone' ? 'tel' : 'text'} inputMode={correctionField === 'account_phone' ? 'tel' : undefined} value={correctionValue} onChange={(event) => { setCorrectionValue(event.target.value); operationKeyRef.current = null; }} disabled={!canCreateRequest || createStepUp.busy || Boolean(createStepUp.challenge)} className="mt-1 block w-full rounded-lg border border-outline-variant/20 p-2 font-normal" /></label>
            {correctionField === 'account_phone' ? <p className="text-xs text-secondary">Enter your international phone number starting with +.</p> : null}
          </div> : <fieldset disabled={!canCreateRequest || createStepUp.busy || Boolean(createStepUp.challenge)}><legend className="text-sm font-semibold">Requested data scopes</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{scopes.map((scope) => <label key={scope.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedScopes.includes(scope.value)} onChange={(event) => { operationKeyRef.current = null; setSelectedScopes((current) => event.target.checked ? [...current, scope.value] : current.filter((item) => item !== scope.value)); }} />{scope.label}</label>)}</div></fieldset>}
          <Button type="submit" disabled={!canCreateRequest || (requestType === 'correction' ? !(correctionField === 'document_metadata' ? correctionDocumentId.trim() && correctionValue.trim() : correctionValue.trim()) : !selectedScopes.length) || createStepUp.busy || Boolean(createStepUp.challenge)} loading={createStepUp.busy} loadingLabel="Starting secure request…">Continue after confirming with your authenticator app</Button>
        </form>
        {createStepUp.error ? <p role="alert" className="mt-2 text-sm text-red-700">{createStepUp.error}</p> : null}
      </div>
      {confirmDeletion ? <ModalPortal><div role="dialog" aria-modal="true" aria-labelledby="privacy-delete-title" className="fixed inset-0 z-[1900] grid place-items-center bg-black/50 p-4"><section className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl"><h4 id="privacy-delete-title" className="text-lg font-bold">Confirm deletion request</h4><p className="mt-2 text-sm text-secondary">This submits a request for staff review. It does not delete data immediately, and records may be preserved or held under retention and legal requirements.</p><div className="mt-4 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setConfirmDeletion(false)}>Go back</Button><Button type="button" disabled={createStepUp.busy || Boolean(createStepUp.challenge)} onClick={() => { setConfirmDeletion(false); void beginCreate(); }}>Continue</Button></div></section></div></ModalPortal> : null}
      <StepUpDialog challenge={createStepUp.challenge} busy={createStepUp.busy} error={createStepUp.error} onCancel={createStepUp.cancel} onSubmit={async (code) => (await completeCreate(code))} />
      <StepUpDialog challenge={withdrawStepUp.challenge} busy={withdrawStepUp.busy} error={withdrawStepUp.error} onCancel={withdrawStepUp.cancel} onSubmit={async (code) => (await completeWithdraw(code))} />
      {error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p> : null}
      {loading && !requests.length ? <p className="mt-4 text-sm text-secondary">Loading requests…</p> : null}
      {!loading && !requests.length && !error ? <p className="mt-4 text-sm text-secondary">No data protection requests yet.</p> : null}
      <div className="mt-4 space-y-2">
        {requests.map((request) => (
          <button key={request.id} type="button" className="w-full rounded-lg bg-surface-container-low p-4 text-left text-sm" onClick={() => void open(request.id)}>
            <span className="font-bold">{requestTypeLabel(request.requestType)} · {requestStateLabel(request.state)}</span>
            <span className="mt-1 block text-xs text-secondary">Submitted {new Date(request.submittedAt).toLocaleDateString('en-NG')}</span>
          </button>
        ))}
      </div>
      {cursor ? <Button type="button" variant="secondary" disabled={loading} onClick={() => void load(cursor)}>{loading ? 'Loading…' : 'Load more'}</Button> : null}
      {selected ? (
        <div className="mt-5 rounded-lg border border-outline-variant/20 p-4 text-sm">
          <p className="font-bold">{requestTypeLabel(selected.requestType)} · {requestStateLabel(selected.state)}</p>
          <p role="status" className="mt-2 rounded-lg bg-surface-container-low p-3 text-secondary">{stateGuidance[selected.state] ?? 'Review the latest status and the results below.'}</p>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-secondary">
            <span>Submitted {new Date(selected.submittedAt).toLocaleString('en-NG')}</span>
            {selected.reviewedAt ? <span>Reviewed {new Date(selected.reviewedAt).toLocaleString('en-NG')}</span> : null}
            <button type="button" className="font-bold text-primary" onClick={() => void open(selected.id)}>Refresh request</button>
          </div>
          <p className="mt-2 text-secondary">Information included: {selected.scopes?.map(readable).join(', ') || 'See request status'}</p>
          {selected.correctionFields?.length ? <p className="mt-1 text-secondary">Details to correct: {selected.correctionFields.map(readable).join(', ')}</p> : null}
          {selected.resultCodes.length ? <p className="mt-2 text-sm text-secondary">Some items need attention. See the record summary below.</p> : null}
          {selected.completedAt ? <p className="mt-2 text-secondary">Last completed {new Date(selected.completedAt).toLocaleDateString('en-NG')}; individual records may have separate outcomes.</p> : null}
          {['partially_blocked', 'waiting_for_policy', 'failed'].includes(selected.state) ? (
            <p role="status" className="mt-2 rounded-lg bg-amber-50 p-3 text-amber-900">Some work may be pending, blocked or preserved under retention and legal-hold rules. Review the results below.</p>
          ) : null}
          {applicantCanDownload(selected.requestType, execution) ? (
            <div className="mt-3">
              <Button type="button" variant="secondary" disabled={downloading} onClick={() => void downloadExport(selected.id)}>
                {downloading ? 'Downloading…' : 'Download access export'}
              </Button>
              <p className="mt-1 text-xs text-secondary">You can download this file only while it is available and has not expired.</p>
            </div>
          ) : null}
          {selected.requestType === 'access' && execution?.export && execution.export.state !== 'ready' ? <p className="mt-2 text-sm text-secondary">Your download is {execution.export.state === 'expired' ? 'no longer available' : 'not ready yet'}. Refresh this request for the latest update.</p> : null}
          {canWithdraw ? <div className="mt-3 rounded-lg border border-outline-variant/20 p-3"><p className="text-xs text-secondary">The latest status will be checked before this request is withdrawn.</p><Button type="button" variant="secondary" className="mt-2" disabled={withdrawStepUp.busy || Boolean(withdrawStepUp.challenge)} onClick={() => void beginWithdraw()}>Withdraw after confirming with your authenticator app</Button>{withdrawStepUp.error ? <p role="alert" className="mt-2 text-xs text-error">{withdrawStepUp.error}</p> : null}</div> : null}
          <div className="mt-4 border-t border-outline-variant/20 pt-4">
            <h4 className="font-bold">Request history</h4>
            {historyError ? <p role="alert" className="mt-2 text-red-700">{historyError}</p> : null}
            {historyLoading && !history.length ? <p className="mt-2 text-secondary">Loading history…</p> : null}
            {!historyLoading && !historyError && !history.length ? <p className="mt-2 text-secondary">No updates are available yet.</p> : null}
            <ol className="mt-2 space-y-2 border-l-2 border-outline-variant/30 pl-4">{history.map((event, index) => <li key={String(event.id ?? index)} className="rounded-lg bg-surface-container-low p-3"><p className="font-semibold">{historyLabel(event.action)}</p>{typeof event.at === 'string' && Number.isFinite(Date.parse(event.at)) ? <time className="mt-1 block text-xs text-secondary" dateTime={event.at}>{new Date(event.at).toLocaleString('en-NG')}</time> : null}</li>)}</ol>
            {historyCursor ? <Button type="button" variant="secondary" disabled={historyLoading} onClick={() => void loadHistory(selected.id, historyCursor)}>{historyLoading ? 'Loading…' : 'Load earlier updates'}</Button> : null}
          </div>
          <div className="mt-4 border-t border-outline-variant/20 pt-4">
            <div className="flex items-center justify-between gap-2"><h4 className="font-bold">Request progress and results</h4><button type="button" className="text-xs font-bold text-primary" disabled={executionLoading} onClick={() => void loadExecution(selected.id)}>Refresh</button></div>
            {executionError ? <p role="alert" className="mt-2 text-red-700">{executionError}</p> : null}
            {executionLoading ? <p className="mt-2 text-secondary">Loading progress…</p> : null}
            {!executionLoading && !executionError ? execution ? <div className="mt-2 space-y-3 rounded-lg bg-surface-container-low p-3">
              <p className="font-bold">{requestStateLabel(execution.state)} · {execution.completedAt ? `Completed ${new Date(execution.completedAt).toLocaleString('en-NG')}` : 'Not completed yet'}</p>
              {execution.job ? <div><p className="font-semibold">Progress: {requestStateLabel(execution.job.state)}</p><p className="mt-1 text-xs text-secondary">{execution.job.progress.discovered} records found · {execution.job.progress.completed} completed · {execution.job.progress.preserved} kept · {execution.job.progress.blocked} need review · {execution.job.progress.processing} in progress</p><p className="mt-1 text-xs text-secondary">Expected by {execution.job.dueAt ? new Date(execution.job.dueAt).toLocaleString('en-NG') : 'not scheduled'} · Completed {execution.job.completedAt ? new Date(execution.job.completedAt).toLocaleString('en-NG') : 'not complete'}</p></div> : <p className="text-xs text-secondary">Progress details are not available yet.</p>}
              {execution.deletion ? <div><h5 className="font-bold">Record update summary</h5><p className="mt-1 text-xs text-secondary">{execution.deletion.counts.discovered} found · {execution.deletion.counts.completed} updated · {execution.deletion.counts.preserved} kept · {execution.deletion.counts.blocked} need review · {execution.deletion.counts.held} protected · {execution.deletion.counts.eligible} eligible · {execution.deletion.counts.processing} in progress</p><div className="mt-2 space-y-2">{execution.deletion.outcomes.map((outcome, index) => <div key={`${outcome.recordKind}:${outcome.category}:${outcome.state}:${index}`} className="rounded bg-white p-3 text-xs"><p className="font-bold capitalize">{readable(outcome.recordKind)} · {readable(outcome.category)} · {readable(outcome.state)} · {outcome.count} records</p><p className="mt-1 text-secondary">Next step: {readable(outcome.proposedAction)}</p></div>)}</div>{!execution.deletion.outcomes.length ? <p className="mt-2 text-xs text-secondary">No record updates are available yet.</p> : null}</div> : null}
              {execution.correction ? <div><h5 className="font-bold">Correction results</h5><p className="mt-1 text-xs text-secondary">{readable(execution.correction.state)}</p>{execution.correction.fields?.map((field) => <p key={field.field} className="mt-1 text-xs text-secondary">{readable(field.field)}: {readable(field.state)}</p>)}</div> : null}
              {execution.export ? <div><p className="font-bold">Access download</p><p className="mt-1 text-xs text-secondary">{execution.export.state === 'ready' ? 'Your download is ready.' : execution.export.state === 'expired' ? 'The download has expired. Refresh for the latest status.' : execution.export.state === 'failed' ? 'The download could not be prepared. A reviewer may need to resolve this.' : 'Your download is being prepared.'}</p></div> : <p className="text-xs text-secondary">No access download is available.</p>}
            </div> : <p className="mt-2 text-secondary">Progress details are not available yet.</p> : null}
            <p className="mt-2 text-xs text-secondary">This summary does not list individual records. Some information may be kept for legal or record-keeping reasons.</p>
            {executionJobState && ['queued', 'processing', 'waiting_for_policy'].includes(executionJobState) && executionPollCount.current >= 12 ? <p className="mt-2 text-xs text-amber-800">Automatic updates have paused. Refresh to check the latest progress.</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
};

const DataProtectionRequests = () => {
  const { activeProfile } = useAuth();
  return <ScopedDataProtectionRequests key={activeProfile?.id ?? 'none'} />;
};

export default DataProtectionRequests;
