import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import StepUpDialog from '../auth/StepUpDialog';
import Button from '../ui/Button';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { identityCheckService, type IdentityCheck, type IdentityCheckKind, type IdentityCheckSubmission } from '../../services/identityCheckService';

const labels: Record<IdentityCheck['state'], string> = {
  processing: 'Checking your details', verified: 'Identity check passed', rejected: 'Details did not match',
  review_required: 'Needs a further review', failed: 'Check could not be completed', outcome_unknown: 'Needs support review',
};
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateForProvider = (value: string): string | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || parsed >= new Date()) return null;
  return `${day}-${months[Number(month) - 1]}-${year}`;
};

export default function ElectronicIdentityChecks({ profileScope, onChange, fixedKind }: { profileScope: string; onChange: (checks: IdentityCheck[]) => void; fixedKind?: IdentityCheckKind }) {
  const { user } = useAuth();
  const settingsPath = user?.role === 'admin' ? '/dashboard/admin/settings' : user?.role === 'owner' ? '/dashboard/landlord/settings' : '/dashboard/buyer/profile-settings';
  const contactReady = user?.emailVerified !== false && user?.phoneVerified !== false;
  const [checks, setChecks] = useState<IdentityCheck[]>([]);
  const [kind, setKind] = useState<IdentityCheckKind>(fixedKind ?? 'bvn');
  const [number, setNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const requestGeneration = useRef(0);
  const attemptKey = useRef<{ signature: string; key: string } | null>(null);
  const stepUp = useBoundStepUp<IdentityCheck>();
  const scope = useRef(profileScope);
  scope.current = profileScope;

  const refresh = async () => {
    const generation = ++requestGeneration.current;
    const requestedScope = profileScope;
    setLoading(true);
    try {
      const current = await identityCheckService.list();
      if (generation !== requestGeneration.current || scope.current !== requestedScope) return;
      setChecks(current);
      onChange(current);
      setError(null);
    } catch (raw) {
      if (generation === requestGeneration.current && scope.current === requestedScope) setError(raw instanceof Error ? raw.message : 'Your identity checks could not be loaded. Try again.');
    } finally {
      if (generation === requestGeneration.current && scope.current === requestedScope) setLoading(false);
    }
  };

  useEffect(() => {
    setChecks([]); setNumber(''); setDateOfBirth(''); setConsent(false); setError(null); setNotice(null);
    attemptKey.current = null;
    requestGeneration.current += 1;
    stepUp.cancel();
    if (profileScope.split(':')[0]) void refresh();
    return () => { requestGeneration.current += 1; };
    // A profile or session change must clear every private value before loading the new profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileScope]);

  const begin = async () => {
    if (!/^\d{11}$/.test(number)) { setError('Enter the 11 digits of your BVN or NIN.'); return; }
    const formattedDate = kind === 'bvn' ? dateForProvider(dateOfBirth) : null;
    if (kind === 'bvn' && !formattedDate) { setError('Choose a valid past date of birth.'); return; }
    if (!consent) { setError('Confirm that you agree to this identity check.'); return; }
    const signature = JSON.stringify({ kind, number, formattedDate });
    const key = attemptKey.current?.signature === signature ? attemptKey.current.key : `identity_${crypto.randomUUID()}`;
    attemptKey.current = { signature, key };
    const body: IdentityCheckSubmission = { kind, number, ...(formattedDate ? { dateOfBirth: formattedDate } : {}), operationKey: key, consent: true };
    setError(null); setNotice(null);
    await stepUp.begin({ method: 'POST', path: '/api/profiles/current/identity-checks', body,
      label: `Check your ${kind.toUpperCase()} details`, execute: (challengeId, exactBody) => identityCheckService.submit(exactBody, challengeId) });
  };

  const complete = async (code: string) => {
    const submittedScope = scope.current;
    const result = await stepUp.complete(code);
    if (scope.current !== submittedScope) return false;
    if (result.ok) {
      setNumber(''); setDateOfBirth(''); setConsent(false); attemptKey.current = null;
      setNotice(result.value.simulated ? 'Test identity check recorded. Your profile still needs a separate review.' : 'Identity check recorded. Your profile still needs a separate review.');
      await refresh();
      return true;
    }
    if (result.code === 'FEATURE_KYC_PROVIDER_TIMEOUT' || result.code === 'FEATURE_KYC_RESULT_PERSISTENCE_FAILED') {
      setNotice('We need to confirm the result of this check before you try again.');
      await refresh();
    }
    return false;
  };

  const latest = checks.find((check) => check.kind === kind);
  const pending = latest?.state === 'processing' || latest?.state === 'outcome_unknown';
  return <section className="rounded-xl border border-outline-variant/20 bg-surface-container-low p-4 sm:p-5" aria-label="Electronic identity checks">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="font-bold">Check your identity electronically</h4><p className="mt-1 text-sm text-secondary">Use your own BVN or NIN. Your verified contact details and account name are used for this check. Your profile still needs a separate review.</p></div><Button type="button" variant="secondary" disabled={loading} onClick={() => void refresh()}>{loading ? 'Refreshing…' : 'Refresh checks'}</Button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">{(fixedKind ? [fixedKind] : (['bvn', 'nin'] as const)).map((choice) => {
      const check = checks.find((item) => item.kind === choice);
      return <div key={choice} className="rounded-lg bg-white p-3"><p className="font-semibold">{choice.toUpperCase()}</p><p className="text-sm">{check ? labels[check.state] : 'No check yet'} {check?.simulated ? <span className="ml-1 rounded bg-amber-100 px-2 py-0.5 text-amber-900">Test result</span> : null}</p>{check?.documentRequired ? <p className="mt-1 text-xs text-secondary">A document is needed for review.</p> : null}{check?.state === 'outcome_unknown' ? <p className="mt-1 text-xs text-secondary">Please contact support. Another check cannot be started yet.</p> : null}</div>;
    })}</div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {!fixedKind ? <label className="text-sm font-semibold">What would you like to check?<select className="mt-1 w-full rounded-lg border border-outline-variant/30 bg-white p-2 font-normal" value={kind} onChange={(event) => { setKind(event.target.value as IdentityCheckKind); setNumber(''); setDateOfBirth(''); setConsent(false); attemptKey.current = null; }}><option value="bvn">BVN</option><option value="nin">NIN</option></select></label> : null}
      <label className="text-sm font-semibold">{kind.toUpperCase()}<input className="mt-1 w-full rounded-lg border border-outline-variant/30 bg-white p-2 font-normal" inputMode="numeric" autoComplete="off" maxLength={11} value={number} onChange={(event) => { setNumber(event.target.value.replace(/\D/g, '').slice(0, 11)); attemptKey.current = null; }} placeholder="Enter 11 digits" /></label>
      {kind === 'bvn' ? <label className="text-sm font-semibold">Date of birth<input type="date" className="mt-1 w-full rounded-lg border border-outline-variant/30 bg-white p-2 font-normal" max={new Date().toISOString().slice(0, 10)} value={dateOfBirth} onChange={(event) => { setDateOfBirth(event.target.value); attemptKey.current = null; }} /></label> : null}
    </div>
    <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>I agree that REALTIQ may share my number and necessary matching details with its identity check provider and securely keep the check record under its applicable policy.</span></label>
    <p className="mt-2 text-xs text-secondary">Your email and Nigerian phone number must be verified first. <Link className="underline" to={settingsPath}>Review account settings</Link>.</p>
    {!contactReady ? <p role="status" className="mt-2 text-sm text-amber-900">Verify your email and phone number in account settings before starting this check.</p> : null}
    {error || stepUp.error ? <p role="alert" className="mt-3 text-sm text-error">{error ?? stepUp.error}</p> : null}
    {stepUp.errorCode === 'AUTH_FACTOR_REQUIRED' ? <Link className="mt-2 block text-sm font-semibold underline" to={settingsPath}>Set up an authenticator in account settings</Link> : null}
    {notice ? <p role="status" className="mt-3 text-sm">{notice}</p> : null}
    <Button type="button" className="mt-3" disabled={!contactReady || loading || pending || Boolean(latest && !latest.canRetry) || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void begin()}>{stepUp.busy ? 'Preparing check…' : `Check my ${kind.toUpperCase()}`}</Button>
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={stepUp.cancel} onSubmit={complete} />
  </section>;
}
