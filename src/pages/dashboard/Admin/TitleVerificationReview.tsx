import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Swal from 'sweetalert2';
import { toast } from 'sonner';
import AdminLayout from '../../../components/layout/AdminLayout';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import Button from '../../../components/ui/Button';
import LoadingState from '../../../components/ui/LoadingState';
import RegistryAuditDetails from '../../../components/title/RegistryAuditDetails';
import TitleVerificationBadge from '../../../components/title/TitleVerificationBadge';
import TitleLegalProvenanceForm, { parseLegalProvenancePolicy, type LegalProvenance, type LegalProvenancePolicy, type ProvenanceErrors, type ProvenanceField } from '../../../components/title/TitleLegalProvenanceForm';
import { useAuth } from '../../../contexts/AuthContext';
import { hasAdminCapability } from '../../../services/adminAccessService';
import { adminPolicyService } from '../../../services/adminPolicyService';
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { useCanonicalFieldDictionary } from '../../../hooks/useCanonicalFieldDictionary';
import { ApiRequestError } from '../../../lib/axios';
import { propertyService } from '../../../services/propertyService';
import { queueTitleViewer } from '../../../utils/titleViewerIntent';
import { titleVerificationService, type ReviewTitleVerificationInput } from '../../../services/titleVerificationService';
import type { TitleDocumentType, TitleRiskFlag, TitleVerification, TitleVerificationLog, TitleVerificationStatus } from '../../../types';
import { currentTitleDocumentTypeOptions, documentTypeLabel, externalAnchorLabel, formatDateTime, riskFlagText, shortenHash } from '../../../utils/titleVerification';

const statusOptions: Array<TitleVerificationStatus | 'all'> = ['all', 'pending', 'under_review', 'approved', 'published', 'rejected', 'revoked', 'superseded'];
type PendingAction = 'approve' | 'reject' | 'revoke' | 'external-anchor' | 'retry-anchor';

const propertyName = (verification: TitleVerification, names: Record<string, string>) => {
  const ref = verification.property ?? verification.propertyId;
  if (ref && typeof ref !== 'string') return ref.title || names[ref.id || ref._id || ''] || 'Property';
  return typeof ref === 'string' ? names[ref] || 'Property details unavailable' : 'Property details unavailable';
};

const TitleVerificationReview = () => {
  const { token, adminAccess } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedId = searchParams.get('verificationId');
  const propertyFilter = searchParams.get('propertyId') || undefined;
  const canReadListings = hasAdminCapability(adminAccess, 'listings.manage');
  const [propertyNames, setPropertyNames] = useState<Record<string, string>>({});
  const nameCache = useRef(new Map<string, string | null>());
  const { dictionary } = useCanonicalFieldDictionary();
  const documentTypeOptions = currentTitleDocumentTypeOptions(dictionary);
  const canManageTitleVerification = hasAdminCapability(adminAccess, 'title_verification.manage');
  const [status, setStatus] = useState<TitleVerificationStatus | 'all'>(requestedId || propertyFilter ? 'all' : 'pending');
  const [documentType, setDocumentType] = useState<TitleDocumentType | 'all'>('all');
  const [riskSeverity, setRiskSeverity] = useState('all');
  const [verifications, setVerifications] = useState<TitleVerification[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(requestedId);
  const [selected, setSelected] = useState<TitleVerification | null>(null);
  const [logs, setLogs] = useState<TitleVerificationLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const detailRequest = useRef(0);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [legalPolicy, setLegalPolicy] = useState<LegalProvenancePolicy | null>(null);
  const [policyState, setPolicyState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [policyRefresh, setPolicyRefresh] = useState(0);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [provenanceErrors, setProvenanceErrors] = useState<ProvenanceErrors>({});
  useEffect(() => {
    let current = true;
    setLegalPolicy(null); setApprovalOpen(false); setProvenanceErrors({});
    if (!canManageTitleVerification || !token || !adminAccess?.profileId) { setPolicyState('unavailable'); return; }
    setPolicyState('loading');
    void adminPolicyService.getPolicy('title_verification_disclosure').then(({ policy }) => {
      if (!current) return;
      const parsed = policy.key === 'title_verification_disclosure' ? parseLegalProvenancePolicy(policy) : null;
      setLegalPolicy(parsed); setPolicyState(parsed ? 'ready' : 'unavailable');
    }).catch(() => { if (current) setPolicyState('unavailable'); });
    return () => { current = false; };
  }, [canManageTitleVerification, token, adminAccess?.profileId, policyRefresh]);
  useEffect(() => { setApprovalOpen(false); setProvenanceErrors({}); }, [selectedId]);
  const stepUp = useBoundStepUp<string>();

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const response = await titleVerificationService.listTitleVerifications({ status, propertyId: propertyFilter, limit: 100 });
      setVerifications(response.verifications);
      setSelectedId((current) => current ?? response.verifications[0]?.verificationId ?? null);
    } catch (raw) {
      toast.error(raw instanceof Error ? raw.message : 'Unable to load title verifications.');
      setVerifications([]);
      setSelected(null);
    } finally {
      setLoading(false);
    }
  }, [status, propertyFilter]);

  const loadDetail = async (id: string) => {
    const request = ++detailRequest.current;
    setDetailLoading(true);
    setSelected(null);
    try {
      const response = await titleVerificationService.getTitleVerification(id);
      if (request !== detailRequest.current) return;
      setSelected(response.verification);
      setLogs(response.logs ?? []);
    } catch (raw) {
      if (request === detailRequest.current) toast.error(raw instanceof Error ? raw.message : 'Unable to load title verification.');
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
  };

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (requestedId) setSelectedId(requestedId);
  }, [requestedId]);

  useEffect(() => {
    let current = true;
    nameCache.current.clear();
    setPropertyNames({});
    if (canReadListings) void propertyService.listPendingApprovalProperties().then(response => {
      if (!current) return;
      const names = Object.fromEntries((response.properties ?? []).filter(p => p.title).map(p => [p._id, p.title]));
      Object.entries(names).forEach(([id, name]) => nameCache.current.set(id, name));
      setPropertyNames(previous => ({ ...previous, ...names }));
    }).catch(() => {});
    return () => { current = false; };
  }, [canReadListings, adminAccess?.profileId]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
  }, [selectedId]);

  useEffect(() => {
    let current = true;
    const ids = [...new Set([...verifications, ...(selected ? [selected] : [])].flatMap(item => {
      const ref = item.property ?? item.propertyId;
      return typeof ref === 'string' ? [ref] : ref && !ref.title && (ref.id || ref._id) ? [ref.id || ref._id!] : [];
    }))];
    let index = 0;
    const resolve = async () => {
      while (current && index < ids.length) {
        const id = ids[index++];
        if (nameCache.current.has(id)) continue;
        try {
          const property = canReadListings
            ? (await propertyService.getPropertyApprovalDetail(id)).property
            : await propertyService.getPublicProperty(id);
          if (!current) return;
          nameCache.current.set(id, property.title || null);
          if (property.title) setPropertyNames(names => ({ ...names, [id]: property.title }));
        } catch {
          if (current) nameCache.current.set(id, null);
        }
      }
    };
    for (let worker = 0; worker < Math.min(4, ids.length); worker++) void resolve();
    return () => { current = false; };
  }, [verifications, selected, canReadListings, adminAccess?.profileId]);

  const filtered = useMemo(() => verifications.filter((item) => {
    const typeMatches = documentType === 'all' || item.documentType === documentType;
    const riskMatches = riskSeverity === 'all' || (item.riskFlags ?? []).some((flag) => flag.severity === riskSeverity);
    return typeMatches && riskMatches;
  }), [documentType, riskSeverity, verifications]);

  const refreshAll = async (id = selectedId) => {
    await loadList();
    if (id) await loadDetail(id);
  };

  const startReview = async (body: ReviewTitleVerificationInput) => {
    if (!canManageTitleVerification) return;
    if (!selected) return;
    const decision = body.decision;
    if (decision === 'approve' && !legalPolicy) return;
    const verificationId = selected.verificationId;
    setPendingAction(decision);
    const started = await stepUp.begin({
      method: 'PATCH',
      path: `/api/title-verifications/${encodeURIComponent(verificationId)}/review`,
      body,
      label: `${decision === 'approve' ? 'Approve' : 'Reject'} title verification ${verificationId}`,
      execute: async (challengeId, exactBody) => {
        try {
          const response = await titleVerificationService.reviewTitleVerification(verificationId, exactBody, challengeId, token);
          setSelected(response.verification);
          return response.verification.verificationId;
        } catch (raw) {
          if (raw instanceof ApiRequestError) {
            if (raw.code === 'INPUT_TITLE_PROVENANCE_INVALID') {
              const errors: ProvenanceErrors = {};
              const messages: Record<ProvenanceField, string> = {
                legalProvenance: 'Review the Legal approval details.',
                sourceKey: 'Choose a currently approved source.',
                checkedKeys: 'Select current checks you actually performed.',
                checkedAt: 'Enter a valid UTC time that is not in the future.',
                sourceReference: 'Enter a valid private source reference.',
              };
              for (const issue of raw.invalidFieldIssues ?? []) {
                const field = issue.field as ProvenanceField;
                if (Object.hasOwn(messages, field)) errors[field] = field === 'checkedAt' && issue.code === 'FUTURE_TIMESTAMP'
                  ? 'The check time is in the future according to the server. Correct the time and try again.'
                  : field === 'checkedAt' ? 'Enter a valid check date and time.' : messages[field];
              }
              setProvenanceErrors(Object.keys(errors).length ? errors : { legalProvenance: messages.legalProvenance });
              if (raw.invalidFieldIssues?.some(issue => issue.code === 'NOT_APPROVED')) setPolicyRefresh(n => n + 1);
              throw new ApiRequestError('Correct the Legal approval details before trying again.', { code: raw.code, status: raw.status });
            }
            if (raw.code === 'TITLE_REVIEW_POLICY_CHANGED' || raw.code === 'FEATURE_POLICY_UNCONFIGURED') {
              setPolicyRefresh(n => n + 1);
              await refreshAll(verificationId);
              throw new ApiRequestError('Legal policy changed or is unavailable. Review the current policy and evidence before continuing.', { code: raw.code, status: raw.status });
            }
            if (raw.code === 'TITLE_REVIEW_STATE_CONFLICT' || raw.status === 409) {
              setApprovalOpen(false);
              await refreshAll(verificationId);
            }
            if (!raw.status || raw.status >= 500) {
              setApprovalOpen(false);
              await refreshAll(verificationId);
              throw new ApiRequestError('The review outcome could not be confirmed. Check the refreshed case before starting another decision.', { status: raw.status });
            }
            if (decision === 'approve') {
              const message = raw.status === 403
                ? 'Your current staff profile cannot approve this title review.'
                : 'The title approval could not be completed. Review the case before trying again.';
              throw new ApiRequestError(message, { code: raw.code, status: raw.status, requestId: raw.requestId });
            }
          }
          if (decision === 'approve') {
            setApprovalOpen(false);
            await refreshAll(verificationId);
            throw new Error('The title approval could not be confirmed. Review the refreshed case before trying again.');
          }
          throw raw;
        }
      },
    });
    if (!started) setPendingAction(null);
  };

  const review = async (decision: 'approve' | 'reject') => {
    if (!canManageTitleVerification || !selected) return;
    if (decision === 'approve') {
      if (legalPolicy) { setProvenanceErrors({}); setApprovalOpen(true); }
      return;
    }
    const result = await Swal.fire<string>({
      title: 'Reject title verification?',
      input: 'textarea',
      inputLabel: 'Rejection reason',
      inputPlaceholder: 'Explain what needs correction.',
      showCancelButton: true,
      confirmButtonText: 'Reject',
      confirmButtonColor: '#b42318',
      inputValidator: (value) => !value.trim() ? 'Enter a rejection reason.' : undefined,
    });
    if (!result.isConfirmed) return;
    await startReview({ decision: 'reject', rejectionReason: result.value });
  };

  const revoke = async () => {
    if (!canManageTitleVerification) return;
    if (!selected) return;
    const result = await Swal.fire<string>({
      title: 'Revoke title verification?',
      input: 'textarea',
      inputLabel: 'Revocation reason',
      inputPlaceholder: 'Superseded by corrected title document.',
      showCancelButton: true,
      confirmButtonText: 'Revoke',
      confirmButtonColor: '#b42318',
      inputValidator: (value) => !value.trim() ? 'Enter a revocation reason.' : undefined,
    });
    if (!result.isConfirmed) return;
    const verificationId = selected.verificationId;
    const body = { revocationReason: result.value ?? '' };
    setPendingAction('revoke');
    const started = await stepUp.begin({
      method: 'PATCH',
      path: `/api/title-verifications/${encodeURIComponent(verificationId)}/revoke`,
      body,
      label: `Revoke title verification ${verificationId}`,
      execute: async (challengeId, exactBody) => {
        try {
          const response = await titleVerificationService.revokeTitleVerification(verificationId, exactBody, challengeId);
          return response.verification.verificationId;
        } catch (raw) {
          if (raw instanceof ApiRequestError && raw.status === 409) await refreshAll(verificationId);
          throw raw;
        }
      },
    });
    if (!started) setPendingAction(null);
  };

  const requestExternalAnchor = async () => {
    if (!canManageTitleVerification) return;
    if (!selected?.publicVerificationId) return;
    setPendingAction('external-anchor');
    const verificationId = selected.verificationId;
    const publicVerificationId = selected.publicVerificationId;
    const started = await stepUp.begin({
      method: 'POST',
      path: `/api/title-registry/${encodeURIComponent(publicVerificationId)}/request-external-anchor`,
      body: {},
      label: `Request external anchor for ${publicVerificationId}`,
      execute: async (challengeId) => {
        try {
          await titleVerificationService.requestRegistryExternalAnchor(publicVerificationId, challengeId);
          return verificationId;
        } catch (raw) {
          if (raw instanceof ApiRequestError && raw.status === 409) await refreshAll(verificationId);
          throw raw;
        }
      },
    });
    if (!started) setPendingAction(null);
  };

  const retryExternalAnchor = async () => {
    if (!canManageTitleVerification) return;
    if (!selected || (selected.externalAnchor?.status ?? selected.externalAnchorStatus) !== 'failed') return;
    const verificationId = selected.verificationId;
    setPendingAction('retry-anchor');
    const started = await stepUp.begin({
      method: 'POST',
      path: `/api/title-verifications/${encodeURIComponent(verificationId)}/retry-anchor`,
      body: {},
      label: `Retry external anchor for title verification ${verificationId}`,
      execute: async (challengeId) => {
        try {
          const response = await titleVerificationService.retryTitleVerificationExternalAnchor(verificationId, challengeId);
          return response.verification.verificationId;
        } catch (raw) {
          if (raw instanceof ApiRequestError && raw.status === 409) await refreshAll(verificationId);
          throw raw;
        }
      },
    });
    if (!started) setPendingAction(null);
  };

  const completeProtectedAction = async (code: string) => {
    const action = pendingAction;
    const result = await stepUp.complete(code);
    if (!result.ok) {
      if (!stepUp.challenge) {
        setPendingAction(null);
        toast.error(result.error ?? 'The protected title-verification action could not be completed.');
      }
      return false;
    }
    setPendingAction(null);
    if (action === 'approve') { setApprovalOpen(false); setProvenanceErrors({}); toast.success('Title verification decision recorded.'); }
    else if (action === 'reject') toast.success('Title verification rejected.');
    else if (action === 'revoke') toast.success('Title verification revoked. The public registry page remains visible with revoked status.');
    else if (action === 'external-anchor') toast.success('External anchor requested.');
    else if (action === 'retry-anchor') toast.success('External anchor retry was accepted.');
    await refreshAll(result.value);
    return true;
  };

  return (
    <AdminLayout>
      <main className="min-h-screen space-y-6 p-4 sm:p-8 lg:p-10">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-primary">Title Verification Review</h1>
          <p className="mt-2 text-sm text-secondary">Review legal title submissions, publish RealtIQ registry receipts, and manage revocations.</p>
        </div>
        <section className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(340px,460px)]">
          <div className="min-w-0 rounded-xl bg-white p-4 shadow-sm sm:p-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <select className="rounded-lg bg-surface-container-low px-4 py-3 text-sm" value={status} onChange={(event) => setStatus(event.target.value as TitleVerificationStatus | 'all')}>
                {statusOptions.map((option) => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}
              </select>
              <select className="rounded-lg bg-surface-container-low px-4 py-3 text-sm" value={documentType} onChange={(event) => setDocumentType(event.target.value as TitleDocumentType | 'all')}>
                <option value="all">All document types</option>
                {documentTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <select className="rounded-lg bg-surface-container-low px-4 py-3 text-sm" value={riskSeverity} onChange={(event) => setRiskSeverity(event.target.value)}>
                <option value="all">All risk levels</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
              </select>
            </div>
            {loading ? <LoadingState label="Loading review queue..." /> : (
              <div className="mt-5">
                <div className="space-y-3 md:hidden">
                  {filtered.map((item) => (
                    <button
                      key={item.verificationId}
                      type="button"
                      onClick={() => setSelectedId(item.verificationId)}
                      className={`w-full rounded-xl border p-4 text-left transition-colors ${item.verificationId === selectedId ? 'border-primary bg-primary/5' : 'border-outline-variant/20 bg-white'}`}
                    >
                      <span className="block text-sm font-bold text-primary">{propertyName(item, propertyNames)}</span>
                      <span className="mt-1 block text-xs text-secondary">{documentTypeLabel(item.documentType)}</span>
                      <span className="mt-3 block"><TitleVerificationBadge summary={{ status: item.status === 'superseded' ? 'revoked' : item.status, badgeLabel: item.badgeLabel, publicVerificationId: item.publicVerificationId ?? undefined, externalAnchorStatus: item.externalAnchorStatus }} context="admin" /></span>
                      <span className="mt-3 block break-all font-mono text-[11px] text-secondary">{shortenHash(item.submissionHash)}</span>
                      <span className="mt-2 block text-xs text-secondary">{formatDateTime(item.submittedAt)} · {item.riskFlags?.length ? `${item.riskFlags.length} flag(s)` : 'No risks'}</span>
                    </button>
                  ))}
                  {!filtered.length ? <p className="rounded-lg bg-surface-container-low p-4 text-sm text-secondary">No title verifications match these filters.</p> : null}
                </div>
                <div className="hidden overflow-x-auto md:block">
                <table className="min-w-[900px] table-fixed text-left text-sm">
                  <colgroup>
                    <col className="w-[22%]" />
                    <col className="w-[18%]" />
                    <col className="w-[18%]" />
                    <col className="w-[16%]" />
                    <col className="w-[16%]" />
                    <col className="w-[10%]" />
                  </colgroup>
                  <thead className="text-xs uppercase tracking-widest text-secondary">
                    <tr>
                      <th className="px-3 py-3">Property</th>
                      <th className="px-3 py-3">Document</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">Submitted</th>
                      <th className="px-3 py-3">Hash</th>
                      <th className="px-3 py-3">Risks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/10">
                    {filtered.map((item) => (
                      <tr key={item.verificationId} className={item.verificationId === selectedId ? 'bg-primary/5' : ''}>
                        <td className="px-3 py-4 align-top">
                          <button className="block max-w-full break-words text-left font-bold text-primary hover:underline" onClick={() => setSelectedId(item.verificationId)}>{propertyName(item, propertyNames)}</button>
                        </td>
                        <td className="break-words px-3 py-4 align-top">{documentTypeLabel(item.documentType)}</td>
                        <td className="px-3 py-4 align-top"><TitleVerificationBadge summary={{ status: item.status === 'superseded' ? 'revoked' : item.status, badgeLabel: item.badgeLabel, publicVerificationId: item.publicVerificationId ?? undefined, externalAnchorStatus: item.externalAnchorStatus }} context="admin" /></td>
                        <td className="break-words px-3 py-4 align-top text-xs text-secondary">{formatDateTime(item.submittedAt)}</td>
                        <td className="break-all px-3 py-4 align-top font-mono text-xs">{shortenHash(item.submissionHash)}</td>
                        <td className="px-3 py-4 align-top text-xs">{item.riskFlags?.length ? `${item.riskFlags.length} flag(s)` : 'None'}</td>
                      </tr>
                    ))}
                    {!filtered.length ? <tr><td colSpan={6} className="px-3 py-8 text-secondary">No title verifications match these filters.</td></tr> : null}
                  </tbody>
                </table>
                </div>
              </div>
            )}
          </div>

          <aside className="min-w-0 rounded-xl bg-white p-4 shadow-sm sm:p-5 xl:sticky xl:top-6 xl:self-start">
            {detailLoading ? <LoadingState label="Loading verification..." /> : selected ? (
              <div className="space-y-5">
                <div>
                  <p className="text-xs uppercase tracking-widest text-secondary">Selected Verification</p>
                  <h2 className="mt-1 text-xl font-bold">{propertyName(selected, propertyNames)}</h2>
                  <div className="mt-3"><TitleVerificationBadge summary={{ status: selected.status === 'superseded' ? 'revoked' : selected.status, badgeLabel: selected.badgeLabel, publicVerificationId: selected.publicVerificationId ?? undefined, externalAnchorStatus: selected.externalAnchorStatus }} context="admin" /></div>
                </div>
                <dl className="grid gap-3 text-sm">
                  <div><dt className="font-bold">Document</dt><dd className="text-secondary">{selected.originalFileName || documentTypeLabel(selected.documentType)}</dd></div>
                  <div>
                    <dt className="font-bold">Actual document</dt>
                    <dd>
                      {selected.documentId || selected.document ? (
                        <button type="button" className="font-bold text-primary underline" onClick={() => {
                          const documentId = selected.documentId || selected.document!;
                          const viewerIntent = queueTitleViewer(documentId);
                          navigate('/protected-title-viewer', { state: { viewerIntent, documentId, returnPath: window.location.pathname + window.location.search } });
                        }}>Open protected viewer</button>
                      ) : <span className="text-secondary">Document details unavailable</span>}
                    </dd>
                  </div>
                  <div><dt className="font-bold">Document type</dt><dd>{documentTypeLabel(selected.documentType)}</dd></div>
                  {selected.fileSizeBytes != null ? <div><dt className="font-bold">File size</dt><dd>{selected.fileSizeBytes.toLocaleString()} bytes</dd></div> : null}
                  {selected.mimeType ? <div><dt className="font-bold">File format</dt><dd>{selected.mimeType}</dd></div> : null}
                  {selected.submittedAt ? <div><dt className="font-bold">Submitted</dt><dd>{formatDateTime(selected.submittedAt)}</dd></div> : null}
                  {selected.reviewedAt ? <div><dt className="font-bold">Reviewed</dt><dd>{formatDateTime(selected.reviewedAt)}</dd></div> : null}
                  {selected.reviewNotes ? <div><dt className="font-bold">Review notes</dt><dd>{selected.reviewNotes}</dd></div> : null}
                  <div><dt className="font-bold">Submitted hash</dt><dd className="break-all font-mono text-xs">{selected.submissionHash ?? 'Not recorded'}</dd></div>
                  <div><dt className="font-bold">Verified hash</dt><dd className="break-all font-mono text-xs">{selected.verifiedDocumentHash ?? 'Pending legal approval'}</dd></div>
                  <div><dt className="font-bold">Public registry ID</dt><dd className="break-all">{selected.publicVerificationId ? <Link className="text-primary font-bold hover:underline" to={`/title-verification/${selected.publicVerificationId}`}>{selected.publicVerificationId}</Link> : 'Not published'}</dd></div>
                  <div><dt className="font-bold">External anchor</dt><dd>{externalAnchorLabel(selected.externalAnchor?.status ?? selected.externalAnchorStatus)}</dd></div>
                  {selected.rejectionReason ? <div><dt className="font-bold">Rejection reason</dt><dd>{selected.rejectionReason}</dd></div> : null}
                  {selected.revocationReason ? <div><dt className="font-bold">Revocation reason</dt><dd>{selected.revocationReason}</dd></div> : null}
                </dl>
                {selected.riskFlags?.length ? (
                  <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
                    <p className="font-bold">Legal-review risk flags</p>
                    <ul className="mt-2 space-y-1">{selected.riskFlags.map((flag: TitleRiskFlag, index) => <li key={flag._id ?? `${flag.type}-${index}`}>{riskFlagText(flag)}</li>)}</ul>
                  </div>
                ) : null}
                {canManageTitleVerification ? <div className="flex flex-wrap gap-2">
                  {['pending', 'under_review'].includes(selected.status) ? (
                    <Button disabled={!legalPolicy || stepUp.busy || Boolean(stepUp.challenge) || pendingAction === 'approve'} aria-busy={pendingAction === 'approve'} onClick={() => void review('approve')}>
                      {pendingAction === 'approve' ? <><LoaderCircle className="mr-2 inline-block h-4 w-4 animate-spin align-middle" aria-hidden="true" />Approving...</> : 'Approve'}
                    </Button>
                  ) : null}
                  {['pending', 'under_review'].includes(selected.status) ? (
                    <Button variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge) || pendingAction === 'reject'} aria-busy={pendingAction === 'reject'} onClick={() => void review('reject')}>
                      {pendingAction === 'reject' ? <><LoaderCircle className="mr-2 inline-block h-4 w-4 animate-spin align-middle" aria-hidden="true" />Rejecting...</> : 'Reject'}
                    </Button>
                  ) : null}
                  {selected.status === 'published' ? (
                    <Button variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge) || pendingAction === 'revoke'} aria-busy={pendingAction === 'revoke'} onClick={() => void revoke()}>
                      {pendingAction === 'revoke' ? <><LoaderCircle className="mr-2 inline-block h-4 w-4 animate-spin align-middle" aria-hidden="true" />Revoking...</> : 'Revoke'}
                    </Button>
                  ) : null}
                  {selected.status === 'published' && selected.publicVerificationId ? (
                    (() => {
                      const anchorStatus = selected.externalAnchor?.status ?? selected.externalAnchorStatus ?? 'not_requested';
                      if (anchorStatus === 'not_configured') return <span className="self-center text-xs text-secondary">External verification is unavailable right now. Please try again later.</span>;
                      if (anchorStatus === 'failed') return <Button variant="ghost" disabled={stepUp.busy || Boolean(stepUp.challenge) || pendingAction === 'retry-anchor'} aria-busy={pendingAction === 'retry-anchor'} onClick={() => void retryExternalAnchor()}>
                        {pendingAction === 'retry-anchor' ? <><LoaderCircle className="mr-2 inline-block h-4 w-4 animate-spin align-middle" aria-hidden="true" />Retrying...</> : 'Retry External Anchor'}
                      </Button>;
                      if (anchorStatus === 'not_requested') return <Button variant="ghost" disabled={stepUp.busy || Boolean(stepUp.challenge) || pendingAction === 'external-anchor'} aria-busy={pendingAction === 'external-anchor'} onClick={() => void requestExternalAnchor()}>
                        {pendingAction === 'external-anchor' ? <><LoaderCircle className="mr-2 inline-block h-4 w-4 animate-spin align-middle" aria-hidden="true" />Requesting...</> : 'Request External Anchor'}
                      </Button>;
                      return null;
                    })()
                  ) : null}
                </div> : <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm text-secondary">This staff profile has read-only access to title-verification records.</p>}
                {canManageTitleVerification && ['pending', 'under_review'].includes(selected.status) && policyState !== 'ready' ?
                  <div role="status" className="rounded-lg bg-surface-container-low p-3 text-sm text-secondary">
                    {policyState === 'loading' ? 'Loading approved Legal policy…' : 'Approval requires an available, approved Legal provenance policy. Rejection remains available.'}
                    {policyState === 'unavailable' ? <button type="button" className="ml-2 font-bold underline" onClick={() => setPolicyRefresh(n => n + 1)}>Reload policy</button> : null}
                  </div> : null}
                {approvalOpen && legalPolicy && canManageTitleVerification && ['pending', 'under_review'].includes(selected.status) ?
                  <TitleLegalProvenanceForm key={selected.verificationId + ':' + legalPolicy.revision} policy={legalPolicy}
                    serverErrors={provenanceErrors} busy={stepUp.busy || Boolean(stepUp.challenge) || Boolean(pendingAction)}
                    onCancel={() => { setApprovalOpen(false); setProvenanceErrors({}); }}
                    onSubmit={(legalProvenance: LegalProvenance, notes: string) => {
                      setProvenanceErrors({});
                      void startReview({ decision: 'approve', ...(notes ? { reviewNotes: notes } : {}), legalProvenance });
                    }} /> : null}
                {canManageTitleVerification ? <p className="text-xs text-secondary">These actions require confirmation with your authenticator app. Your department access and reviewer independence are checked before any decision is made.</p> : null}
                <RegistryAuditDetails publicVerificationId={selected.publicVerificationId} />
                <div>
                  <h3 className="font-bold">Audit Logs</h3>
                  <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                    {logs.map((log, index) => <div key={log._id || index} className="rounded-lg bg-surface-container-low p-3 text-xs"><p className="font-bold">{log.action.replaceAll('_', ' ')}</p><p className="text-secondary">{formatDateTime(log.createdAt)}</p>{log.note ? <p className="mt-1">{log.note}</p> : null}</div>)}
                    {!logs.length ? <p className="text-sm text-secondary">No activity has been recorded yet.</p> : null}
                  </div>
                </div>
              </div>
            ) : <p className="text-sm text-secondary">Select a title verification to inspect.</p>}
          </aside>
        </section>
        <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={() => { stepUp.cancel(); setPendingAction(null); }} onSubmit={completeProtectedAction} />
      </main>
    </AdminLayout>
  );
};

export default TitleVerificationReview;
