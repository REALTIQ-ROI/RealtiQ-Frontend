import { useEffect, useRef, useState } from 'react';
import Button from '../ui/Button';
import StepUpDialog from '../auth/StepUpDialog';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { ApiRequestError } from '../../lib/axios';
import { adminIdentityCheckService, type IdentityCheckReveal, type KycReadiness, type StaffIdentityCheck } from '../../services/adminIdentityCheckService';
import type { IdentityCheckKind } from '../../services/identityCheckService';

export default function AdminIdentityChecks() {
  const { activeProfile, token, adminAccess } = useAuth();
  const profileScope = `${activeProfile?.id ?? ''}:${token ?? ''}`;
  const canRead = Boolean(adminAccess && adminAccess.profileId === activeProfile?.id && adminAccess.effectiveDepartments.some((d) => d === 'technical' || d === 'compliance_data_protection'));
  const canInvestigate = Boolean(adminAccess && adminAccess.profileId === activeProfile?.id && !adminAccess.readOnly && adminAccess.effectiveDepartments.includes('compliance_data_protection'));
  const [readiness, setReadiness] = useState<KycReadiness | null>(null);
  const [unresolved, setUnresolved] = useState<StaffIdentityCheck[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [matches, setMatches] = useState<StaffIdentityCheck[]>([]);
  const [lookupComplete, setLookupComplete] = useState(false);
  const [reveal, setReveal] = useState<IdentityCheckReveal | null>(null);
  const [kind, setKind] = useState<IdentityCheckKind>('bvn');
  const [number, setNumber] = useState('');
  const [reason, setReason] = useState('');
  const [statusLoading, setStatusLoading] = useState(false);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueLoaded, setQueueLoaded] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const statusRequestId = useRef(0);
  const queueRequestId = useRef(0);
  const stepUp = useBoundStepUp<StaffIdentityCheck | StaffIdentityCheck[] | IdentityCheckReveal>();

  const readError = (raw: unknown, subject: string) => {
    if (raw instanceof ApiRequestError) {
      if (raw.status === 401) return 'Your sign-in has expired. Sign in again to continue.';
      if (raw.status === 403) return 'Your selected staff profile does not have access to this information.';
      if (raw.status === 404) return `${subject} is not available right now.`;
      if (raw.status === 503) return `${subject} is temporarily unavailable. Try again shortly.`;
      if (raw.status && raw.status >= 500) return `${subject} could not be loaded because the service is having a problem. Try again shortly.`;
      if (!raw.status) return `We could not connect to load ${subject.toLowerCase()}. Check your connection and try again.`;
    }
    return `${subject} could not be loaded. Try again shortly.`;
  };

  const loadReadiness = async () => {
    const current = ++statusRequestId.current;
    setStatusLoading(true); setStatusError(null);
    try {
      const status = await adminIdentityCheckService.readiness();
      if (current !== statusRequestId.current) return;
      setReadiness(status);
    } catch (raw) {
      if (current === statusRequestId.current) setStatusError(readError(raw, 'Identity check availability'));
    } finally {
      if (current === statusRequestId.current) setStatusLoading(false);
    }
  };

  const loadQueue = async (before?: string) => {
    if (!canInvestigate) return;
    const current = ++queueRequestId.current;
    setQueueLoading(true); setQueueError(null);
    try {
      const page = await adminIdentityCheckService.unresolved(before);
      if (current !== queueRequestId.current) return;
      setUnresolved((old) => before ? [...old, ...page.checks] : page.checks);
      setCursor(page.nextCursor);
      setQueueLoaded(true);
    } catch (raw) {
      if (current === queueRequestId.current) setQueueError(readError(raw, 'Unresolved identity checks'));
    } finally {
      if (current === queueRequestId.current) setQueueLoading(false);
    }
  };
  useEffect(() => {
    statusRequestId.current += 1;
    queueRequestId.current += 1;
    setReadiness(null); setUnresolved([]); setCursor(null); setQueueLoaded(false); setMatches([]); setLookupComplete(false); setReveal(null); setNumber(''); setReason(''); setStatusError(null); setQueueError(null); setActionError(null);
    stepUp.cancel();
    if (canRead) void loadReadiness();
    if (canInvestigate) void loadQueue();
    return () => { statusRequestId.current += 1; queueRequestId.current += 1; };
    // Clear sensitive investigation data whenever the selected profile or session changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileScope, canRead, canInvestigate]);

  const beginLookup = async () => {
    if (!/^\d{11}$/.test(number)) { setActionError('Enter an 11-digit number.'); return; }
    setReveal(null); setMatches([]); setLookupComplete(false); setActionError(null);
    const body = { kind, number };
    await stepUp.begin({ method: 'POST', path: '/api/admin/identity-checks/lookup', body, label: 'Search an identity check for an authorized investigation',
      execute: (challengeId, exactBody) => adminIdentityCheckService.lookup(exactBody, challengeId) });
  };
  const beginDecision = async (id: string, action: 'reveal' | 'close-unknown') => {
    if (reason.trim().length < 10 || reason.trim().length > 500) { setActionError('Enter a reason of 10 to 500 characters.'); return; }
    const body = { reason: reason.trim() };
    const path = `/api/admin/identity-checks/${encodeURIComponent(id)}/${action}`;
    setActionError(null); setReveal(null);
    await stepUp.begin({ method: 'POST', path, body, label: action === 'reveal' ? 'View protected identity details' : 'Close an unresolved check',
      execute: (challengeId, exactBody) => action === 'reveal'
        ? adminIdentityCheckService.reveal(id, exactBody, challengeId)
        : adminIdentityCheckService.closeUnknown(id, exactBody, challengeId) });
  };
  const complete = async (code: string) => {
    const result = await stepUp.complete(code);
    if (!result.ok) return false;
    if (Array.isArray(result.value)) { setMatches(result.value); setLookupComplete(true); setNumber(''); }
    else if ('details' in result.value) { setReveal(result.value); setReason(''); }
    else { setReason(''); void loadQueue(); }
    return true;
  };
  if (!canRead) return <section role="status" className="rounded-2xl border border-outline-variant/15 bg-white p-5 text-sm text-secondary">This staff profile cannot view identity check support. Switch to an authorized staff profile to continue.</section>;
  return <section className="rounded-2xl border border-outline-variant/15 bg-white p-5 shadow-sm md:p-6" aria-label="Electronic identity check administration">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-extrabold">Electronic identity checks</h2><p className="mt-1 text-sm text-secondary">View service status and resolve checks that need investigation.</p></div><Button type="button" variant="secondary" disabled={statusLoading} onClick={() => void loadReadiness()}>{statusLoading ? 'Refreshing…' : statusError ? 'Try again' : 'Refresh status'}</Button></div>
    <p className="mt-3 text-sm">{statusLoading && !readiness ? 'Checking availability…' : readiness ? readiness.state === 'sandbox_simulation' ? 'Test mode is on. BVN and NIN results are simulated and do not check government records.' : readiness.state === 'live_configured' ? 'Live checks are configured. A successful check can confirm a person’s BVN or NIN details for their KYC application. A separate review is still required to approve the profile.' : 'Identity checks are temporarily unavailable.' : 'Availability has not been checked.'}</p>
    {statusError ? <div role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{statusError}</div> : null}
    {stepUp.error || actionError ? <p role="alert" className="mt-3 text-sm text-error">{actionError ?? stepUp.error}</p> : null}
    {canInvestigate ? <>
      <div className="mt-5 border-t border-outline-variant/15 pt-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-bold">Checks needing investigation</h3><p className="mt-1 text-sm text-secondary">These are checks whose result could not be confirmed automatically.</p></div><Button type="button" variant="secondary" disabled={queueLoading} onClick={() => void loadQueue()}>{queueLoading ? 'Loading…' : queueError ? 'Try again' : 'Refresh list'}</Button></div><div className="mt-2 space-y-2">{unresolved.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low p-3 text-sm"><span>{item.kind.toUpperCase()} · Submitted {new Date(item.submittedAt).toLocaleString('en-NG')} · Needs review</span><Button type="button" variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginDecision(item.id, 'close-unknown')}>Close after investigation</Button></div>)}{queueError ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{queueError}</p> : null}{queueLoading && !unresolved.length ? <p role="status" className="text-sm text-secondary">Loading checks needing investigation…</p> : null}{queueLoaded && !unresolved.length && !queueLoading ? <p className="text-sm text-secondary">No unresolved checks are currently listed.</p> : null}</div>{cursor ? <Button type="button" variant="secondary" className="mt-3" disabled={queueLoading} onClick={() => void loadQueue(cursor)}>Load more</Button> : null}</div>
      <div className="mt-5 border-t border-outline-variant/15 pt-4"><h3 className="font-bold">Find an existing check for an investigation</h3><p className="mt-1 text-sm text-secondary">This searches saved checks linked to the number. It does not start a new BVN or NIN check or verify the number. Use it only for an authorized investigation.</p><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Type<select value={kind} onChange={(event) => { setKind(event.target.value as IdentityCheckKind); setMatches([]); setLookupComplete(false); setReveal(null); }} className="mt-1 block w-full rounded-lg border p-2 font-normal"><option value="bvn">BVN</option><option value="nin">NIN</option></select></label><label className="text-sm font-semibold">Identity number<input inputMode="numeric" autoComplete="off" maxLength={11} value={number} onChange={(event) => { setNumber(event.target.value.replace(/\D/g, '').slice(0, 11)); setMatches([]); setLookupComplete(false); setReveal(null); }} className="mt-1 block w-full rounded-lg border p-2 font-normal" /></label></div><Button type="button" className="mt-3" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginLookup()}>{stepUp.busy ? 'Searching…' : 'Search saved checks'}</Button></div>
      {(matches.length || unresolved.length) ? <label className="mt-5 block text-sm font-semibold">Investigation reason<input maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 block w-full rounded-lg border p-2 font-normal" placeholder="Describe the documented investigation" /></label> : null}
      {lookupComplete ? <p role="status" className="mt-4 rounded-lg border border-outline-variant/20 bg-surface-container-low p-3 text-sm">{matches.length ? `Search complete. ${matches.length} saved ${matches.length === 1 ? 'check matches' : 'checks match'} this number. This result only finds saved checks. It does not run or pass a new identity check.` : 'Search complete. No saved identity checks matched the number you entered. This result does not mean the BVN or NIN is invalid.'}</p> : null}
      {matches.length ? <div className="mt-4 space-y-2"><h3 className="font-bold">Matching saved checks</h3>{matches.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low p-3 text-sm"><span>{item.kind.toUpperCase()} · {item.state.replaceAll('_', ' ')} · {new Date(item.submittedAt).toLocaleString('en-NG')}</span><Button type="button" variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void beginDecision(item.id, 'reveal')}>View protected details</Button></div>)}</div> : null}
      {reveal ? <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm"><div className="flex justify-between gap-2"><h3 className="font-bold">Protected investigation details</h3><Button type="button" variant="secondary" onClick={() => setReveal(null)}>Close details</Button></div><p className="mt-2">Number {reveal.details.number}</p><p>Submitted name {reveal.details.submitted.name}</p><p>Submitted phone {reveal.details.submitted.mobileNo}</p><p>Date of birth {reveal.details.submitted.dateOfBirth ?? 'Not provided'}</p><details className="mt-2"><summary className="cursor-pointer">Provider details</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap">{JSON.stringify(reveal.details.providerDetails, null, 2)}</pre></details></div> : null}
    </> : null}
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={stepUp.cancel} onSubmit={complete} />
  </section>;
}
