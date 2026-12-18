import DocumentFindingEditor from '../../../components/verification/DocumentFindingEditor';
import VerificationDocumentResults from '../../../components/verification/VerificationDocumentResults';
import { buildDocumentFindings, historyDetails, verificationErrorDetails, verificationLabel, type FindingDraft } from '../../../utils/verificationLifecycle';
import ModalPortal from '../../../components/ui/ModalPortal';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AdminLayout from '../../../components/layout/AdminLayout';
import Button from '../../../components/ui/Button';
import LoadingState from '../../../components/ui/LoadingState';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import AuthorizedFilePreview from '../../../components/verification/AuthorizedFilePreview';
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { useAuth } from '../../../contexts/AuthContext';
import { ApiRequestError, unexpectedStepUpRequiredMessage } from '../../../lib/axios';
import { hasAdminCapability } from '../../../services/adminAccessService';
import { verificationCaseService, type StaffElectronicCheck, type VerificationCaseCheck, type VerificationCaseDecision, type VerificationCaseDetail, type VerificationCaseHistoryPage, type VerificationCasePage } from '../../../services/verificationCaseService';
import { buildCaseDecisionCheck, electronicDecisionForField, electronicReviewReference, isElectronicDecisionCheck, isEvidenceDecisionCheck, isScumlDecisionCheck, verificationSourcesForCheck } from '../../../services/verificationDecisionForm';

const states = ['submitted', 'under_review', 'approved', 'rejected', 'withdrawn', 'superseded', 'expired'];
type DataRecord = Record<string, unknown>;
type CaseEvidence = { id: string; purpose: string };

const removedApplicantOnlyCheckFields = new Set([
  'countryOfResidence',
  'applicant.identity_route',
  'applicant.country_of_residence',
]);

const asRecord = (value: unknown): DataRecord | null => value !== null && typeof value === 'object' && !Array.isArray(value)
  ? value as DataRecord
  : null;

const asText = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null;

const humanize = (value: string): string => value
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/[._-]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/^\w/, (letter) => letter.toUpperCase());

const humanizeCheck = (field: string): string => {
  if (field.startsWith('electronic.bvn.')) return 'Electronic BVN check';
  if (field.startsWith('electronic.nin.')) return 'Electronic NIN check';
  const normalized = field.replace(/^applicant\./, '').replace(/^evidence\./, '');
  const applicantLabels: Record<string, string> = {
    countryOfResidence: 'Submitted country of residence',
    'applicant.identity_route': 'Identity verification route',
    'applicant.country_of_residence': 'Applicant profile country of residence',
  };
  if (applicantLabels[field]) return applicantLabels[field];
  const known: Record<string, string> = {
    countryOfResidence: 'Submitted country of residence',
    country_of_residence: 'Country of residence',
    identity_route: 'Identity verification route',
    scuml: 'SCUML certificate and applicability',
  };
  return known[normalized] ?? humanize(normalized);
};

const snapshotEntries = (value: unknown, parent = '', depth = 0): Array<[string, string]> => {
  if (depth > 4 || value === null || value === undefined) return [];
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const formatted = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value).trim();
    return parent && formatted ? [[parent, formatted]] : [];
  }
  if (Array.isArray(value)) {
    const primitiveValues = value.filter((item) => ['string', 'number', 'boolean'].includes(typeof item)).map((item) => String(item));
    if (primitiveValues.length === value.length && parent) return primitiveValues.length ? [[parent, primitiveValues.join(', ')]] : [];
    return value.slice(0, 20).flatMap((item, index) => snapshotEntries(item, parent ? `${parent} ${index + 1}` : `Item ${index + 1}`, depth + 1));
  }
  const record = asRecord(value);
  if (!record) return [];
  return Object.entries(record).slice(0, 30).flatMap(([key, item]) => snapshotEntries(item, parent ? `${parent}.${key}` : key, depth + 1));
};

const readableDate = (value: string | null | undefined): string => {
  if (!value) return 'Not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not provided' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};

const caseStatusStyle = (state: string) => {
  if (state === 'approved') return 'bg-emerald-50 text-emerald-800';
  if (state === 'rejected' || state === 'expired') return 'bg-red-50 text-red-800';
  if (state === 'submitted' || state === 'under_review') return 'bg-indigo-50 text-indigo-800';
  return 'bg-slate-100 text-slate-700';
};

const evidencePurposeLabel = (purpose: string): string => {
  const labels: Record<string, string> = {
    bvn: 'Bank verification number (BVN)',
    nin: 'National identity number (NIN)',
    additional_government_id: 'Additional government ID',
    proof_of_address: 'Proof of address',
    selfie: 'Selfie',
    passport: 'Passport',
    residence_national_id: 'Residence national ID',
    overseas_address_proof: 'Overseas proof of address',
    company_registration: 'Company registration document',
    cooperative_registration: 'Cooperative registration document',
    state_registration: 'State registration document',
    purchase_resolution: 'Purchase resolution',
    scuml: 'SCUML certificate',
  };
  return labels[purpose] ?? humanize(purpose);
};

const requiredCheckField = (check: unknown): string | null => {
  if (typeof check === 'string') return check;
  if (check && typeof check === 'object' && 'field' in check && typeof check.field === 'string') return check.field;
  return null;
};

const requiredCheckFields = (checks: unknown[] | undefined): string[] => (checks ?? [])
  .map(requiredCheckField)
  .filter((field): field is string => Boolean(field));

const hasRemovedApplicantOnlyChecks = (checks: unknown[] | undefined): boolean =>
  requiredCheckFields(checks).some((field) => removedApplicantOnlyCheckFields.has(field));

const hasMalformedRequiredChecks = (checks: unknown[] | undefined): boolean => {
  const fields = requiredCheckFields(checks);
  return fields.length !== (checks?.length ?? 0) || new Set(fields).size !== fields.length;
};

/** Extract only evidence references explicitly included in the authorized case snapshot. */
const collectCaseEvidence = (snapshot: unknown, requiredChecks: unknown[] = []): CaseEvidence[] => {
  const byId = new Map<string, CaseEvidence>();
  const visit = (value: unknown, depth = 0): void => {
    if (depth > 12 || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, depth + 1));
      return;
    }
    const record = value as DataRecord;
    const id = asText(record.evidenceId);
    const purpose = asText(record.purpose) ?? asText(record.documentKind);
    if (id) byId.set(id, { id, purpose: purpose ?? byId.get(id)?.purpose ?? 'private_evidence' });
    Object.values(record).forEach((item) => visit(item, depth + 1));
  };
  visit(snapshot);

  requiredChecks.forEach((check) => {
    const field = requiredCheckField(check);
    if (!field?.startsWith('evidence.')) return;
    const id = field.slice('evidence.'.length);
    if (id) byId.set(id, { id, purpose: byId.get(id)?.purpose ?? 'private_evidence' });
  });
  return [...byId.values()];
};

const formatBlocker = (value: unknown): string => {
  if (typeof value === 'string') return humanize(value);
  const record = asRecord(value);
  if (!record) return 'Complete this requirement before approving the case.';
  const message = asText(record.message) ?? asText(record.reason);
  if (message) return message;
  const field = asText(record.field);
  const code = asText(record.code);
  if (field && code) return `${humanizeCheck(field)}: ${humanize(code)}`;
  if (field) return `${humanizeCheck(field)} needs attention.`;
  if (code) return humanize(code);
  return 'Complete this requirement before approving the case.';
};

const ManageKyc = () => {
  const { activeProfile, adminAccess, refreshAdminAccess } = useAuth();
  const profileId = activeProfile?.id;
  const accessMatchesProfile = Boolean(profileId && adminAccess?.profileId === profileId);
  const canRead = Boolean(accessMatchesProfile && hasAdminCapability(adminAccess, 'verification.read'));
  const canReview = Boolean(accessMatchesProfile && adminAccess && !adminAccess.readOnly && hasAdminCapability(adminAccess, 'verification.review'));
  const [state, setState] = useState('submitted');
  const [queue, setQueue] = useState<VerificationCasePage | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<VerificationCaseDetail | null>(null);
  const [history, setHistory] = useState<VerificationCaseHistoryPage | null>(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [openingEvidenceId, setOpeningEvidenceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filePreview, setFilePreview] = useState<{ url: string; mimeType: string; title: string } | null>(null);
  const [findingDrafts, setFindingDrafts] = useState<Record<string, FindingDraft>>({});
  const [checkInputs, setCheckInputs] = useState<Record<string, Partial<VerificationCaseCheck>>>({});
  const stepUp = useBoundStepUp<VerificationCaseDetail>();
  const cancelStepUp = stepUp.cancel;
  const profileIdRef = useRef(profileId);
  const previousProfileId = useRef(profileId);
  const queueRequest = useRef(0);
  const detailRequest = useRef(0);
  const queueHeadingRef = useRef<HTMLHeadingElement>(null);
  const casePanelRef = useRef<HTMLElement>(null);
  profileIdRef.current = profileId;

  const clearReviewData = useCallback((message?: string) => {
    queueRequest.current += 1;
    detailRequest.current += 1;
    setQueue(null);
    setSelectedId(null);
    setDetail(null);
    setHistory(null);
    setCheckInputs({});
    setFindingDrafts({});
    setOpeningEvidenceId(null);
    setQueueLoading(false);
    setDetailLoading(false);
    setFilePreview((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
    cancelStepUp();
    if (message) setError(message);
  }, [cancelStepUp]);

  useEffect(() => {
    if (previousProfileId.current === profileId) return;
    previousProfileId.current = profileId;
    clearReviewData();
  }, [clearReviewData, profileId]);

  const loadQueue = useCallback(async (cursor?: string) => {
    const requestedProfileId = profileId;
    if (!requestedProfileId || !canRead || adminAccess?.profileId !== requestedProfileId) {
      clearReviewData('Select a staff profile with current verification-read access before loading cases.');
      return;
    }
    const requestId = ++queueRequest.current;
    setQueueLoading(true);
    setError(null);
    try {
      const page = await verificationCaseService.staffQueue({ limit: 25, state, ...(cursor ? { cursor } : {}) });
      if (requestId !== queueRequest.current || profileIdRef.current !== requestedProfileId || adminAccess?.profileId !== requestedProfileId) return;
      setQueue((current) => cursor && current ? { ...page, cases: [...current.cases, ...page.cases] } : page);
    } catch (raw) {
      if (requestId !== queueRequest.current || profileIdRef.current !== requestedProfileId) return;
      if (raw instanceof ApiRequestError && (raw.status === 401 || raw.status === 403)) {
        clearReviewData(`${raw.message} Case details and protected previews were cleared. Current staff access is being refreshed.`);
        try { await refreshAdminAccess(requestedProfileId); } catch { /* The access context clears stale privileges on failure. */ }
        return;
      }
      setError(raw instanceof Error ? raw.message : 'Unable to load the Trust & Safety verification queue.');
    } finally {
      if (requestId === queueRequest.current && profileIdRef.current === requestedProfileId) setQueueLoading(false);
    }
  }, [adminAccess?.profileId, canRead, clearReviewData, profileId, refreshAdminAccess, state]);

  const loadCase = useCallback(async (id: string) => {
    const requestedProfileId = profileId;
    if (!requestedProfileId || !canRead || adminAccess?.profileId !== requestedProfileId) {
      clearReviewData('The current staff profile no longer has access to verification cases.');
      return;
    }
    const requestId = ++detailRequest.current;
    setSelectedId(id);
    setFindingDrafts({});
    setDetail(null);
    setHistory(null);
    setFilePreview((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
    setDetailLoading(true);
    setError(null);
    try {
      let current = await verificationCaseService.staffCase(id);
      const events = await verificationCaseService.staffHistory(id);
      const initiallyHadRemovedChecks = hasRemovedApplicantOnlyChecks(current.requiredChecks);
      if (initiallyHadRemovedChecks) current = await verificationCaseService.staffCase(id);
      if (requestId !== detailRequest.current || profileIdRef.current !== requestedProfileId || adminAccess?.profileId !== requestedProfileId) return;
      setDetail(current);
      setHistory(events);
      const fields = requiredCheckFields(current.requiredChecks).filter((field) => !removedApplicantOnlyCheckFields.has(field));
      setCheckInputs(Object.fromEntries(fields.map((field) => [field, { field }])));
      if (hasRemovedApplicantOnlyChecks(current.requiredChecks)) {
        setError('This case includes checks that reviewers should not be asked to complete. Approval is paused. Refresh later or contact support.');
      } else if (initiallyHadRemovedChecks) {
        setError('The case was refreshed because its first detail response contained applicant-only checks. Review the current document checklist before deciding.');
      }
    } catch (raw) {
      if (requestId !== detailRequest.current || profileIdRef.current !== requestedProfileId) return;
      if (raw instanceof ApiRequestError && (raw.status === 401 || raw.status === 403)) {
        clearReviewData(`${raw.message} Case details and protected previews were cleared. Current staff access is being refreshed.`);
        try { await refreshAdminAccess(requestedProfileId); } catch { /* The access context clears stale privileges on failure. */ }
        return;
      }
      setError(raw instanceof Error ? raw.message : 'Unable to load this verification case.');
    } finally {
      if (requestId === detailRequest.current && profileIdRef.current === requestedProfileId) setDetailLoading(false);
    }
  }, [adminAccess?.profileId, canRead, clearReviewData, profileId, refreshAdminAccess]);
  const evidence = useMemo(() => collectCaseEvidence(detail?.snapshot, detail?.requiredChecks), [detail?.snapshot, detail?.requiredChecks]);
  const applicant = asRecord(asRecord(detail?.snapshot)?.applicant);
  const snapshotValues = asRecord(asRecord(detail?.snapshot)?.values);
  const identity = asRecord(asRecord(detail?.snapshot)?.identity);
  const people = Array.isArray(asRecord(detail?.snapshot)?.people) ? asRecord(detail?.snapshot)?.people as unknown[] : [];
  const applicantName = asText(applicant?.name) ?? 'Applicant';
  const currentStep = detail?.state === 'submitted' ? 1 : detail?.state === 'under_review' ? 2 : ['approved', 'rejected'].includes(detail?.state ?? '') ? 3 : -1;
  const applicantFields = snapshotEntries(snapshotValues).filter(([field]) => !/(?:bvn|(?:^|[._\s])nin(?:$|[._\s])|birth|(?:^|[._\s])dob(?:$|[._\s])|phone|mobile|identity.?number)/i.test(field));
  const fields = requiredCheckFields(detail?.requiredChecks).filter((field) => !removedApplicantOnlyCheckFields.has(field));
  const documentFields = fields.filter(isEvidenceDecisionCheck);
  const electronicChecks = Array.isArray(detail?.electronicChecks) ? detail.electronicChecks.filter((item) => item && typeof item.checkId === 'string' && ['bvn', 'nin'].includes(item.kind)) : [];
  const isElectronicField = (field: string) => isElectronicDecisionCheck(field) || electronicChecks.some((item) => item.acceptedDecision?.field === field);
  const electronicFields = fields.filter(isElectronicField);
  const applicantCheckFields = fields.filter((field) => !isEvidenceDecisionCheck(field) && !isElectronicField(field));
  const malformedCheckList = hasMalformedRequiredChecks(detail?.requiredChecks)
    || hasRemovedApplicantOnlyChecks(detail?.requiredChecks);
  const checkLabel = (field: string): string => {
    if (!isEvidenceDecisionCheck(field)) return humanizeCheck(field);
    const evidenceId = field.slice('evidence.'.length);
    const item = evidence.find((candidate) => candidate.id === evidenceId);
    return item ? evidencePurposeLabel(item.purpose) : 'Uploaded document';
  };
  const firstIncompleteCheck = fields
    .map((field) => ({ field, ...buildCaseDecisionCheck(field, checkInputs[field] ?? {}, electronicChecks) }))
    .find((result) => !result.check);
  const approvalDisabledReasons = !detail ? ['Select a verification case first.'] : [
    !canReview ? 'This staff profile can read verification cases but does not have verification decision authority.' : null,
    detail.state === 'submitted' ? 'Claim this case first. You can approve the case after claiming it.' : null,
    detail.state !== 'submitted' && detail.state !== 'under_review' ? `Approval is unavailable while this case is ${humanize(detail.state).toLowerCase()}.` : null,
    detail.approvalBlockers?.length ? 'Resolve the approval blockers above, then refresh this case.' : null,
    malformedCheckList ? 'The review checklist is incomplete. Refresh the case before deciding.' : null,
        !fields.length ? 'Refresh the case because no approval checks are available.' : null,
    firstIncompleteCheck ? (firstIncompleteCheck.error ?? `Complete ${checkLabel(firstIncompleteCheck.field)} before approving.`).replaceAll(firstIncompleteCheck.field, checkLabel(firstIncompleteCheck.field)) : null,
    stepUp.busy || stepUp.challenge ? 'Finish or cancel your current authenticator check first.' : null,
  ].filter((reason): reason is string => Boolean(reason));

  useEffect(() => { if (canRead) void loadQueue(); }, [canRead, loadQueue]);
  useEffect(() => {
    if (!canRead && (queue || detail || filePreview)) clearReviewData('Current staff access to this KYC review data is unavailable. Private case details were cleared.');
  }, [canRead, clearReviewData, detail, filePreview, queue]);
  useEffect(() => () => { if (filePreview) URL.revokeObjectURL(filePreview.url); }, [filePreview]);

  const closeCase = () => {
    if (claiming || stepUp.busy || stepUp.challenge) return;
    detailRequest.current += 1;
    setSelectedId(null); setDetail(null); setHistory(null); setCheckInputs({}); setDetailLoading(false); setError(null);
    setFilePreview((current) => { if (current) URL.revokeObjectURL(current.url); return null; });
    cancelStepUp();
    requestAnimationFrame(() => queueHeadingRef.current?.focus());
  };

  useEffect(() => {
    if (selectedId && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1279px)').matches) {
      casePanelRef.current?.focus();
    }
  }, [selectedId]);

  const runProtected = async (kind: 'claim' | 'reject' | 'approve') => {
    if (!canReview || !detail) return;
    let decisionDetail = detail;
    if (kind === 'claim') {
      if (claiming || stepUp.busy || stepUp.challenge) return;
      const requestedProfileId = profileId;
      setClaiming(true);
      setError(null);
      try {
        const claimed = await verificationCaseService.claimCase(detail.id, { expectedVersion: detail.version });
        if (!requestedProfileId || profileIdRef.current !== requestedProfileId || adminAccess?.profileId !== requestedProfileId) return;
        setDetail(claimed);
        await loadQueue();
        await loadCase(claimed.id);
      } catch (raw) {
        if (raw instanceof ApiRequestError && raw.status === 409) {
          await loadCase(detail.id);
          setError('This case changed before it could be claimed. The latest case has been reloaded; review it before trying again.');
        } else if (raw instanceof ApiRequestError && (raw.status === 401 || raw.status === 403)) {
          clearReviewData(`${raw.message} Case details and protected previews were cleared. Current staff access is being refreshed.`);
          if (requestedProfileId) {
            try { await refreshAdminAccess(requestedProfileId); } catch { /* The access context clears stale privileges on failure. */ }
          }
        } else if (!(raw instanceof ApiRequestError) || !raw.status || raw.status >= 500) {
          await loadCase(detail.id);
          await loadQueue();
          setError('The claim outcome could not be confirmed. Review the refreshed case before trying again.');
        } else {
          setError(unexpectedStepUpRequiredMessage(raw, 'Claiming this verification case') ?? (raw instanceof Error ? raw.message : 'Unable to claim this verification case.'));
        }
      } finally {
        setClaiming(false);
      }
      return;
    }
    if (kind === 'approve' || kind === 'reject') {
      const requestedProfileId = profileId;
      try {
        const latest = await verificationCaseService.staffCase(detail.id);
        if (!requestedProfileId || profileIdRef.current !== requestedProfileId || adminAccess?.profileId !== requestedProfileId) return;
        if (kind === 'approve' && hasRemovedApplicantOnlyChecks(latest.requiredChecks)) {
          await loadCase(detail.id);
          setError('This case still includes checks that reviewers should not be asked to complete. The latest case is loaded; review it again before continuing.');
          return;
        }
        const sameRequiredChecks = JSON.stringify(latest.requiredChecks ?? []) === JSON.stringify(detail.requiredChecks ?? []);
        const sameElectronicChecks = JSON.stringify(latest.electronicChecks ?? []) === JSON.stringify(detail.electronicChecks ?? []);
        const sameDocuments = JSON.stringify(latest.documentReview ?? []) === JSON.stringify(detail.documentReview ?? []);
        if (latest.version !== detail.version
          || latest.state !== detail.state
          || !sameRequiredChecks || !sameElectronicChecks || !sameDocuments) {
          await loadCase(latest.id);
          setError('This case changed since it was loaded. Review the latest case details and checklist before deciding.');
          return;
        }
        decisionDetail = latest;
        setDetail(latest);
      } catch (raw) {
        if (raw instanceof ApiRequestError && (raw.status === 401 || raw.status === 403)) {
          clearReviewData(`${raw.message} Case details and protected previews were cleared. Current staff access is being refreshed.`);
          if (profileId) {
            try { await refreshAdminAccess(profileId); } catch { /* The access context clears stale privileges on failure. */ }
          }
          return;
        }
        setError(raw instanceof Error ? raw.message : 'Unable to refresh the latest case detail. No approval was submitted.');
        return;
      }
    }
    const path = `/api/admin/verification-cases/${encodeURIComponent(decisionDetail.id)}/decision`;
    let body: VerificationCaseDecision;
    if (kind === 'reject') {
      const result = buildDocumentFindings(decisionDetail.documentReview ?? [], findingDrafts);
      if (result.error) { setError(result.error); return; }
      body = { expectedVersion: decisionDetail.version, decision: 'rejected', reasonCodes: result.reasonCodes, documentFindings: result.findings };
    }
    else {
      if (!fields.length || malformedCheckList) { setError('The review checklist is incomplete. Refresh this case before deciding.'); return; }
      if (decisionDetail.approvalBlockers?.length) { setError('There are approval blockers. Resolve them and refresh this case before deciding.'); return; }
      const checks: VerificationCaseCheck[] = [];
      for (const field of fields) {
        const input = checkInputs[field] ?? {};
        const result = buildCaseDecisionCheck(field, input, decisionDetail.electronicChecks);
        if (!result.check) { setError(result.error ?? `Complete the required review details for ${humanizeCheck(field)}.`); return; }
        checks.push(result.check);
      }
      body = { expectedVersion: decisionDetail.version, decision: 'approved', checks };
    }
    const started = await stepUp.begin({
      method: 'POST', path, body,
      label: `${kind === 'approve' ? 'Approve' : 'Decline'} this verification request`,
      execute: async (challengeId, exactBody) => {
        try {
          return await verificationCaseService.decideCase(decisionDetail.id, exactBody as VerificationCaseDecision, challengeId);
        } catch (raw) {
          const status = raw instanceof ApiRequestError ? raw.status : undefined;
          const code = raw instanceof ApiRequestError ? raw.code : undefined;
          if (status === 409 || /(?:CONFLICT|REVIEW).*(?:CHECK|VERSION|STALE)/.test(code ?? '') || !status || status >= 500) {
            await loadCase(decisionDetail.id);
            setError(status === 409 || code ? 'The case or its requirements may have changed. Review the refreshed case and history before deciding again.' : 'The decision outcome could not be confirmed. Review the refreshed case and history before taking another action.');
          }
          throw raw;
        }
      },
    });
    if (!started) setError(verificationErrorDetails(stepUp.getError?.() ?? 'Security confirmation could not start.', stepUp.getErrorCode?.(), stepUp.getErrorRequestId?.()));
  };

  const completeProtected = async (code: string) => {
    const requestedProfileId = profileId;
    const result = await stepUp.complete(code);
    if (!requestedProfileId || profileIdRef.current !== requestedProfileId) return false;
    if (!result.ok) {
      if (['AUTH_REQUIRED', 'AUTH_SESSION_REVOKED', 'PERMISSION_REQUIRED', 'PERMISSION_DEPARTMENT_REQUIRED', 'PERMISSION_READ_ONLY', 'PERMISSION_STAFF_ROUTE_UNMAPPED', 'PERMISSION_SEPARATION_OF_DUTIES'].includes(result.code ?? '')) {
        clearReviewData(result.error ?? 'Staff authority changed. The case review data has been cleared.');
        try { await refreshAdminAccess(requestedProfileId); } catch { /* The access context clears stale privileges on failure. */ }
        return false;
      }
      const errorCode = stepUp.errorCode ?? result.error?.match(/\(([A-Z][A-Z0-9_]+)\)$/)?.[1];
      if (result.code === 'PERMISSION_CASE_REVIEWER_REQUIRED' && detail) {
        await loadCase(detail.id);
        await loadQueue();
      }
      if (errorCode === 'REVIEW_VERIFICATION_EXPIRY_REQUIRED') {
        setError('This document must have a future expiry date. Enter the date shown on it and try again.');
      } else if (errorCode === 'FEATURE_POLICY_UNCONFIGURED') {
        setError(`${result.error ?? 'A required verification rule is not set up yet.'} The decision was not confirmed. Ask an administrator to review the setup, then refresh this case.`);
      } else if (result.error) setError(verificationErrorDetails(result.error, result.code, stepUp.getErrorRequestId?.()));
      return false;
    }
    if (adminAccess?.profileId !== requestedProfileId) return false;
    setDetail(result.value);
    await loadQueue();
    await loadCase(result.value.id);
    return true;
  };

  const openEvidence = async (item: CaseEvidence) => {
    if (!selectedId || openingEvidenceId || !canRead || !profileId || adminAccess?.profileId !== profileId) return;
    const caseId = selectedId;
    const requestedProfileId = profileId;
    const requestId = detailRequest.current;
    setOpeningEvidenceId(item.id);
    setError(null);
    try {
      const blob = await verificationCaseService.staffEvidenceContent(caseId, item.id);
      if (requestId !== detailRequest.current || profileIdRef.current !== requestedProfileId) return;
      const mimeType = blob.type || 'application/octet-stream';
      setFilePreview({ url: URL.createObjectURL(blob), mimeType, title: evidencePurposeLabel(item.purpose) });
    } catch (raw) {
      if (requestId !== detailRequest.current || profileIdRef.current !== requestedProfileId) return;
      if (raw instanceof ApiRequestError && (raw.status === 401 || raw.status === 403)) {
        clearReviewData(`${raw.message} Case details and protected previews were cleared. Current staff access is being refreshed.`);
        try { await refreshAdminAccess(requestedProfileId); } catch { /* The access context clears stale privileges on failure. */ }
        return;
      }
      setError(raw instanceof Error ? raw.message : 'The current staff profile cannot view this case evidence.');
    } finally {
      if (profileIdRef.current === requestedProfileId) setOpeningEvidenceId(null);
    }
  };

  const loadMoreHistory = async () => {
    if (!detail || !history?.nextCursor || !profileId || !canRead || adminAccess?.profileId !== profileId) return;
    const requestedProfileId = profileId;
    const requestId = detailRequest.current;
    const caseId = detail.id;
    try {
      const page = await verificationCaseService.staffHistory(caseId, history.nextCursor);
      if (requestId !== detailRequest.current || profileIdRef.current !== requestedProfileId || selectedId !== caseId) return;
      setHistory((current) => current ? { events: [...current.events, ...page.events], nextCursor: page.nextCursor } : page);
    } catch (raw) {
      if (requestId !== detailRequest.current || profileIdRef.current !== requestedProfileId) return;
      if (raw instanceof ApiRequestError && (raw.status === 401 || raw.status === 403)) {
        clearReviewData(`${raw.message} Case details and protected previews were cleared. Current staff access is being refreshed.`);
        try { await refreshAdminAccess(requestedProfileId); } catch { /* The access context clears stale privileges on failure. */ }
        return;
      }
      setError(raw instanceof Error ? raw.message : 'Unable to load more case history.');
    }
  };

  const renderElectronicCheck = (item: StaffElectronicCheck, index: number) => {
    const field = item.acceptedDecision?.field;
    const canAttest = Boolean(field && electronicFields.includes(field) && electronicDecisionForField(field, electronicChecks));
    const input = field ? checkInputs[field] ?? {} : {};
    const reference = electronicReviewReference(item);
    const referenceValid = Boolean(field && buildCaseDecisionCheck(field, { reference }, electronicChecks).check);
    const reviewed = input.reference === reference && input.source === item.acceptedDecision?.source;
    const statusLabel: Record<string, string> = { verified: 'Verified', processing: 'Processing', rejected: 'Rejected', failed: 'Failed', review_required: 'Review required', outcome_unknown: 'Outcome unknown', unavailable: 'Unavailable' };
    return <article key={`${item.checkId}-${index}`} className="rounded-lg border border-outline-variant/15 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-bold text-primary">{item.kind.toUpperCase()}</h4>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${item.status === 'verified' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{statusLabel[item.status] ?? 'Needs resolution'}</span>
      </div>
      {item.simulated === true ? <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm font-semibold text-amber-900">Simulated test result</p> : <p className="mt-2 text-xs text-secondary">{item.simulated === false ? 'Live result' : 'Result type unavailable'}</p>}
      <dl className="mt-3 space-y-2 text-sm text-secondary">
        {item.completedAt ? <div><dt className="inline font-semibold">Completed </dt><dd className="inline">{readableDate(item.completedAt)}</dd></div> : null}
        <div><dt className="inline font-semibold">Reviewer attestation </dt><dd className="inline">{item.reviewerAttestationRequired ? 'Required' : 'Not required'}</dd></div>
        <div><dt className="inline font-semibold">Further action </dt><dd className="inline">{!item.furtherActionRequired ? 'None reported' : item.actionRequired === 'reviewer_attestation_before_approval' ? 'Reviewer attestation' : 'Resolution required'}</dd></div>
      </dl>
      {canAttest && field ? <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
        <p className="text-xs font-semibold text-secondary">System check reference</p>
        <p className="mt-1 break-all font-medium text-primary">{reference}</p>
        <p className="mt-2 text-xs text-secondary">Source: Approved provider</p>
        {detail?.state === 'under_review' && referenceValid ? <label className="mt-3 flex items-start gap-2 font-semibold text-primary">
          <input type="checkbox" className="mt-1" disabled={!canReview} checked={reviewed} onChange={(event) => {
            const checked = event.target.checked;
            setError(null);
            setCheckInputs((current) => ({ ...current, [field]: checked ? { field, source: item.acceptedDecision!.source, reference } : { field } }));
          }} />
          <span>I have reviewed this {item.kind.toUpperCase()} {item.simulated ? 'simulated test result' : 'electronic result'}.</span>
        </label> : null}
        {!referenceValid ? <p role="status" className="mt-2 text-amber-900">The check reference is unavailable. Refresh the case before approving.</p> : null}
      </div> : null}
      {item.status !== 'verified' || item.actionRequired === 'resolve_electronic_identity_check' ? <p role="status" className="mt-3 text-sm text-amber-900">This electronic check needs resolution before approval.</p> : null}
    </article>;
  };

  const renderCheckCard = (field: string, index: number) => {
    const evidenceId = field.startsWith('evidence.') ? field.slice('evidence.'.length) : null;
    const evidenceItem = evidence.find((item) => item.id === evidenceId);
    const input = checkInputs[field] ?? {};
    const complete = Boolean(input.source && input.reference?.trim() && (!isScumlDecisionCheck(field) || input.applicability));
    const checkTitle = checkLabel(field);

    return <article key={field} className="overflow-hidden rounded-lg border border-outline-variant/15">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-4 py-3"><div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 text-sm font-extrabold text-indigo-800">{index + 1}</span><div><h4 className="font-bold text-primary">{checkTitle}</h4><p className="text-xs text-secondary">{isEvidenceDecisionCheck(field) ? 'Document review' : 'Applicant information check'}</p></div></div><span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${complete ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-slate-600'}`}>{complete ? 'Details entered' : 'Needs review'}</span></div>
      <div className="grid gap-4 p-4 md:grid-cols-2">
        {evidenceItem ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50 p-3 md:col-span-2"><div><p className="text-sm font-bold text-indigo-950">{evidencePurposeLabel(evidenceItem.purpose)}</p><p className="mt-0.5 text-xs text-indigo-800">Document submitted for this check</p></div><Button type="button" variant="secondary" disabled={openingEvidenceId !== null} aria-label={`Open ${checkTitle} document to review`} onClick={() => void openEvidence(evidenceItem)}>{openingEvidenceId === evidenceItem.id ? 'Opening…' : 'Open document to review'}</Button></div> : null}
        <label className="text-sm font-semibold text-primary">Where did you check?<select disabled={!canReview} aria-label={`Decision source for ${checkTitle}`} className="mt-1.5 w-full rounded-xl border border-outline-variant/20 bg-white p-2.5 text-sm font-normal" value={input.source ?? ''} onChange={(event) => { setError(null); setCheckInputs((current) => ({ ...current, [field]: { ...current[field], field, source: (event.target.value || undefined) as VerificationCaseCheck['source'] | undefined } })); }}><option value="">Choose a source</option>{verificationSourcesForCheck(field).map((source) => <option key={source} value={source}>{humanize(source)}</option>)}</select>{isEvidenceDecisionCheck(field) && verificationSourcesForCheck(field).length < 3 ? <span className="mt-1 block text-xs font-normal text-secondary">For this evidence, check an official register or an approved service.</span> : null}</label>
        <label className="text-sm font-semibold text-primary">Reference used for this decision{isScumlDecisionCheck(field) && input.applicability === 'required' ? ' · current SCUML certificate' : ''}<input disabled={!canReview} className="mt-1.5 w-full rounded-xl border border-outline-variant/20 p-2.5 text-sm font-normal" value={input.reference ?? ''} onChange={(event) => { setError(null); setCheckInputs((current) => ({ ...current, [field]: { ...current[field], field, reference: event.target.value } })); }} /><span className="mt-1 block text-xs font-normal text-secondary">Enter the record number or document reference you used to reach your decision.</span></label>
        {isEvidenceDecisionCheck(field) ? <label className="text-sm font-semibold text-primary">Document expiry date, if shown<input disabled={!canReview} type="datetime-local" className="mt-1.5 w-full rounded-xl border border-outline-variant/20 p-2.5 text-sm font-normal" value={input.expiresAt?.slice(0, 16) ?? ''} onChange={(event) => { setError(null); setCheckInputs((current) => ({ ...current, [field]: { ...current[field], field, expiresAt: event.target.value } })); }} /><span className="mt-1 block text-xs font-normal text-secondary">Enter the future date printed on the document. If expiry is required but not available, you’ll see why approval is blocked.</span></label> : null}
        {isScumlDecisionCheck(field) ? <label className="text-sm font-semibold text-primary">Does this organisation need a SCUML certificate?<select disabled={!canReview} aria-label="SCUML certificate requirement" className="mt-1.5 w-full rounded-xl border border-outline-variant/20 p-2.5 text-sm font-normal" value={input.applicability ?? ''} onChange={(event) => { setError(null); setCheckInputs((current) => ({ ...current, [field]: { ...current[field], field, applicability: (event.target.value || undefined) as VerificationCaseCheck['applicability'] | undefined } })); }}><option value="">Choose an answer</option><option value="required">Yes, required</option><option value="not_applicable">No, not applicable</option></select><span className="mt-1 block text-xs font-normal text-secondary">Enter a reference for either answer. If required, check the current certificate.</span></label> : null}
        <details className="rounded-xl bg-slate-50 p-3 md:col-span-2"><summary className="cursor-pointer text-sm font-semibold text-secondary">Additional issuer or jurisdiction details, if applicable</summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-primary">Issuer name<input disabled={!canReview} className="mt-1 w-full rounded-lg border border-outline-variant/20 bg-white p-2 text-sm font-normal" value={input.issuerName ?? ''} onChange={(event) => setCheckInputs((current) => ({ ...current, [field]: { ...current[field], field, issuerName: event.target.value } }))} /></label><label className="text-sm font-medium text-primary">Jurisdiction state ID<input disabled={!canReview} className="mt-1 w-full rounded-lg border border-outline-variant/20 bg-white p-2 text-sm font-normal" value={input.jurisdictionStateId ?? ''} onChange={(event) => setCheckInputs((current) => ({ ...current, [field]: { ...current[field], field, jurisdictionStateId: event.target.value } }))} /></label></div></details>
      </div>
    </article>;
  };

  return (
    <AdminLayout>
      <main className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6 lg:p-8">
        <header className="border-b border-outline-variant/20 pb-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-secondary">Trust &amp; Safety</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-primary sm:text-3xl">KYC Review</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-secondary">Review verification cases, check protected documents and record decisions. Only authorized reviewers can decide a case.</p>
        </header>

        {error ? <div role="alert" className="flex items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"><p>{error}</p><button type="button" aria-label="Dismiss message" className="shrink-0 font-bold" onClick={() => setError(null)}>Dismiss</button></div> : null}

        <div className="grid items-start gap-5 xl:grid-cols-[300px_minmax(0,1fr)] 2xl:grid-cols-[340px_minmax(0,1fr)]">
          <aside className={`overflow-hidden rounded-xl border border-outline-variant/20 bg-white shadow-sm xl:sticky xl:top-5 ${selectedId ? 'hidden xl:block' : ''}`}>
            <div className="border-b border-outline-variant/10 p-5">
              <div className="flex items-center justify-between gap-3"><div><h2 ref={queueHeadingRef} tabIndex={-1} className="text-lg font-bold text-primary">Review queue</h2><p className="mt-1 text-xs text-secondary">Choose a case to review.</p></div><Button type="button" variant="secondary" disabled={queueLoading} onClick={() => void loadQueue()}>{queueLoading ? 'Refreshing…' : 'Refresh'}</Button></div>
              <label className="mt-4 block text-xs font-bold text-secondary">Filter by case status<select aria-label="Verification case state" value={state} onChange={(event) => setState(event.target.value)} className="mt-1.5 w-full rounded-xl border border-outline-variant/20 bg-white px-3 py-2.5 text-sm font-medium text-primary">{states.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}</select></label>
            </div>
            {queueLoading && !queue?.cases.length ? <div className="p-5"><LoadingState label="Loading verification cases..." /></div> : null}
            <div className="space-y-2 p-3 xl:max-h-[65vh] xl:overflow-y-auto">
              {queue?.cases.map((item) => <button type="button" key={item.id} aria-current={selectedId === item.id ? 'true' : undefined} onClick={() => void loadCase(item.id)} className={`w-full rounded-lg border px-3 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-primary ${selectedId === item.id ? 'border-indigo-400 bg-indigo-50' : 'border-outline-variant/15 bg-white hover:border-indigo-300 hover:bg-slate-50'}`}>
                <span className="flex flex-wrap items-start justify-between gap-2"><span className="text-sm font-semibold capitalize text-primary">{humanize(item.kind)} · {humanize(item.structure)}</span><span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold capitalize ${caseStatusStyle(item.state)}`}>{humanize(item.state)}</span></span>
                {item.submittedAt ? <span className="mt-1 block text-xs text-secondary">Submitted {readableDate(item.submittedAt)}</span> : null}
              </button>)}
              {!queueLoading && !queue?.cases.length ? <p className="rounded-lg border border-dashed border-outline-variant/30 p-5 text-sm text-secondary">No cases are waiting in this status.</p> : null}
            </div>
            {queue?.nextCursor ? <div className="border-t border-outline-variant/10 p-3"><Button type="button" variant="secondary" className="w-full" disabled={queueLoading} onClick={() => void loadQueue(queue.nextCursor ?? undefined)}>Load more cases</Button></div> : null}
          </aside>

          <section ref={casePanelRef} tabIndex={-1} aria-label="Case details" className={`min-w-0 space-y-4 outline-none ${!selectedId ? 'hidden xl:block' : ''}`}>
            {selectedId ? <button type="button" disabled={claiming || stepUp.busy || Boolean(stepUp.challenge)} className="inline-flex items-center gap-2 rounded-lg border border-outline-variant/20 bg-white px-3 py-2 text-sm font-semibold text-primary disabled:opacity-50 xl:hidden" onClick={closeCase}><span aria-hidden="true">←</span> Back to review queue</button> : null}
            {!detail && !detailLoading ? <div className="rounded-xl border border-dashed border-outline-variant/30 bg-white p-10 text-center"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-indigo-50 text-2xl text-indigo-700" aria-hidden="true">✓</span><h2 className="mt-4 text-xl font-extrabold text-primary">Select a verification case</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-secondary">The case details, evidence and review actions will appear here. Private applicant information is loaded only after you open an authorized case.</p></div> : null}
            {detailLoading ? <div className="rounded-xl border border-outline-variant/10 bg-white p-6"><LoadingState label="Loading case details..." /></div> : null}
            {detail ? <>
              <div className="rounded-xl border border-outline-variant/15 bg-white p-5 shadow-sm md:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Applicant</p><h2 className="mt-1 break-words text-2xl font-extrabold text-primary">{applicantName}</h2><p className="mt-1 text-sm capitalize text-secondary">{humanize(detail.kind)} · {humanize(detail.structure)}</p></div>
                  <div className="flex items-center gap-3"><span className={`rounded-full px-3 py-1.5 text-xs font-extrabold capitalize ${detail.state === 'approved' ? 'bg-emerald-100 text-emerald-800' : detail.state === 'rejected' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}`}>{humanize(detail.state)}</span><Button type="button" variant="secondary" disabled={detailLoading} onClick={() => void loadCase(detail.id)}>Refresh case</Button></div>
                </div>
                <div className="mt-5 border-t border-outline-variant/10 pt-4 text-sm">
                  <span className="block text-xs text-secondary">Submitted</span><span className="mt-1 block font-semibold">{readableDate(detail.submittedAt)}</span>
                </div>
                {detail.reviewDeadlineState ? <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-xs text-secondary">Review timing: {humanize(detail.reviewDeadlineState)}{detail.reviewDueAt ? ` · Due ${readableDate(detail.reviewDueAt)}` : ''}{detail.escalationDueAt ? ` · Follow-up ${readableDate(detail.escalationDueAt)}` : ''}</p> : null}
              </div>

              <section aria-label="KYC review progress" className="rounded-xl border border-outline-variant/15 bg-white p-5 shadow-sm md:p-6">
                <div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="text-lg font-extrabold text-primary">Review process</h3><p className="mt-1 text-sm text-secondary">Each stage is checked before the next action becomes available.</p></div><span className="text-xs font-bold capitalize text-secondary">Current status: {humanize(detail.state)}</span></div>
                <ol className="mt-4 grid gap-2 sm:grid-cols-2 2xl:grid-cols-4">
                  {['Case submitted', 'Reviewer assigned', 'Information and documents reviewed', 'Decision recorded'].map((label, index) => {
                    const complete = currentStep > index;
                    const active = currentStep === index;
                    return <li key={label} className={`flex items-start gap-3 rounded-lg border p-3 ${active ? 'border-indigo-300 bg-indigo-50' : 'border-outline-variant/15 bg-slate-50'}`}><span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${complete ? 'bg-emerald-600 text-white' : active ? 'bg-indigo-700 text-white' : 'bg-slate-200 text-slate-600'}`}>{complete ? '✓' : index + 1}</span><span><span className="block text-sm font-semibold text-primary">{label}</span><span className="mt-0.5 block text-xs text-secondary">{complete ? 'Complete' : active ? 'In progress' : 'Next'}</span></span></li>;
                  })}
                </ol>
              </section>

              <div className="grid gap-5 lg:grid-cols-2">
                <section className="rounded-xl border border-outline-variant/15 bg-white p-5 shadow-sm md:p-6">
                  <div><p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Application</p><h3 className="mt-1 text-lg font-extrabold text-primary">Applicant information</h3><p className="mt-1 text-sm text-secondary">Information submitted for this review.</p></div>
                  <dl className="mt-4 grid gap-x-5 sm:grid-cols-2">
                    {applicantFields.map(([field, value]) => <div key={field} className="min-w-0 border-b border-outline-variant/15 py-3"><dt className="text-xs text-secondary">{humanizeCheck(field)}</dt><dd className="mt-1 break-words text-sm font-semibold text-primary">{value}</dd></div>)}
                    {asText(identity?.route) ? <div className="flex flex-wrap justify-between gap-2 border-b border-outline-variant/10 pb-2"><dt className="text-sm text-secondary">Identity route</dt><dd className="text-sm font-semibold capitalize text-primary">{humanize(asText(identity?.route) ?? '')}</dd></div> : null}
                    {asText(identity?.country) ? <div className="flex flex-wrap justify-between gap-2 border-b border-outline-variant/10 pb-2"><dt className="text-sm text-secondary">Identity country</dt><dd className="text-sm font-semibold text-primary">{asText(identity?.country)}</dd></div> : null}
                    {!applicantFields.length && !identity && !people.length ? <div className="sm:col-span-2"><dt className="text-sm text-secondary">Applicant information</dt><dd className="mt-1 text-sm text-primary">No additional applicant information is available.</dd></div> : null}
                  </dl>
                  {people.length ? <div className="mt-5 rounded-lg bg-slate-50 p-4"><h4 className="text-sm font-bold text-primary">Declared people</h4><ul className="mt-2 space-y-2">{people.map((person, index) => { const data = asRecord(person); const name = asText(data?.name) ?? asText(data?.fullName); return <li key={`${name ?? 'person'}-${index}`} className="text-sm text-secondary">{name ?? `Declared person ${index + 1}`}{asText(data?.route) ? ` · ${humanize(asText(data?.route) ?? '')}` : ''}{asText(data?.country) ? ` · ${asText(data?.country)}` : ''}</li>; })}</ul></div> : null}
                </section>

                <section className="rounded-xl border border-outline-variant/15 bg-white p-5 shadow-sm md:p-6">
                  <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Submitted files</p><h3 className="mt-1 text-lg font-extrabold text-primary">Private evidence</h3><p className="mt-1 text-sm leading-5 text-secondary">Open a file through the protected review route. Your access is checked again before the file opens.</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">{evidence.length} {evidence.length === 1 ? 'file' : 'files'}</span></div>
                  {evidence.length ? <ul className="mt-4 space-y-3">{evidence.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant/15 p-4"><div className="min-w-0"><p className="font-bold text-primary">{evidencePurposeLabel(item.purpose)}</p><p className="mt-1 text-xs text-secondary">Document submitted for this case</p></div><Button type="button" variant="secondary" disabled={openingEvidenceId !== null} aria-label={`View ${evidencePurposeLabel(item.purpose)} document`} onClick={() => void openEvidence(item)}>{openingEvidenceId === item.id ? 'Opening…' : 'View document'}</Button></li>)}</ul> : <div className="mt-4 rounded-lg border border-dashed border-outline-variant/25 bg-slate-50 p-4"><p className="text-sm font-semibold text-primary">No documents are available for this case</p><p className="mt-1 text-sm text-secondary">Ask Trust &amp; Safety for help if you expected to see a submitted document here.</p></div>}
                </section>
              </div>

              {electronicChecks.length || electronicFields.length ? <section className="rounded-xl border border-outline-variant/15 bg-white p-5 shadow-sm md:p-6">
                <h3 className="text-lg font-extrabold text-primary">Electronic identity checks</h3>
                <p className="mt-1 max-w-3xl text-sm leading-5 text-secondary">Verified means the electronic identity check passed. Profile KYC approval still requires the assigned reviewer to attest to each required check.</p>
                <div className="mt-4 grid gap-3 lg:grid-cols-2">{electronicChecks.map(renderElectronicCheck)}</div>
                {electronicFields.some((field) => !electronicChecks.some((item) => item.acceptedDecision?.field === field)) ? <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">An electronic check needs resolution or its review details are unavailable. Refresh the case before approving.</p> : null}
              </section> : null}

              {detail.state === 'under_review' ? <section className="rounded-xl border border-outline-variant/15 bg-white p-5 shadow-sm md:p-6">
                <div><p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Reviewer checklist</p><h3 className="mt-1 text-lg font-extrabold text-primary">Review submitted documents</h3><p className="mt-1 max-w-3xl text-sm leading-5 text-secondary">The document checklist is built from the evidence submitted for this case. The applicant’s documents and the case requirements are listed separately below.</p></div>
                {malformedCheckList ? <p role="status" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">This case includes a checklist item we cannot display. Refresh the case before making a decision.</p> : null}
                <VerificationDocumentResults documents={detail.documentReview ?? []} />
                {detail.approvalBlockers?.length ? <div role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4"><h4 className="font-bold text-amber-950">Approval cannot proceed yet</h4><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">{detail.approvalBlockers.map((blocker, index) => <li key={`${formatBlocker(blocker)}-${index}`}>{formatBlocker(blocker)}</li>)}</ul><p className="mt-2 text-xs text-amber-900">These checks are required for this case. Complete them and refresh before making a decision.</p></div> : null}
                <div className="mt-5 rounded-lg border border-outline-variant/15 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="font-bold text-primary">Document checks</h4><p className="mt-1 text-sm text-secondary">Review only documents submitted and referenced in this case.</p></div><span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">{documentFields.length} {documentFields.length === 1 ? 'document' : 'documents'}</span></div>
                  {documentFields.length ? <div className="mt-4 space-y-4">{documentFields.map(renderCheckCard)}</div> : <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-secondary">There are no document-specific checks. Review the case requirements below and resolve any listed issues.</p>}
                </div>
                {applicantCheckFields.length ? <details className="mt-4 rounded-lg border border-outline-variant/15 p-4"><summary className="cursor-pointer list-inside text-sm font-bold text-primary">Additional applicant and case checks <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs">{applicantCheckFields.length}</span><span className="mt-1 block pl-5 text-xs font-normal text-secondary">These are additional checks about the applicant and case. Complete them before deciding.</span></summary><div className="mt-4 space-y-4">{applicantCheckFields.map(renderCheckCard)}</div></details> : null}
                {!fields.length && !malformedCheckList ? <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-secondary">No approval checks are available. Refresh the case before making a decision.</p> : null}
              </section> : detail.state === 'submitted' ? <section className="rounded-xl border border-indigo-200 bg-indigo-50 p-5 shadow-sm md:p-6">
                <p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Claim required</p>
                <h3 className="mt-1 text-lg font-extrabold text-primary">Start the review before completing checks</h3>
                <p className="mt-2 max-w-3xl text-sm leading-5 text-secondary">This case has not been assigned to a reviewer yet. Claim it first. The review checklist will appear once the case is assigned.</p>
                {canReview ? <Button type="button" className="mt-4" disabled={claiming || stepUp.busy || Boolean(stepUp.challenge)} onClick={() => void runProtected('claim')}>{claiming ? 'Claiming case…' : 'Claim case to begin review'}</Button> : <p role="status" className="mt-4 text-sm text-secondary">This staff profile can read cases but cannot claim or review them.</p>}
              </section> : <section role="status" className="rounded-xl border border-outline-variant/15 bg-slate-50 p-5 shadow-sm md:p-6">
                <p className="text-xs font-bold uppercase tracking-wide text-secondary">Review checklist unavailable</p>
                <h3 className="mt-1 text-lg font-extrabold text-primary">This case is {humanize(detail.state).toLowerCase()}</h3>
                <p className="mt-2 text-sm leading-5 text-secondary">The checklist and decision buttons appear only while you are reviewing the case.</p>
              </section>}

              {canReview && detail.state === 'under_review' ? <section className="rounded-xl border border-outline-variant/15 bg-white p-4 shadow-sm sm:p-6">
                <div><p className="text-xs font-semibold uppercase tracking-widest text-secondary">Final step</p><h3 className="mt-1 text-lg font-bold text-primary">Case decision</h3><p className="mt-1 text-sm text-secondary">Your access and the case assignment are checked again before a decision is saved.</p></div>
                <div className="mt-4 rounded-lg bg-slate-50 p-4">
                  <h4 className="text-sm font-semibold text-primary">Approval readiness</h4>
                  {approvalDisabledReasons.length ? <ul role="status" className="mt-2 list-disc space-y-1 pl-5 text-sm text-secondary">{approvalDisabledReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : <p role="status" className="mt-2 text-sm text-secondary">All required checks are filled. Confirm with your authenticator to approve.</p>}
                  <Button type="button" className="mt-3" disabled={approvalDisabledReasons.length > 0} onClick={() => void runProtected('approve')}>Approve KYC after confirming with your authenticator app</Button>
                </div>
                <div className="mt-4 border-t border-outline-variant/15 pt-4">
                  <h4 className="text-sm font-semibold text-primary">Reject case</h4>
                  <DocumentFindingEditor documents={detail.documentReview ?? []} drafts={findingDrafts}
                    onChange={(id, draft) => { setError(null); setFindingDrafts((current) => ({ ...current, [id]: draft })); }}
                    onPreview={(document) => void openEvidence({ id: document.evidenceId, purpose: document.purpose })} />
                  <Button type="button" variant="secondary" className="mt-3" disabled={detail.state !== 'under_review' || stepUp.busy || Boolean(stepUp.challenge) || !Object.values(findingDrafts).some((draft) => draft.outcome === 'needs_update')} onClick={() => void runProtected('reject')}>Reject after confirming with your authenticator app</Button>
                </div>
              </section> : null}

              <section className="rounded-xl border border-outline-variant/15 bg-white p-5 shadow-sm md:p-6"><div><p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Audit trail</p><h3 className="mt-1 text-lg font-extrabold text-primary">Case history</h3></div>
                <ol className="mt-4 space-y-3">{history?.events.map((event) => <li key={event.id} className="flex gap-3"><span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-500" aria-hidden="true" /><div className="min-w-0 flex-1 rounded-xl bg-slate-50 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold text-primary">{humanize(event.action)}</p><time className="text-xs text-secondary">{readableDate(event.at)}</time></div>{historyDetails(event).message ? <p className="mt-1 text-sm text-secondary">{historyDetails(event).message}</p> : null}{historyDetails(event).documents.map((document) => <p key={document.evidenceId} className="mt-1 text-sm text-secondary">{verificationLabel(document.purpose)} · {verificationLabel(document.status)}{document.reasonCode ? ` · ${verificationLabel(document.reasonCode)}` : ''}</p>)}</div></li>)}{!history?.events.length ? <li className="text-sm text-secondary">No review history is available yet.</li> : null}</ol>
                {history?.nextCursor ? <Button type="button" variant="secondary" className="mt-3" onClick={() => void loadMoreHistory()}>Load more history</Button> : null}
              </section>
            </> : null}
          </section>
        </div>

        <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={stepUp.cancel} onSubmit={completeProtected} />
                {filePreview ? <ModalPortal><div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/70 p-3 sm:p-6"><section role="dialog" aria-modal="true" aria-label="Protected case evidence" className="flex h-[92vh] w-full max-w-6xl flex-col rounded-lg bg-white p-4 shadow-2xl"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/10 pb-3"><div><p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Private document</p><h2 className="mt-1 font-bold text-primary">{filePreview.title}</h2><p className="mt-0.5 text-xs text-secondary">This file is available only to authorised reviewers.</p></div><Button type="button" variant="secondary" onClick={() => { URL.revokeObjectURL(filePreview.url); setFilePreview(null); }}>Close document</Button></div><div className="mt-3 min-h-0 flex-1"><AuthorizedFilePreview url={filePreview.url} mimeType={filePreview.mimeType} alt={filePreview.title} /></div></section></div></ModalPortal> : null}
      </main>
    </AdminLayout>
  );
};

export default ManageKyc;
