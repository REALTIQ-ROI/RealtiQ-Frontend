import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Button from '../ui/Button';
import LoadingState from '../ui/LoadingState';
import ModalPortal from '../ui/ModalPortal';
import StepUpDialog from '../auth/StepUpDialog';
import AuthenticatorEnrollmentQrCode from '../auth/AuthenticatorEnrollmentQrCode';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { ApiRequestError, retryAfterDelayMs } from '../../lib/axios';
import { authService, type TwoStepEnrollment } from '../../services/authService';
import {
  adminGazetteerService,
  splitGazetteerEntries,
  type AddGazetteerEntriesInput,
  type GazetteerRevision,
  type GazetteerStatus,
  type NigeriaGazetteerCandidate,
  type PrepareGazetteerRevisionInput,
} from '../../services/adminGazetteerService';
import { getAuthenticatorAccountEmail } from '../../utils/authenticatorEnrollment';

type ActionKind = 'prepare' | 'upload' | 'approve' | 'reject';
type PendingBatch = { revisionId: string; index: number; body: AddGazetteerEntriesInput };
type ProtectedAction = { kind: ActionKind; revisionId?: string; batchIndex?: number };
type ProtectedResult = {
  revision?: GazetteerRevision;
  revisionId?: string;
  added?: number;
  idempotent?: boolean;
  rowCount?: number;
};

const operationKey = (prefix: string) => {
  const suffix = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${suffix}`;
};

const isFctName = (name: string) => {
  const normalized = name.trim().toLocaleLowerCase().replace(/[().]/g, '').replace(/\s+/g, ' ');
  return normalized === 'fct' || normalized === 'federal capital territory';
};

const validateCandidate = (candidate: NigeriaGazetteerCandidate | null) => {
  if (!candidate || candidate.state !== 'candidate' || candidate.approved !== false
    || !candidate.expectedCounts || !candidate.actualCounts || !Array.isArray(candidate.entries)
    || typeof candidate.sourceReference !== 'string' || typeof candidate.sourceKind !== 'string'
    || !candidate.sourceAttribution || typeof candidate.sourceAttribution !== 'object'
    || ['dataset', 'datasetDate', 'datasetUrl', 'license', 'lineage', 'constitutionalReference', 'classificationNote']
      .some((key) => typeof candidate.sourceAttribution[key as keyof typeof candidate.sourceAttribution] !== 'string')
    || candidate.entries.some((entry) => !entry || typeof entry.externalId !== 'string'
      || typeof entry.name !== 'string' || !entry.name.trim()
      || (entry.level !== 'state' && entry.level !== 'lga')
      || (entry.parentExternalId !== null && typeof entry.parentExternalId !== 'string'))) {
    return ['The complete location candidate is unavailable. No location data can be prepared.'];
  }
  const expected = candidate.expectedCounts;
  const actual = candidate.actualCounts;
  const errors: string[] = [];
  const fixedCounts = { states: 37, constitutionalLocalGovernmentAreas: 768, fctAreaCouncils: 6, lgaSelectorEntries: 774, totalEntries: 811 };
  if (Object.entries(fixedCounts).some(([key, value]) => expected[key as keyof typeof fixedCounts] !== value)) errors.push('The candidate does not report the complete expected counts.');
  if (Object.keys(fixedCounts).some((key) => actual[key as keyof typeof fixedCounts] !== expected[key as keyof typeof fixedCounts])) errors.push('The candidate counts do not match the expected counts.');
  if (candidate.entries.length !== expected.totalEntries) errors.push('The candidate does not contain all 811 entries.');
  const stateEntries = candidate.entries.filter((entry) => entry.level === 'state');
  const lgaEntries = candidate.entries.filter((entry) => entry.level === 'lga');
  if (stateEntries.length !== 37 || lgaEntries.length !== 774 || candidate.entries.some((entry) => entry.level !== 'state' && entry.level !== 'lga')) errors.push('The candidate levels do not match the 37-state and 774 LGA-selector-entry structure.');
  if (new Set(candidate.entries.map((entry) => entry.externalId)).size !== candidate.entries.length) errors.push('The candidate contains repeated import keys.');
  if (new Set(stateEntries.map((entry) => entry.name.trim().toLocaleLowerCase())).size !== 37) errors.push('The candidate state names are missing or repeated.');
  const stateIds = new Set(stateEntries.map((entry) => entry.externalId));
  if (stateEntries.some((entry) => entry.parentExternalId !== null) || lgaEntries.some((entry) => !entry.parentExternalId || !stateIds.has(entry.parentExternalId))) errors.push('The candidate includes an invalid parent relationship.');
  const fct = stateEntries.filter((entry) => isFctName(entry.name));
  if (fct.length !== 1) errors.push('The Federal Capital Territory could not be identified in the returned state list.');
  if (fct.length === 1) {
    const fctEntryCount = lgaEntries.filter((entry) => entry.parentExternalId === fct[0].externalId).length;
    if (fctEntryCount !== 6 || lgaEntries.length - fctEntryCount !== 768) errors.push('The returned Area Council and constitutional LGA counts do not match the candidate summary.');
  }
  if (!candidate.sourceReference.trim() || candidate.sourceReference.length > 300 || !candidate.sourceKind.trim()) errors.push('The candidate source details are incomplete.');
  return errors;
};

const readableError = (error: unknown) => {
  if (!(error instanceof ApiRequestError)) return { message: error instanceof Error ? error.message : 'The location list could not be loaded.', requestId: undefined };
  const messages: Record<string, string> = {
    PERMISSION_DEPARTMENT_REQUIRED: 'This staff profile cannot view or prepare this location list.',
    PERMISSION_STAFF_PROFILE_REQUIRED: 'Choose an authorized staff profile to continue.',
    PERMISSION_SEPARATION_OF_DUTIES: 'A different authorized Executive must review this change.',
    AUTH_STEP_UP_REQUIRED: 'Confirm this exact change with your authenticator before continuing.',
    AUTH_CHALLENGE_INVALID: 'Your security confirmation expired. Start the same action again with a fresh code.',
    AUTH_CHALLENGE_FORBIDDEN: 'Your security confirmation could not be used. Start the same action again with a fresh code.',
    AUTH_CHALLENGE_REVOKED: 'Your security confirmation is no longer active. Start the same action again with a fresh code.',
    FEATURE_GAZETTEER_SOURCE_UNAVAILABLE: 'The saved location list is temporarily unavailable. Try again later.',
    CONTENT_GAZETTEER_REVISION_UNAVAILABLE: 'This location-list draft is no longer available. Refresh the review history.',
    CONFLICT_GAZETTEER_VERSION: 'The active location list changed. Refresh the latest status and review it before continuing.',
    CONFLICT_GAZETTEER_OPERATION_KEY: 'This action reference is already linked to different details. Do not retry changed details with the same reference.',
    CONFLICT_GAZETTEER_SOURCE_ID: 'A source entry is already in this draft. Refresh its progress before continuing.',
    CONFLICT_GAZETTEER_DECIDED: 'This location-list draft has already been reviewed. Refresh the history.',
    CONTENT_GAZETTEER_HIERARCHY_INVALID: 'The state and local government area relationships could not be confirmed. The list was not changed.',
    CONTENT_GAZETTEER_DUPLICATE_NAME: 'The candidate repeats a location name. The list was not changed; contact Data & Market Intelligence.',
    CONTENT_GAZETTEER_INVALID: error.message,
  };
  if (error.status === 401) return { message: 'Your session has expired. Sign in again to continue.', requestId: error.requestId };
  return { message: messages[error.code ?? ''] ?? error.message, requestId: error.requestId };
};

const dateLabel = (value?: string | null) => {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString('en-NG');
};

const readAuthenticatorSetupError = (error: unknown) => {
  if (!(error instanceof ApiRequestError)) {
    return { message: error instanceof Error ? error.message : 'Authenticator setup could not be completed. Try again.', requestId: undefined };
  }
  const messages: Record<string, string> = {
    AUTH_FACTOR_REQUIRED: 'Set up an authenticator app for your account before approving this location list. Your draft is saved.',
    AUTH_FACTOR_CODE_INVALID: 'That code was not accepted. Enter the current six-digit code from your authenticator app and try again.',
    AUTH_FACTOR_RATE_LIMITED: 'There have been too many code attempts. Wait before trying again.',
    FEATURE_AUTH_FACTOR_CONFIGURATION_REQUIRED: 'Authenticator setup is temporarily unavailable. Try again later.',
  };
  return { message: messages[error.code ?? ''] ?? error.message, requestId: error.requestId };
};

const safeExternalUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
};

interface Props {
  canRead: boolean;
  canReadManagement: boolean;
  canPrepare: boolean;
  canApprove: boolean;
  currentIdentityId: string | null;
  onBack: () => void;
}

const NigeriaGazetteerCandidateSetup = ({ canRead, canReadManagement, canPrepare, canApprove, currentIdentityId, onBack }: Props) => {
  const [status, setStatus] = useState<GazetteerStatus | null>(null);
  const [candidate, setCandidate] = useState<NigeriaGazetteerCandidate | null>(null);
  const [revisions, setRevisions] = useState<GazetteerRevision[]>([]);
  const [revisionsLoaded, setRevisionsLoaded] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [readError, setReadError] = useState<{ message: string; requestId?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeRequestId, setNoticeRequestId] = useState<string | undefined>();
  const [reason, setReason] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [prepareAcknowledged, setPrepareAcknowledged] = useState(false);
  const [showCandidateEntries, setShowCandidateEntries] = useState(false);
  const [activeRevisionId, setActiveRevisionId] = useState<string | null>(null);
  const [pendingPrepareBody, setPendingPrepareBody] = useState<PrepareGazetteerRevisionInput | null>(null);
  const [pendingBatch, setPendingBatch] = useState<PendingBatch | null>(null);
  const [retryAvailable, setRetryAvailable] = useState(false);
  const [unresolvedAttempt, setUnresolvedAttempt] = useState(false);
  const [confirmedLocationIdChange, setConfirmedLocationIdChange] = useState(false);
  const [progressNeedsReview, setProgressNeedsReview] = useState(false);
  const [progressReviewed, setProgressReviewed] = useState(false);
  const [authenticatorSetupOpen, setAuthenticatorSetupOpen] = useState(false);
  const [authenticatorStatusBusy, setAuthenticatorStatusBusy] = useState(false);
  const [authenticatorEnabled, setAuthenticatorEnabled] = useState<boolean | null>(null);
  const [authenticatorEnrollment, setAuthenticatorEnrollment] = useState<TwoStepEnrollment | null>(null);
  const [authenticatorEnrollmentConfirmed, setAuthenticatorEnrollmentConfirmed] = useState(false);
  const [authenticatorPassword, setAuthenticatorPassword] = useState('');
  const [authenticatorCode, setAuthenticatorCode] = useState('');
  const [authenticatorBusy, setAuthenticatorBusy] = useState(false);
  const [authenticatorError, setAuthenticatorError] = useState<{ message: string; requestId?: string } | null>(null);
  const [authenticatorCooldownSeconds, setAuthenticatorCooldownSeconds] = useState(0);
  const [stepUpCooldownSeconds, setStepUpCooldownSeconds] = useState(0);
  const requestVersion = useRef(0);
  const actionRef = useRef<ProtectedAction | null>(null);
  const stepUp = useBoundStepUp<ProtectedResult>();
  const authenticatorAccountLabel = getAuthenticatorAccountEmail(authenticatorEnrollment?.provisioningUri ?? '');

  useEffect(() => {
    if (authenticatorCooldownSeconds <= 0) return;
    const timer = window.setTimeout(() => setAuthenticatorCooldownSeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [authenticatorCooldownSeconds]);

  useEffect(() => {
    if (stepUpCooldownSeconds <= 0) return;
    const timer = window.setTimeout(() => setStepUpCooldownSeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [stepUpCooldownSeconds]);

  const checkAuthenticatorAfterEnrollment = async () => {
    setAuthenticatorBusy(true);
    setAuthenticatorError(null);
    try {
      const status = await authService.getTwoStep();
      setAuthenticatorEnabled(status.enabled);
      if (!status.enabled) {
        setAuthenticatorError({ message: 'Authenticator setup has not been confirmed yet. Check again before continuing.' });
        return;
      }
      setAuthenticatorEnrollment(null);
      setAuthenticatorEnrollmentConfirmed(false);
      setAuthenticatorCode('');
      setAuthenticatorPassword('');
      setAuthenticatorSetupOpen(false);
      setDecisionReason('');
      setConfirmedLocationIdChange(false);
      setProgressReviewed(false);
      await refresh();
      setNotice('Authenticator set up. Review the location list and confirm approval to continue.');
      setNoticeRequestId(undefined);
    } catch (error) {
      const readable = readAuthenticatorSetupError(error);
      setAuthenticatorError(readable);
    } finally {
      setAuthenticatorBusy(false);
    }
  };

  const beginAuthenticatorEnrollment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (authenticatorBusy || authenticatorEnabled || !authenticatorPassword) return;
    setAuthenticatorBusy(true);
    setAuthenticatorError(null);
    try {
      const enrollment = await authService.enrollTwoStep({ password: authenticatorPassword });
      if (!enrollment.secret || !enrollment.provisioningUri || !Number.isFinite(Date.parse(enrollment.expiresAt)) || Date.parse(enrollment.expiresAt) <= Date.now()) {
        throw new Error('Authenticator setup has expired or could not be verified. Start again to receive a fresh setup.');
      }
      setAuthenticatorEnrollment(enrollment);
      setAuthenticatorEnrollmentConfirmed(false);
      setAuthenticatorPassword('');
      setAuthenticatorCode('');
      setAuthenticatorCooldownSeconds(0);
    } catch (error) {
      setAuthenticatorError(readAuthenticatorSetupError(error));
    } finally {
      setAuthenticatorBusy(false);
    }
  };

  const confirmAuthenticatorEnrollment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!authenticatorEnrollment || authenticatorBusy || authenticatorCooldownSeconds > 0 || !/^\d{6}$/.test(authenticatorCode)) return;
    if (Date.parse(authenticatorEnrollment.expiresAt) <= Date.now()) {
      setAuthenticatorEnrollment(null);
      setAuthenticatorCode('');
      setAuthenticatorError({ message: 'This authenticator setup has expired. Start again to receive a fresh setup.' });
      return;
    }
    setAuthenticatorBusy(true);
    setAuthenticatorError(null);
    try {
      const result = await authService.confirmTwoStep(authenticatorCode);
      setAuthenticatorEnrollment(null);
      setAuthenticatorCode('');
      if (!result.enabled) {
        setAuthenticatorEnrollmentConfirmed(false);
        setAuthenticatorError({ message: 'Authenticator setup could not be confirmed. Try again before continuing.' });
        return;
      }
      setAuthenticatorEnrollmentConfirmed(true);
      await checkAuthenticatorAfterEnrollment();
    } catch (error) {
      const readable = readAuthenticatorSetupError(error);
      setAuthenticatorError(readable);
      setAuthenticatorCode('');
      if (error instanceof ApiRequestError && ['AUTH_FACTOR_RATE_LIMITED', 'AUTH_CHALLENGE_RATE_LIMITED'].includes(error.code ?? '')) {
        const retryMs = retryAfterDelayMs(error.retryAfter) ?? 30_000;
        setAuthenticatorCooldownSeconds(Math.max(1, Math.ceil(retryMs / 1000)));
      }
    } finally {
      setAuthenticatorBusy(false);
    }
  };

  const closeAuthenticatorSetup = () => {
    if (authenticatorBusy || authenticatorStatusBusy) return;
    setAuthenticatorSetupOpen(false);
    setAuthenticatorEnrollment(null);
    setAuthenticatorEnrollmentConfirmed(false);
    setAuthenticatorPassword('');
    setAuthenticatorCode('');
    setAuthenticatorError(null);
    setAuthenticatorCooldownSeconds(0);
    setNotice('Approval was not submitted. Set up an authenticator and review the location list before trying again.');
  };

  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setReadError(null);
    setRevisionsLoaded(false);
    if (!canRead) {
      setStatus(null);
      setCandidate(null);
      setRevisions([]);
      setNextCursor(null);
      setReadError({ message: 'This staff profile cannot view the complete location list.' });
      setLoading(false);
      return;
    }
    const [statusResult, candidateResult, revisionsResult] = await Promise.allSettled([
      canReadManagement ? adminGazetteerService.getStatus() : Promise.resolve(null),
      adminGazetteerService.getNigeriaBaseline(),
      canReadManagement ? adminGazetteerService.getRevisions({ limit: 25 }) : Promise.resolve(null),
    ]);
    if (requestVersion.current !== version) return;
    const errors: Array<{ message: string; requestId?: string }> = [];
    if (statusResult.status === 'fulfilled') setStatus(statusResult.value); else { setStatus(null); errors.push(readableError(statusResult.reason)); }
    if (candidateResult.status === 'fulfilled') setCandidate(candidateResult.value); else { setCandidate(null); errors.push(readableError(candidateResult.reason)); }
    if (revisionsResult.status === 'fulfilled') {
      setRevisions(revisionsResult.value?.revisions ?? []);
      setNextCursor(revisionsResult.value?.nextCursor ?? null);
      setRevisionsLoaded(revisionsResult.value !== null);
    } else errors.push(readableError(revisionsResult.reason));
    setReadError(errors[0] ?? null);
    setLoading(false);
  }, [canRead, canReadManagement]);

  useEffect(() => {
    void refresh();
    return () => { requestVersion.current += 1; };
  }, [refresh]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await adminGazetteerService.getRevisions({ limit: 25, before: nextCursor });
      setRevisions((current) => {
        const existing = new Set(current.map((revision) => revision.id));
        return [...current, ...result.revisions.filter((revision) => !existing.has(revision.id))];
      });
      setNextCursor(result.nextCursor);
    } catch (error) {
      const readable = readableError(error);
      setNotice(readable.message);
      setNoticeRequestId(readable.requestId);
    } finally {
      setLoadingMore(false);
    }
  };

  const candidateErrors = useMemo(() => validateCandidate(candidate), [candidate]);
  const candidateReady = candidateErrors.length === 0 && candidate !== null;
  const batches = useMemo(() => candidateReady ? splitGazetteerEntries(candidate.entries, 100) : [], [candidate, candidateReady]);
  const candidateRevisions = revisions.filter((revision) => candidate && revision.sourceKind === candidate.sourceKind && revision.sourceReference === candidate.sourceReference);
  const activeRevision = revisions.find((revision) => revision.id === activeRevisionId) ?? candidateRevisions[0] ?? null;
  const historyComplete = revisionsLoaded && !nextCursor;
  const canStartNewRevision = historyComplete && (!activeRevision || activeRevision.state === 'rejected');
  const statusAllowsMutation = Boolean(status && ['configured', 'unconfigured'].includes(status.state)
    && Number.isInteger(status.revision) && status.revision >= 0);
  const currentRowCount = activeRevision?.rowCount ?? 0;
  const canDecideActiveRevision = Boolean(canApprove && currentIdentityId && activeRevision?.state === 'draft'
    && activeRevision.preparedBy !== currentIdentityId && activeRevision.rowCount === 811
    && !loading && !readError && statusAllowsMutation && revisionsLoaded);
  const decisionAccessMessage = !canApprove
    ? 'Only an authorized Executive can review this draft. This staff profile can view it but cannot decide it.'
    : !currentIdentityId
      ? 'Sign in again before reviewing this draft.'
      : activeRevision?.preparedBy === currentIdentityId
        ? 'A different authorized Executive account must review this draft.'
        : 'Review controls are unavailable until the current location status and draft history can be confirmed. Refresh before deciding.';
  const nextBatchIndex = Math.floor(currentRowCount / 100);
  const alignedProgress = currentRowCount === 811 || (currentRowCount >= 0 && currentRowCount < 811 && currentRowCount % 100 === 0);
  const currentRevisionIsActive = Boolean(activeRevision?.state === 'approved' && status?.state === 'configured'
    && status.revision === activeRevision.baseRevision + 1 && Number(status.activeDataset?.rowCount) === 811);
  const groupedStates = useMemo(() => {
    if (!candidate) return [];
    return candidate.entries.filter((entry) => entry.level === 'state').map((state) => ({
      state,
      children: candidate.entries.filter((entry) => entry.level === 'lga' && entry.parentExternalId === state.externalId),
    }));
  }, [candidate]);

  const startAction = async <B extends object>(
    action: ProtectedAction,
    path: string,
    body: B,
    label: string,
    execute: (challengeId: string, exactBody: B) => Promise<ProtectedResult>,
    retryAfterFactorCheck = true,
  ) => {
    actionRef.current = action;
    setStepUpCooldownSeconds(0);
    setNotice(null);
    setNoticeRequestId(undefined);
    const started = await stepUp.begin({ method: 'POST', path, body, label, execute });
    if (!started) {
      actionRef.current = null;
      const code = stepUp.getErrorCode();
      const startRequestId = stepUp.getErrorRequestId() ?? undefined;
      if (action.kind === 'approve' && code === 'AUTH_FACTOR_REQUIRED' && retryAfterFactorCheck) {
        setAuthenticatorStatusBusy(true);
        try {
          const status = await authService.getTwoStep();
          setAuthenticatorEnabled(status.enabled);
          if (status.enabled) {
            // The account may have completed setup in another tab. Start one fresh
            // challenge only; a failed check must never trigger an automatic loop.
            await startAction(action, path, body, label, execute, false);
          } else {
            stepUp.cancel();
            setAuthenticatorSetupOpen(true);
            setAuthenticatorEnrollment(null);
            setAuthenticatorEnrollmentConfirmed(false);
            setAuthenticatorPassword('');
            setAuthenticatorCode('');
            setAuthenticatorError(null);
            setNotice('Set up an authenticator app for your account before approving this location list. Your draft is saved.');
            setNoticeRequestId(startRequestId);
          }
        } catch (error) {
          const readable = readAuthenticatorSetupError(error);
          setNotice(readable.message);
          setNoticeRequestId(readable.requestId);
        } finally {
          setAuthenticatorStatusBusy(false);
        }
      } else if (code === 'FEATURE_AUTH_FACTOR_CONFIGURATION_REQUIRED') {
        setNotice('Authenticator setup is temporarily unavailable. Try again later.');
        setNoticeRequestId(startRequestId);
      } else if (action.kind === 'approve' && code === 'AUTH_FACTOR_REQUIRED') {
        setNotice('Your authenticator setup could not be confirmed. Refresh the location list and try again.');
        setNoticeRequestId(startRequestId);
      } else {
        setNotice(stepUp.getError() ?? 'This change could not be started. Refresh and try again.');
        setNoticeRequestId(startRequestId);
      }
    }
  };

  const prepare = (reuse = false) => {
    if (loading || readError || !candidate || !statusAllowsMutation || !status || !candidateReady || !canPrepare || !prepareAcknowledged || !canStartNewRevision) return;
    const body = reuse && pendingPrepareBody ? pendingPrepareBody : {
      sourceKind: candidate.sourceKind,
      sourceReference: candidate.sourceReference,
      reason: reason.trim(),
      expectedRevision: status.revision,
      operationKey: operationKey('nigeria-gazetteer-prepare'),
    } satisfies PrepareGazetteerRevisionInput;
    if (!body.reason.trim() || body.reason.length > 500) {
      setNotice('Enter a reason of up to 500 characters before preparing this location list.');
      return;
    }
    setPendingPrepareBody(body);
    setRetryAvailable(true);
    void startAction({ kind: 'prepare' }, '/api/admin/gazetteer/revisions', body, 'Prepare the complete Nigeria location list', async (challengeId, exactBody) =>
      adminGazetteerService.prepareRevision(exactBody as PrepareGazetteerRevisionInput, challengeId));
  };

  const startBatch = (index: number, reuse = false) => {
    const retryBatch = reuse && pendingBatch?.index === index ? pendingBatch : null;
    const exactRetry = retryBatch !== null;
    if (reuse && !retryBatch) return;
    if (loading || !canPrepare || index < 0 || (exactRetry
      ? !retryBatch.revisionId
      : readError || !statusAllowsMutation || !revisionsLoaded || !candidate || !activeRevision || activeRevision.state !== 'draft' || !candidateReady || index >= batches.length)) return;
    if ((unresolvedAttempt || pendingBatch) && !exactRetry) return;
    const targetRevisionId = retryBatch?.revisionId ?? activeRevision!.id;
    const body = retryBatch ? retryBatch.body : {
      operationKey: operationKey(`ng-gazetteer-batch-${String(index + 1).padStart(2, '0')}`),
      entries: batches[index],
    } satisfies AddGazetteerEntriesInput;
    setPendingBatch({ revisionId: targetRevisionId, index, body });
    setRetryAvailable(true);
    void startAction(
      { kind: 'upload', revisionId: targetRevisionId, batchIndex: index },
      `/api/admin/gazetteer/revisions/${encodeURIComponent(targetRevisionId)}/entries`,
      body,
      `Upload location-list batch ${index + 1} of ${batches.length}`,
      async (challengeId, exactBody) => adminGazetteerService.addEntries(targetRevisionId, exactBody as AddGazetteerEntriesInput, challengeId),
    );
  };

  const decide = (revision: GazetteerRevision, decision: 'approved' | 'rejected') => {
    const trimmed = decisionReason.trim();
    const samePreparer = !currentIdentityId || revision.preparedBy === currentIdentityId;
    if (loading || readError || authenticatorStatusBusy || authenticatorBusy || authenticatorSetupOpen || !statusAllowsMutation || !revisionsLoaded || !canApprove || samePreparer || revision.rowCount !== 811 || !trimmed || trimmed.length > 500) return;
    if (status && status.revision > 0 && decision === 'approved' && !confirmedLocationIdChange) return;
    const body = { decision, reason: trimmed } as const;
    const path = `/api/admin/gazetteer/revisions/${encodeURIComponent(revision.id)}/decision`;
    void startAction({ kind: decision === 'approved' ? 'approve' : 'reject', revisionId: revision.id }, path, body, `${decision === 'approved' ? 'Approve' : 'Decline'} the complete location list`, async (challengeId, exactBody) =>
      adminGazetteerService.decideRevision(revision.id, exactBody, challengeId));
  };

  const completeProtectedAction = async (code: string): Promise<boolean> => {
    const action = actionRef.current;
    if (!action) return false;
    const result = await stepUp.complete(code);
    if (!result.ok) {
      const codeValue = result.code ?? '';
      const readable = { message: result.error ?? 'Authenticator confirmation did not complete.', requestId: undefined as string | undefined };
      setNotice(readable.message);
      if (codeValue === 'AUTH_FACTOR_RATE_LIMITED') {
        const retryMs = retryAfterDelayMs(result.retryAfter) ?? 30_000;
        setStepUpCooldownSeconds(Math.max(1, Math.ceil(retryMs / 1000)));
      }
        if (result.status === 401 || codeValue === 'AUTH_REQUIRED' || codeValue === 'SESSION_EXPIRED') {
          setRetryAvailable(false);
          setUnresolvedAttempt(false);
          setPendingPrepareBody(null);
          setPendingBatch(null);
          actionRef.current = null;
          setNotice('Your session has expired. Sign in again to continue.');
          return false;
        }
      if (['AUTH_FACTOR_CODE_INVALID', 'AUTH_FACTOR_RATE_LIMITED', 'AUTH_CHALLENGE_RATE_LIMITED'].includes(codeValue)) return false;
      if (['AUTH_CHALLENGE_INVALID', 'AUTH_CHALLENGE_FORBIDDEN', 'AUTH_CHALLENGE_REVOKED', 'AUTH_STEP_UP_REQUIRED'].includes(codeValue)) {
        setRetryAvailable(true);
        setNotice('Your security confirmation expired or could not be used. Start the same request again with a fresh confirmation.');
        actionRef.current = null;
        return false;
      }
      if (codeValue === 'CONFLICT_GAZETTEER_VERSION' || codeValue === 'CONFLICT_GAZETTEER_DECIDED') {
        setPendingPrepareBody(null);
        setPendingBatch(null);
        setRetryAvailable(false);
        setUnresolvedAttempt(false);
        setPrepareAcknowledged(false);
        setProgressNeedsReview(true);
        setProgressReviewed(false);
        actionRef.current = null;
        setNotice(codeValue === 'CONFLICT_GAZETTEER_VERSION'
          ? 'The active location list changed while you were reviewing it. Refresh the latest status and review before continuing.'
          : 'This location-list change has already been reviewed. Refresh the history.');
        await refresh();
        return false;
      }
      if (codeValue === 'CONFLICT_GAZETTEER_OPERATION_KEY') {
        setRetryAvailable(false);
        setUnresolvedAttempt(false);
        setPendingPrepareBody(null);
        setPendingBatch(null);
        setPrepareAcknowledged(false);
        setProgressNeedsReview(true);
        setProgressReviewed(false);
        setNotice('This action reference is linked to different details. The history is being refreshed; do not retry changed entries with that reference.');
        await refresh();
        actionRef.current = null;
        return false;
      }
      if (codeValue === 'CONFLICT_GAZETTEER_SOURCE_ID' || codeValue === 'CONTENT_GAZETTEER_HIERARCHY_INVALID' || codeValue === 'CONTENT_GAZETTEER_DUPLICATE_NAME') {
        setRetryAvailable(false);
        setUnresolvedAttempt(false);
        setPendingBatch(null);
        setProgressNeedsReview(true);
        setProgressReviewed(false);
        setNotice(readableError(new ApiRequestError(readable.message, { code: codeValue })).message);
        await refresh();
        actionRef.current = null;
        return false;
      }
      if (codeValue === 'CONTENT_GAZETTEER_REVISION_UNAVAILABLE') {
        setRetryAvailable(false);
        setUnresolvedAttempt(false);
        setPendingPrepareBody(null);
        setPendingBatch(null);
        actionRef.current = null;
        setNotice(readableError(new ApiRequestError(readable.message, { code: codeValue })).message);
        await refresh();
        return false;
      }
      if (codeValue === 'PERMISSION_SEPARATION_OF_DUTIES' || codeValue === 'PERMISSION_DEPARTMENT_REQUIRED' || codeValue === 'PERMISSION_STAFF_PROFILE_REQUIRED') {
        setRetryAvailable(false);
        setUnresolvedAttempt(false);
        setPendingPrepareBody(null);
        setPendingBatch(null);
        setNotice(readableError(new ApiRequestError(readable.message, { code: codeValue })).message);
        actionRef.current = null;
        return false;
      }
      if (!result.status || result.status >= 500) {
        setRetryAvailable(true);
        setUnresolvedAttempt(true);
        setNotice('We could not confirm whether this batch was added. Refresh the review history; if you retry, use the same batch and action reference.');
        await refresh();
        actionRef.current = null;
        return false;
      }
      setRetryAvailable(false);
      setUnresolvedAttempt(false);
      setPendingPrepareBody(null);
      setPendingBatch(null);
      actionRef.current = null;
      return false;
    }

    actionRef.current = null;
    setPendingPrepareBody(null);
    setPendingBatch(null);
    setRetryAvailable(false);
    setUnresolvedAttempt(false);
    setProgressNeedsReview(false);
    setProgressReviewed(false);
    setConfirmedLocationIdChange(false);
    if (action.kind === 'prepare' && result.value.revision) {
      setActiveRevisionId(result.value.revision.id);
      setNotice('The location-list draft is ready. Upload its entries in nine separate batches.');
    } else if (action.kind === 'upload' && typeof result.value.rowCount === 'number') {
      setNotice(`Batch ${Number(action.batchIndex) + 1} was accepted. The saved draft now contains ${result.value.rowCount} of 811 entries.`);
    } else if (action.kind === 'approve') {
      setNotice('The Executive decision was recorded. Refreshing the active location list.');
    } else if (action.kind === 'reject') {
      setNotice('The location-list draft was declined.');
    }
    await refresh();
    return true;
  };

  const cancelProtectedAction = () => {
    actionRef.current = null;
    setStepUpCooldownSeconds(0);
    stepUp.cancel();
    if (!unresolvedAttempt) {
      setPendingPrepareBody(null);
      setPendingBatch(null);
      setRetryAvailable(false);
    }
  };

  const currentBatchStatus = (index: number) => {
    if (currentRowCount >= Math.min((index + 1) * 100, 811)) return 'Uploaded';
    if (pendingBatch?.index === index) return retryAvailable ? 'Needs confirmation' : 'Waiting for confirmation';
    if (!alignedProgress && index === nextBatchIndex) return 'Progress needs review';
    return 'Not started';
  };

  return <section className="space-y-5" aria-labelledby="nigeria-gazetteer-heading">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-secondary">Location records</p>
        <h2 id="nigeria-gazetteer-heading" className="mt-1 text-2xl font-black">Nigeria location dataset</h2>
      <p className="mt-2 max-w-3xl text-sm text-secondary">Review the states, local government areas, and FCT Area Councils before preparing a location-list change. This list is not available in property forms until an Executive approves it and the saved status confirms the change.</p>
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge) || unresolvedAttempt || authenticatorStatusBusy || authenticatorBusy || authenticatorSetupOpen} onClick={onBack}>Back to location records</Button>
        <Button type="button" variant="secondary" loading={loading} disabled={loading || authenticatorStatusBusy || authenticatorBusy || authenticatorSetupOpen} onClick={() => void refresh()}>Refresh list and history</Button>
      </div>
    </header>

    {loading ? <LoadingState label="Loading the complete Nigeria location candidate…" /> : null}
    {readError ? <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert"><p>{readError.message}</p>{readError.requestId ? <details className="mt-2"><summary>Support details</summary><p>Reference: {readError.requestId}</p></details> : null}<Button type="button" variant="secondary" className="mt-2" onClick={() => void refresh()}>Try again</Button></div> : null}
    {notice ? <div role="status" className="rounded-lg bg-surface-container-low p-3 text-sm"><p>{notice}</p>{noticeRequestId ? <details className="mt-2"><summary>Support details</summary><p>Reference: {noticeRequestId}</p></details> : null}</div> : null}

    {!loading && !readError && status ? <section className="space-y-2 rounded-xl border border-outline-variant/20 bg-white p-4" aria-label="Current active Nigeria location dataset">
      <h3 className="font-bold">Current active Nigeria location dataset</h3>
      <p>Status: <strong>{status.state === 'configured' ? 'Configured' : status.state === 'unconfigured' ? 'Not set up yet' : 'Unavailable'}</strong></p>
      <p>Dataset revision: <strong>{status.revision}</strong></p>
      {status.activeDataset ? <p className="text-sm text-secondary">Active source: {typeof status.activeDataset.sourceKind === 'string' ? status.activeDataset.sourceKind.replaceAll('_', ' ') : 'Not reported'} · {Number(status.activeDataset.rowCount) || 'Entry count unavailable'} entries{typeof status.activeDataset.approvedAt === 'string' ? ` · approved ${dateLabel(status.activeDataset.approvedAt)}` : ''}.</p> : <p className="text-sm text-secondary">No approved location dataset is currently active.</p>}
      {status.state === 'unavailable' ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm">The active location dataset is temporarily unavailable. You can still review the candidate, but it will not be shown as active.</p> : null}
    </section> : null}

    {!loading && canRead && !canReadManagement ? <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm">This staff profile can review the candidate list, but cannot view the saved list or its review history. Use an authorized Data &amp; Market Intelligence, Executive, or Internal Audit profile for those details.</p> : null}

    {!loading && !readError && candidate ? <section className="space-y-4 rounded-xl border border-outline-variant/20 bg-white p-4" aria-label="Complete Nigeria location candidate">
      <div>
        <h3 className="font-bold">Candidate source and attribution</h3>
        <p className="mt-1">{candidate.sourceAttribution.dataset} · {candidate.sourceAttribution.datasetDate} · {candidate.sourceAttribution.license}</p>
        <p className="mt-1 text-sm text-secondary">Lineage: {candidate.sourceAttribution.lineage}</p>
        <p className="mt-1 break-words text-sm text-secondary">Constitutional reference: {candidate.sourceAttribution.constitutionalReference}</p>
        <p className="mt-1 text-sm text-secondary">{candidate.sourceAttribution.classificationNote}</p>
        {safeExternalUrl(candidate.sourceAttribution.datasetUrl) ? <a className="mt-2 inline-block text-sm underline" href={safeExternalUrl(candidate.sourceAttribution.datasetUrl) ?? undefined} target="_blank" rel="noopener noreferrer">View the source dataset</a> : <p className="mt-2 text-sm text-secondary">Source link unavailable.</p>}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5" aria-label="Candidate entry counts">
        {[
          ['States', candidate.actualCounts.states, candidate.expectedCounts.states],
          ['Constitutional local government areas', candidate.actualCounts.constitutionalLocalGovernmentAreas, candidate.expectedCounts.constitutionalLocalGovernmentAreas],
          ['FCT Area Councils', candidate.actualCounts.fctAreaCouncils, candidate.expectedCounts.fctAreaCouncils],
          ['Local government areas and FCT councils', candidate.actualCounts.lgaSelectorEntries, candidate.expectedCounts.lgaSelectorEntries],
          ['Total entries', candidate.actualCounts.totalEntries, candidate.expectedCounts.totalEntries],
        ].map(([label, actual, expected]) => <div key={String(label)} className="rounded-lg bg-surface-container-low p-3 text-sm"><p className="text-secondary">{label}</p><p className="mt-1 font-bold">{actual} / {expected}</p></div>)}
      </div>
      <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-950">The codes in this review copy are temporary references, not the location codes used on listings or projects. After approval, those forms will use codes from the newly approved list. The six FCT Area Councils appear alongside local government areas because the location form uses one selection level for both.</p>
      {!candidateReady ? <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert"><p>This candidate is incomplete and cannot be prepared.</p><ul className="mt-1 list-inside list-disc">{candidateErrors.map((error) => <li key={error}>{error}</li>)}</ul></div> : null}
      <details onToggle={(event) => setShowCandidateEntries(event.currentTarget.open)}>
        <summary className="cursor-pointer font-semibold">Review all {candidate.entries.length} candidate entries</summary>
        {showCandidateEntries ? <div className="mt-3 space-y-2">
          {groupedStates.map(({ state, children }) => {
            const isFct = isFctName(state.name);
            return <details key={state.externalId} className="rounded-lg border border-outline-variant/15 p-3">
              <summary className="cursor-pointer font-semibold">{state.name} · {children.length} {isFct ? 'Area Councils' : 'local government areas'}</summary>
            <ul className="mt-2 space-y-1 text-sm">{[state, ...children].map((entry) => <li key={entry.externalId} className="break-words"><span className="font-medium">{entry.name}</span><span className="ml-2 text-xs text-secondary">{entry.level === 'state' ? 'State' : isFct ? 'FCT Area Council · listed with local government areas' : 'Local government area'}</span><span className="block font-mono text-xs text-secondary">Candidate reference: {entry.externalId}</span>{entry.parentExternalId ? <span className="block font-mono text-xs text-secondary">Parent candidate reference: {entry.parentExternalId}</span> : null}</li>)}</ul>
            </details>;
          })}
        </div> : null}
      </details>
      <p className="text-xs text-secondary">This candidate contains no cities, wards, neighbourhoods, areas, estates, boundaries, or coordinates.</p>
    </section> : null}

    {!loading && candidateReady && canStartNewRevision && canPrepare ? <section className="space-y-3 rounded-xl border border-outline-variant/20 bg-white p-4" aria-label="Prepare location-list draft">
      <h3 className="font-bold">Prepare for independent review</h3>
      <p className="text-sm text-secondary">Preparing creates a draft only. Uploading all entries does not make them available in listing or project forms. An authorized Executive must review the complete draft separately.</p>
      <label className="flex items-start gap-2"><input type="checkbox" checked={prepareAcknowledged} onChange={(event) => setPrepareAcknowledged(event.target.checked)} /><span>I have reviewed the source, counts, and location hierarchy and want to prepare this candidate for review.</span></label>
      <label className="block text-sm font-semibold">Reason for preparing this list<textarea aria-label="Reason for preparing complete Nigeria location list" rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 w-full rounded-lg border border-outline-variant/30 px-3 py-2 font-normal" /></label>
      {!historyComplete ? <p role="status" className="text-sm text-amber-900">Load the earlier history before preparing another revision, so an existing draft is not duplicated.</p> : null}
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={!prepareAcknowledged || !reason.trim() || !statusAllowsMutation || !canPrepare || !historyComplete || stepUp.busy || Boolean(stepUp.challenge) || Boolean(pendingPrepareBody)} onClick={() => prepare(false)}>Prepare location list</Button>{pendingPrepareBody && retryAvailable ? <Button type="button" variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => prepare(true)}>Retry the same request</Button> : null}<Button type="button" variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge) || unresolvedAttempt} onClick={onBack}>Cancel before preparing</Button></div>
      {!canPrepare ? <p role="status">Only an authorized Data &amp; Market Intelligence staff profile can prepare this list.</p> : null}
    </section> : null}

    {!loading && candidateReady && canStartNewRevision && !canPrepare ? <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm">This staff profile can review the candidate but cannot prepare it. An authorized Data &amp; Market Intelligence profile can prepare a draft.</p> : null}

    {activeRevision ? <section className="space-y-4 rounded-xl border border-outline-variant/20 bg-white p-4" aria-label="Location-list draft progress">
      <div>
        <h3 className="font-bold">{activeRevision.state === 'approved' ? currentRevisionIsActive ? 'Approved and active location list' : 'Approved location-list revision' : activeRevision.state === 'rejected' ? 'Declined location-list revision' : currentRowCount === 811 ? 'Awaiting Executive review' : 'Location-list draft'}</h3>
        <p className="mt-1 text-sm">Revision based on list {activeRevision.baseRevision} · {currentRowCount} of 811 entries</p>
        <p className="mt-1 text-xs text-secondary">Source: {activeRevision.sourceReference}</p>
        <p className="mt-1 text-xs text-secondary">Prepared by {activeRevision.preparedBy === currentIdentityId ? 'your account' : currentIdentityId ? 'another staff account' : 'a staff account'} · {dateLabel(activeRevision.createdAt)} · {activeRevision.digest ? `Review digest: ${activeRevision.digest}` : 'Review digest not yet available'}</p>
      </div>
      {currentRevisionIsActive ? <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-900">The approved revision matches the current active-list number and the saved status reports 811 entries.</p> : activeRevision.state === 'approved' ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm">This revision is approved, but the current status does not confirm it as the active 811-entry list.</p> : null}
      {activeRevision.state === 'draft' && currentRowCount < 811 ? <div>
        <h4 className="font-semibold">Upload progress</h4>
        <ol className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{batches.map((batch, index) => <li key={index} className="rounded-lg bg-surface-container-low p-3 text-sm"><p className="font-semibold">Batch {index + 1} of {batches.length} · {batch.length} entries</p><p className="mt-1" role="status">{currentBatchStatus(index)}</p></li>)}</ol>
        {!alignedProgress ? <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">The saved entry count does not align with a completed batch. Refresh and ask Data &amp; Market Intelligence to review it before continuing.</p> : null}
        {progressNeedsReview ? <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950"><p>Review the refreshed saved progress before continuing. The last response could not be applied automatically.</p><label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={progressReviewed} onChange={(event) => setProgressReviewed(event.target.checked)} /><span>I have reviewed the current list number and batch progress.</span></label></div> : null}
        {pendingBatch && retryAvailable ? <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{unresolvedAttempt ? <p>The batch outcome is uncertain. Retry the same batch to confirm its result before continuing.</p> : <p>Continue this same batch with a fresh authenticator confirmation.</p>}<Button type="button" variant="secondary" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => startBatch(pendingBatch.index, true)}>Retry batch {pendingBatch.index + 1} with the same details</Button></div> : null}
        {currentRowCount < 811 && alignedProgress && canPrepare && currentRowCount === nextBatchIndex * 100 ? <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" disabled={loading || Boolean(readError) || !statusAllowsMutation || !revisionsLoaded || stepUp.busy || Boolean(stepUp.challenge) || unresolvedAttempt || Boolean(pendingBatch) || currentRevisionIsActive || (progressNeedsReview && !progressReviewed)} loading={stepUp.busy} onClick={() => startBatch(nextBatchIndex, false)}>Upload batch {nextBatchIndex + 1} of {batches.length}</Button>
        </div> : null}
        {!canPrepare ? <p role="status" className="mt-3 text-sm">Only Data &amp; Market Intelligence can upload entries to this draft.</p> : null}
        <p className="mt-3 text-xs text-secondary">Each batch is a separate request and needs fresh authenticator confirmation. A retry after an uncertain response uses the identical entries and the same action reference.</p>
      </div> : null}
      {activeRevision.state === 'draft' && currentRowCount === 811 ? <div className="space-y-3 border-t border-outline-variant/20 pt-3">
        {unresolvedAttempt && pendingBatch ? <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950"><p>The last batch may already be included in the saved count. Confirm that exact batch before asking for a review.</p><Button type="button" variant="secondary" className="mt-2" disabled={stepUp.busy || Boolean(stepUp.challenge)} onClick={() => startBatch(pendingBatch.index, true)}>Retry the same batch</Button></div> : null}
        {progressNeedsReview && canDecideActiveRevision ? <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950"><p>Review the refreshed saved progress before a decision. The last response could not be applied automatically.</p><label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={progressReviewed} onChange={(event) => setProgressReviewed(event.target.checked)} /><span>I have reviewed the current list number and batch progress.</span></label></div> : null}
        <h4 className="font-semibold">Independent Executive review</h4>
        {canDecideActiveRevision ? <>
          {status && status.revision > 0 ? <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><p className="font-semibold">Approving this update changes the active location IDs.</p><p>Existing listing and project location references, and saved title-verification state-band IDs, will not be updated automatically. Those records may need separate review.</p><label className="flex items-start gap-2"><input type="checkbox" checked={confirmedLocationIdChange} onChange={(event) => setConfirmedLocationIdChange(event.target.checked)} /><span>I understand existing location references will not be updated automatically.</span></label></div> : null}
          <label className="block text-sm font-semibold">Decision reason<textarea aria-label="Decision reason for complete Nigeria location list" rows={2} maxLength={500} value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} className="mt-1 w-full rounded-lg border border-outline-variant/30 px-3 py-2 font-normal" /></label>
          <div className="flex flex-wrap gap-2"><Button type="button" disabled={unresolvedAttempt || (progressNeedsReview && !progressReviewed) || !decisionReason.trim() || (Boolean(status && status.revision > 0) && !confirmedLocationIdChange) || stepUp.busy || Boolean(stepUp.challenge) || authenticatorStatusBusy || authenticatorBusy || authenticatorSetupOpen} onClick={() => decide(activeRevision, 'approved')}>Approve complete location list</Button><Button type="button" variant="secondary" disabled={unresolvedAttempt || (progressNeedsReview && !progressReviewed) || !decisionReason.trim() || stepUp.busy || Boolean(stepUp.challenge) || authenticatorStatusBusy || authenticatorBusy || authenticatorSetupOpen} onClick={() => decide(activeRevision, 'rejected')}>Decline draft</Button></div>
        </> : <p role="status" className="text-sm">{decisionAccessMessage}</p>}
      </div> : null}
      {activeRevision.state === 'rejected' ? <p role="status">This candidate was declined. Review the recorded decision and prepare a new revision only if needed.</p> : null}
    </section> : null}

    {!loading && revisions.length ? <section className="space-y-3" aria-labelledby="nigeria-gazetteer-history-heading">
      <h3 id="nigeria-gazetteer-history-heading" className="font-bold">Location-list review history</h3>
      <ol className="space-y-2">{candidateRevisions.map((revision) => <li key={revision.id} className="rounded-lg border border-outline-variant/15 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{revision.rowCount} entries · {revision.state === 'draft' && revision.rowCount === 811 ? 'Awaiting Executive review' : revision.state === 'approved' ? 'Approved' : revision.state === 'rejected' ? 'Declined' : 'Draft'}</strong><span>{dateLabel(revision.createdAt)}</span></div><p className="mt-1 text-secondary">Prepared by {revision.preparedBy === currentIdentityId ? 'your account' : currentIdentityId ? 'another staff account' : 'a staff account'} · based on list {revision.baseRevision}</p><p className="mt-1">{revision.reason}</p></li>)}</ol>
      {nextCursor ? <Button type="button" variant="secondary" loading={loadingMore} disabled={loadingMore} onClick={() => void loadMore()}>Load earlier changes</Button> : null}
    </section> : null}
    {!loading && !candidateRevisions.length ? <p className="rounded-lg border border-outline-variant/20 p-4 text-sm text-secondary">There are no complete location-list revisions to review yet.</p> : null}
    <p className="text-xs text-secondary">Location data may be used after approval. Approval does not automatically update existing listing or project records.</p>
    {authenticatorSetupOpen ? <ModalPortal><div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="location-authenticator-heading" aria-describedby="location-authenticator-description" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="location-authenticator-heading" className="text-xl font-black">Set up an authenticator</h3>
            <p id="location-authenticator-description" className="mt-2 text-sm text-secondary">Your location-list draft is saved. Approval has not been submitted and will still need a fresh confirmation after setup.</p>
          </div>
          <Button type="button" variant="secondary" disabled={authenticatorBusy || authenticatorStatusBusy} onClick={closeAuthenticatorSetup}>Close</Button>
        </div>
        {authenticatorError ? <div role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-900"><p>{authenticatorError.message}</p>{authenticatorError.requestId ? <details className="mt-2"><summary>Support details</summary><p>Reference: {authenticatorError.requestId}</p></details> : null}</div> : null}
        {authenticatorEnrollmentConfirmed && !authenticatorEnrollment ? <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <p>Authenticator confirmation was received. Check your account status before continuing.</p>
          <Button type="button" className="mt-3" disabled={authenticatorBusy} loading={authenticatorBusy} onClick={() => void checkAuthenticatorAfterEnrollment()}>Check setup status</Button>
        </div> : null}
        {!authenticatorEnrollmentConfirmed && !authenticatorEnrollment && authenticatorEnabled === false ? <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(event) => void beginAuthenticatorEnrollment(event)}>
          <label className="min-w-56 flex-1 space-y-1 text-sm font-semibold">Current account password
            <input type="password" autoComplete="current-password" value={authenticatorPassword} onChange={(event) => setAuthenticatorPassword(event.target.value)} className="w-full rounded-lg border border-outline-variant/30 px-3 py-2 font-normal" />
          </label>
          <Button type="submit" disabled={authenticatorBusy || !authenticatorPassword} loading={authenticatorBusy} loadingLabel="Preparing…">Continue setup</Button>
        </form> : null}
        {authenticatorEnrollment ? <div className="mt-4 rounded-xl bg-surface-container-low p-4">
          <p className="text-sm">Scan this code with your authenticator app before {dateLabel(authenticatorEnrollment.expiresAt)}.</p>
          <p className="mt-2 text-sm">Account label: <strong>{authenticatorAccountLabel}</strong></p>
          <div className="mt-3 flex justify-center"><AuthenticatorEnrollmentQrCode provisioningUri={authenticatorEnrollment.provisioningUri} /></div>
          <details className="mt-3 rounded-lg border border-outline-variant/20 bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold">Set up manually with a key</summary>
            <p className="mt-2 text-xs text-secondary">REALTIQ · {authenticatorAccountLabel}. Keep this key private.</p>
            <code className="mt-2 block break-all rounded bg-surface-container-low p-3 text-sm select-all" aria-label="Authenticator setup key">{authenticatorEnrollment.secret}</code>
          </details>
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(event) => void confirmAuthenticatorEnrollment(event)}>
            <label className="min-w-48 flex-1 space-y-1 text-sm font-semibold">Six-digit authenticator code
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={authenticatorCode} onChange={(event) => setAuthenticatorCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-lg border border-outline-variant/30 px-3 py-2 font-normal" />
            </label>
            <Button type="submit" disabled={authenticatorBusy || authenticatorCode.length !== 6 || authenticatorCooldownSeconds > 0} loading={authenticatorBusy} loadingLabel="Checking…">Confirm authenticator</Button>
          </form>
          {authenticatorCooldownSeconds > 0 ? <p role="status" className="mt-2 text-sm text-secondary">Wait {authenticatorCooldownSeconds} seconds before trying another code.</p> : null}
        </div> : null}
        <p className="mt-4 text-xs text-secondary">Setting up an authenticator does not approve or activate the location list. After setup, review the list and choose approval again.</p>
      </section>
    </div></ModalPortal> : null}
    <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} retryAfterSeconds={stepUpCooldownSeconds} onCancel={cancelProtectedAction} onSubmit={completeProtectedAction} />
  </section>;
};

export default NigeriaGazetteerCandidateSetup;
