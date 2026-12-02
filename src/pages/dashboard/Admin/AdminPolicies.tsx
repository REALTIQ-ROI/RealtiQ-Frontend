import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import './AdminPolicies.css';
import AdminPolicyValueEditor from '../../../components/admin/AdminPolicyValueEditor';
import AdminLayout from '../../../components/layout/AdminLayout';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import Button from '../../../components/ui/Button';
import LoadingState from '../../../components/ui/LoadingState';
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { ApiRequestError } from '../../../lib/axios';
import { useAuth } from '../../../contexts/AuthContext';
import { useMapConfig } from '../../../contexts/MapConfigContext';
import type { MapsConfig, SupportedMapProvider } from '../../../services/mapsConfigService';
import { hasAdminCapability } from '../../../services/adminAccessService';
import { staffAccessChangeService, type AdminStaffRecord } from '../../../services/staffAccessChangeService';
import {
  adminPolicyService,
  type AdminPolicyJsonValue,
  type AdminPolicyKey,
  type AdminPolicyRevision,
  type AdminPolicySnapshot,
  type AdminPolicyValue,
  type PrepareAdminPolicyRevisionInput,
  type EffectiveRetentionPeriod,
} from '../../../services/adminPolicyService';
import {
  adminPolicyKeys,
  getAdminPolicyCategories,
  getAdminPolicyMetadata,
  retentionPeriodFields,
} from '../../../services/adminPolicyRegistry';
import {
  createPolicyDraft,
  findPolicySchemaDrift,
  resizePolicyArraysForCount,
  serializePolicyDraft,
  updatePolicyDraftAtPath,
} from '../../../services/adminPolicyForm';

interface PolicyPanelState {
  policy?: AdminPolicySnapshot;
  revisions: AdminPolicyRevision[];
  nextCursor: string | null;
  loading: boolean;
  historyLoading: boolean;
  loadingMore: boolean;
  writeDenied: boolean;
  policyError: string | null;
  historyError: string | null;
  validationErrors: string[];
  notice: string | null;
  needsReview: boolean;
}

type PolicyPanels = Record<AdminPolicyKey, PolicyPanelState>;
type ActiveAction = { key: AdminPolicyKey; kind: 'prepare' | 'approved' | 'rejected' };
type EditorDraft = {
  value: Record<string, unknown>;
  reason: string;
};

const makePanel = (): PolicyPanelState => ({
  revisions: [], nextCursor: null, loading: true, historyLoading: false, loadingMore: false,
  writeDenied: false, policyError: null, historyError: null, validationErrors: [], notice: null, needsReview: false,
});

const makePanels = (): PolicyPanels => Object.fromEntries(adminPolicyKeys.map((key) => [key, makePanel()])) as PolicyPanels;
const makeRequestVersions = () => Object.fromEntries(adminPolicyKeys.map((key) => [key, 0])) as Record<AdminPolicyKey, number>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const policyValueForDisplay = (key: AdminPolicyKey, value: AdminPolicyJsonValue | null): AdminPolicyJsonValue | null => {
  if (key !== 'company_verification' || !isObject(value)) return value;
  return Object.prototype.hasOwnProperty.call(value, 'internationalIds')
    ? { internationalIds: value.internationalIds as AdminPolicyJsonValue }
    : {};
};

const safeDate = (value?: string | null) => {
  if (!value) return 'Not recorded';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Not recorded' : parsed.toLocaleString('en-NG');
};

const sensitiveKey = /^(?:secret|password|token|api[_-]?key|private[_-]?key|client[_-]?secret|provider[_-]?secret)$/i;

const hasSensitiveFields = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(hasSensitiveFields);
  if (!isObject(value)) return false;
  return Object.entries(value).some(([key, nested]) => sensitiveKey.test(key) || hasSensitiveFields(nested));
};

const redactSensitiveFields = (value: AdminPolicyJsonValue): AdminPolicyJsonValue => {
  if (Array.isArray(value)) return value.map(redactSensitiveFields);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
    key,
    sensitiveKey.test(key) ? '[redacted]' : redactSensitiveFields(nested as AdminPolicyJsonValue),
  ]));
};

const humanizeKey = (key: string) => key
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/[_-]+/g, ' ')
  .replace(/^./, (first) => first.toUpperCase());

const PolicyValueDisplay = ({ value }: { value: AdminPolicyJsonValue | null }) => {
  if (value === null) return <span className="text-secondary">Null</span>;
  if (typeof value === 'boolean') return <span>{value ? 'Enabled' : 'Disabled'}</span>;
  if (typeof value === 'number') return <span>{value}</span>;
  if (typeof value === 'string') return <span className="break-words">{value || 'Empty'}</span>;
  if (Array.isArray(value)) {
    return value.length
      ? <ul className="list-disc space-y-1 pl-5">{value.map((item, index) => <li key={index}><PolicyValueDisplay value={item} /></li>)}</ul>
      : <span className="text-secondary">No entries</span>;
  }
  const safeEntries = Object.entries(redactSensitiveFields(value) as Record<string, AdminPolicyJsonValue>);
  if (!safeEntries.length) return <span className="text-secondary">No values</span>;
  return <dl className="space-y-2">{safeEntries.map(([key, nested]) => <div key={key}>
    <dt className="font-semibold">{humanizeKey(key)}</dt>
    <dd className="mt-0.5 break-words pl-3"><PolicyValueDisplay value={nested} /></dd>
  </div>)}</dl>;
};

const errorText = (error: unknown) => {
  if (error instanceof ApiRequestError) {
    const code = error.code ? ` (${error.code})` : '';
    const requestId = error.requestId ? ` · Support reference: ${error.requestId}` : '';
    return `${error.message}${code}${requestId}`;
  }
  return error instanceof Error ? error.message : 'The policy request could not be completed.';
};

const requestIdSuffix = (error: unknown) => error instanceof ApiRequestError && error.requestId
  ? ` Support reference: ${error.requestId}.`
  : '';

const isPolicyWriteDenied = (code: string | null | undefined) =>
  code === 'PERMISSION_DEPARTMENT_REQUIRED'
  || code === 'PERMISSION_STAFF_PROFILE_REQUIRED'
  || code === 'AUTH_PROFILE_FORBIDDEN';

const validationMessages = (error: unknown): string[] => {
  if (!(error instanceof ApiRequestError)) return [];
  return (error.fieldErrors ?? []).flatMap(({ path, msg }) => {
    const safeMessage = typeof msg === 'string' ? msg.trim() : '';
    if (!safeMessage) return [];
    return [path ? `${path}: ${safeMessage}` : safeMessage];
  });
};

const draftSignature = (draft: EditorDraft) => JSON.stringify(draft);
const retentionModesKey = '__retentionPeriodModes';
const retentionInputsKey = '__retentionPeriodInputs';
type RetentionPeriodMode = 'environment' | 'console';

const effectiveRetentionPeriodsReady = (periods: EffectiveRetentionPeriod[] | undefined) =>
  Array.isArray(periods) && retentionPeriodFields.every(({ key }) => {
    const period = periods.find((item) => item.key === key);
    return Boolean(period && period.unit === 'days'
      && ['database', 'environment'].includes(period.source)
      && Number.isInteger(period.value) && period.value >= 1 && period.value <= 36500
      && Number.isInteger(period.environmentDefault) && period.environmentDefault >= 1 && period.environmentDefault <= 36500
      && typeof period.environmentVariable === 'string' && period.environmentVariable.length > 0);
  });

const createPolicyEditorDraft = (policyKey: AdminPolicyKey, fields: ReturnType<typeof getAdminPolicyMetadata>['fields'], policy?: AdminPolicySnapshot): EditorDraft => {
  const value = createPolicyDraft(fields, policy?.value ?? null);
  if (policyKey === 'retention') {
    const policyValue = isObject(policy?.value) ? policy.value : {};
    const modes: Record<string, RetentionPeriodMode> = {};
    const inputs: Record<string, string> = {};
    for (const { key } of retentionPeriodFields) {
      const effective = policy?.effectiveRetentionPeriods?.find((item) => item.key === key);
      modes[key] = effective?.source === 'database' ? 'console' : 'environment';
      const persisted = policyValue[key];
      const input = typeof persisted === 'number' ? persisted : effective?.value;
      inputs[key] = typeof input === 'number' ? String(input) : '';
    }
    value[retentionModesKey] = modes;
    value[retentionInputsKey] = inputs;
  }
  return { value, reason: '' };
};

const retentionModeFor = (draft: Record<string, unknown>, key: string): RetentionPeriodMode => {
  const modes = isObject(draft[retentionModesKey]) ? draft[retentionModesKey] : {};
  return modes[key] === 'console' ? 'console' : 'environment';
};

const retentionInputFor = (draft: Record<string, unknown>, key: string): string => {
  const inputs = isObject(draft[retentionInputsKey]) ? draft[retentionInputsKey] : {};
  return typeof inputs[key] === 'string' ? inputs[key] as string : '';
};

interface PolicyEditorProps {
  policyKey: AdminPolicyKey;
  panel: PolicyPanelState;
  draftResetVersion: number;
  currentIdentityId: string | null;
  canManage: boolean;
  canApprove: boolean;
  mapConfig: MapsConfig | null;
  mapConfigStatus: 'loading' | 'error' | 'ready';
  onRetryMapConfig: () => void;
  hasMapCredential: (provider: SupportedMapProvider['id']) => boolean;
  protectedBusy: boolean;
  onPrepare: (key: AdminPolicyKey, value: AdminPolicyValue, reason: string) => Promise<void>;
  onDecision: (key: AdminPolicyKey, revision: AdminPolicyRevision, decision: 'approved' | 'rejected') => Promise<void>;
  onLoadMore: (key: AdminPolicyKey) => Promise<void>;
  onRetry: (key: AdminPolicyKey) => void;
  onAcknowledgeReview: (key: AdminPolicyKey) => void;
  onDirtyChange: (dirty: boolean) => void;
  canLoadVerificationRecipients: boolean;
}

const PolicyEditor = ({
  policyKey, panel, draftResetVersion, currentIdentityId, canManage, canApprove, mapConfig, mapConfigStatus, onRetryMapConfig, hasMapCredential, protectedBusy, onPrepare, onDecision, onLoadMore,
  onRetry, onAcknowledgeReview, onDirtyChange, canLoadVerificationRecipients,
}: PolicyEditorProps) => {
  const metadata = getAdminPolicyMetadata(policyKey);
  const policy = panel.policy;
  const availableMapProviders = policyKey === 'map_display_provider'
    ? (mapConfig?.supportedProviders ?? []).filter((provider) => hasMapCredential(provider.id))
    : [];
  const mapProviderOptions = availableMapProviders.map((provider) => ({ value: provider.id, label: provider.label }));
  const [draft, setDraft] = useState<EditorDraft>(() => createPolicyEditorDraft(policyKey, metadata.fields, policy));
  const [formError, setFormError] = useState<string | null>(null);
  const baseline = useRef(draftSignature(draft));
  const [dirty, setDirty] = useState(false);
  const lastDraftResetVersion = useRef(draftResetVersion);
  const keepFormEmptyAfterSubmit = useRef(false);
  const [verificationRecipientCandidates, setVerificationRecipientCandidates] = useState<AdminStaffRecord[]>([]);
  const [verificationRecipientDirectoryStatus, setVerificationRecipientDirectoryStatus] = useState<'idle' | 'loading' | 'ready' | 'error' | 'restricted'>('idle');
  const [verificationRecipientDirectoryError, setVerificationRecipientDirectoryError] = useState<string | null>(null);
  const verificationRecipientDirectoryRequestVersion = useRef(0);
  const policyFingerprint = policy ? JSON.stringify({ revision: policy.revision, state: policy.state, value: policy.value, effectiveRetentionPeriods: policy.effectiveRetentionPeriods }) : null;
  const initializedPolicyFingerprint = useRef(policyFingerprint);

  useEffect(() => {
    if (!policy || !policyFingerprint || initializedPolicyFingerprint.current === policyFingerprint) return;
    initializedPolicyFingerprint.current = policyFingerprint;
    if (keepFormEmptyAfterSubmit.current) return;
    if (draftSignature(draft) !== baseline.current) return;
    const next = createPolicyEditorDraft(policyKey, metadata.fields, policy);
    baseline.current = draftSignature(next);
    setDraft(next);
  }, [draft, metadata.fields, policy, policyFingerprint, policyKey]);

  useEffect(() => {
    const nextDirty = draftSignature(draft) !== baseline.current;
    setDirty(nextDirty);
    onDirtyChange(nextDirty);
  }, [draft, onDirtyChange]);

  useEffect(() => {
    if (lastDraftResetVersion.current === draftResetVersion) return;
    lastDraftResetVersion.current = draftResetVersion;
    keepFormEmptyAfterSubmit.current = true;
    const emptyDraft = createPolicyEditorDraft(policyKey, metadata.fields);
    baseline.current = draftSignature(emptyDraft);
    setDraft(emptyDraft);
    setFormError(null);
    setDirty(false);
    onDirtyChange(false);
  }, [draftResetVersion, metadata.fields, onDirtyChange, policyKey]);

  useEffect(() => {
    if (!dirty) return undefined;
    const preventAccidentalExit = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', preventAccidentalExit);
    return () => window.removeEventListener('beforeunload', preventAccidentalExit);
  }, [dirty]);

  const loadVerificationRecipientCandidates = useCallback(async () => {
    const requestVersion = ++verificationRecipientDirectoryRequestVersion.current;
    setVerificationRecipientDirectoryError(null);
    if (!canLoadVerificationRecipients) {
      setVerificationRecipientDirectoryStatus('restricted');
      setVerificationRecipientCandidates([]);
      return;
    }
    setVerificationRecipientDirectoryStatus('loading');
    try {
      const records = await staffAccessChangeService.listVerificationCaseReviewRecipientCandidates();
      if (verificationRecipientDirectoryRequestVersion.current !== requestVersion) return;
      setVerificationRecipientCandidates(records);
      setVerificationRecipientDirectoryStatus('ready');
    } catch (error) {
      if (verificationRecipientDirectoryRequestVersion.current !== requestVersion) return;
      setVerificationRecipientDirectoryStatus('error');
      setVerificationRecipientDirectoryError(errorText(error));
    }
  }, [canLoadVerificationRecipients]);

  useEffect(() => {
    if (policyKey !== 'verification_case_review' || !canManage) return undefined;
    void loadVerificationRecipientCandidates();
    return () => { verificationRecipientDirectoryRequestVersion.current += 1; };
  }, [canManage, loadVerificationRecipientCandidates, policyKey]);

  useEffect(() => {
    if (!dirty) return undefined;
    const confirmPolicyNavigation = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target || event.defaultPrevented) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.origin === window.location.origin
        && (destination.pathname !== window.location.pathname || destination.search !== window.location.search)) {
        if (!window.confirm('Discard unsaved policy changes and leave this page?')) {
          event.preventDefault();
          event.stopImmediatePropagation();
        } else {
          onDirtyChange(false);
        }
      }
    };
    document.addEventListener('click', confirmPolicyNavigation, true);
    return () => document.removeEventListener('click', confirmPolicyNavigation, true);
  }, [dirty, onDirtyChange]);

  const updateValue = (path: Array<string | number>, nextValue: unknown) => {
    keepFormEmptyAfterSubmit.current = false;
    setDraft((current) => {
      const topLevelField = path.length === 1 && typeof path[0] === 'string'
        ? metadata.fields.find((field) => field.key === path[0])
        : undefined;
      const value = topLevelField?.type === 'number'
        ? resizePolicyArraysForCount(metadata.fields, current.value, topLevelField.key, nextValue)
        : updatePolicyDraftAtPath(current.value, path, nextValue) as Record<string, unknown>;
      return { ...current, value };
    });
    setFormError(null);
  };

  const updateReason = (reason: string) => {
    keepFormEmptyAfterSubmit.current = false;
    setDraft((current) => ({ ...current, reason }));
    setFormError(null);
  };

  const updateRetentionChoice = (key: string, mode: RetentionPeriodMode) => {
    keepFormEmptyAfterSubmit.current = false;
    setDraft((current) => {
      const modes = isObject(current.value[retentionModesKey]) ? current.value[retentionModesKey] : {};
      return { ...current, value: { ...current.value, [retentionModesKey]: { ...modes, [key]: mode } } };
    });
    setFormError(null);
  };

  const updateRetentionInput = (key: string, input: string) => {
    keepFormEmptyAfterSubmit.current = false;
    setDraft((current) => {
      const inputs = isObject(current.value[retentionInputsKey]) ? current.value[retentionInputsKey] : {};
      return { ...current, value: { ...current.value, [retentionInputsKey]: { ...inputs, [key]: input } } };
    });
    setFormError(null);
  };

  const verificationRecipientDraft = draft.value.seniorRecipientIds;
  const selectedVerificationRecipientIds = Array.isArray(verificationRecipientDraft) ? verificationRecipientDraft : [];
  const availableVerificationRecipientIds = useMemo(() => new Set(verificationRecipientCandidates.map(({ identityId }) => identityId)), [verificationRecipientCandidates]);
  const verificationRecipientEnumOptions = useMemo(() => Object.fromEntries(Array.from({ length: 50 }, (_, index) => {
    const currentId = typeof selectedVerificationRecipientIds[index] === 'string' ? selectedVerificationRecipientIds[index] as string : '';
    const selectedElsewhere = new Set(selectedVerificationRecipientIds
      .filter((recipientId, selectedIndex): recipientId is string => selectedIndex !== index && typeof recipientId === 'string'));
    const options = verificationRecipientCandidates.map((record) => {
      const name = record.name?.trim() || record.email?.trim() || 'Unnamed admin';
      const emailSuffix = record.name?.trim() && record.email?.trim() ? ` · ${record.email.trim()}` : '';
      const departments = record.departments?.map((department) => ({
        trust_safety: 'Trust & Safety',
        executive: 'Executive',
      }[department] ?? department.replaceAll('_', ' '))).join(' + ') || 'Executive';
      return {
        value: record.identityId,
        label: `${name} · Admin · ${departments}${emailSuffix}`,
        disabled: selectedElsewhere.has(record.identityId),
      };
    });
    if (currentId && !availableVerificationRecipientIds.has(currentId)) {
      const label = verificationRecipientDirectoryStatus === 'ready'
        ? 'Previously selected recipient (no longer available in the staff directory)'
        : 'Previously selected recipient (availability not confirmed)';
      options.unshift({ value: currentId, label, disabled: true });
    }
    return [`seniorRecipientIds.${index}`, options];
  })), [availableVerificationRecipientIds, selectedVerificationRecipientIds, verificationRecipientDirectoryStatus, verificationRecipientCandidates]);
  const selectedVerificationRecipientsAreListed = selectedVerificationRecipientIds.every((identityId) =>
    typeof identityId === 'string' && availableVerificationRecipientIds.has(identityId));
  const selectedExecutiveCandidatesWithoutTrustSafety = selectedVerificationRecipientIds.some((identityId) => {
    if (typeof identityId !== 'string') return false;
    const record = verificationRecipientCandidates.find((candidate) => candidate.identityId === identityId);
    return Boolean(record && !record.departments?.includes('trust_safety'));
  });
  const verificationRecipientDirectoryReady = verificationRecipientDirectoryStatus === 'ready' && verificationRecipientCandidates.length > 0;

  const parseValue = (): AdminPolicyValue | null => {
    const valueDraft = { ...draft.value };
    if (policyKey === 'retention') {
      const periodErrors: string[] = [];
      delete valueDraft[retentionModesKey];
      const inputs = isObject(draft.value[retentionInputsKey]) ? draft.value[retentionInputsKey] : {};
      delete valueDraft[retentionInputsKey];
      for (const { key, label } of retentionPeriodFields) {
        if (retentionModeFor(draft.value, key) === 'environment') {
          delete valueDraft[key];
          continue;
        }
        const raw = inputs[key];
        const number = typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
        if (!Number.isInteger(number) || number < 1 || number > 36500) {
          periodErrors.push(`${label}: enter a whole number of days from 1 to 36,500, or choose Use environment default.`);
        }
        valueDraft[key] = typeof raw === 'string' ? raw : '';
      }
      if (periodErrors.length) {
        setFormError(periodErrors.join(' '));
        return null;
      }
    }
    const result = serializePolicyDraft(policyKey, metadata.fields, valueDraft);
    if (result.errors.length || result.value === null) {
      setFormError(result.errors.join(' '));
      return null;
    }
    return result.value;
  };

  const submitRevision = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (policyKey === 'verification_case_review') {
      if (verificationRecipientDirectoryStatus !== 'ready') {
        setFormError(verificationRecipientDirectoryStatus === 'restricted'
          ? 'The eligible administrator directory is available to Executive admins only. Ask an Executive admin to prepare this policy revision.'
          : 'Load the eligible administrator directory before submitting this policy revision.');
        return;
      }
      if (!verificationRecipientCandidates.length) {
        setFormError('No active Executive administrator is currently available in the staff directory.');
        return;
      }
      if (selectedVerificationRecipientIds.length < 1 || selectedVerificationRecipientIds.length > 50
        || !selectedVerificationRecipientsAreListed
        || new Set(selectedVerificationRecipientIds).size !== selectedVerificationRecipientIds.length) {
        setFormError('Select 1–50 unique active Executive administrators from the staff directory.');
        return;
      }
    }
    if (!policy || !Number.isInteger(policy.revision) || policy.revision < 0) {
      setFormError('The current policy revision is unavailable. Refresh before submitting.'); return;
    }
    if (policy.value && hasSensitiveFields(policy.value)) {
      setFormError('This policy contains sensitive fields and is read-only in this editor.'); return;
    }
    const schemaDrift = findPolicySchemaDrift(metadata.fields, policy.value);
    if (schemaDrift.length) {
      setFormError(`The active value contains fields this editor does not recognize (${schemaDrift.join(', ')}). Refresh or ask the policy owner to reconcile the schema before editing.`);
      return;
    }
    const reason = draft.reason.trim();
    if (!reason || reason.length > 500) {
      setFormError('Enter a reason of 1–500 characters.'); return;
    }
    const value = parseValue();
    if (value === null) return;
    if (policyKey === 'map_display_provider') {
      const provider = isObject(value) ? value.provider : undefined;
      if (!mapConfig || typeof provider !== 'string' || !availableMapProviders.some((option) => option.id === provider)) {
        setFormError('Select a map renderer supported by the server and configured for this website.');
        return;
      }
    }
    await onPrepare(policyKey, value, reason);
  };

  const requestDecision = (revision: AdminPolicyRevision, decision: 'approved' | 'rejected') => {
    const verb = decision === 'approved' ? 'approve' : 'reject';
    if (!window.confirm(`Are you sure you want to ${verb} this ${metadata.label} revision? The server checks authority and records the decision.`)) return;
    void onDecision(policyKey, revision, decision);
  };

  if (panel.loading && !policy) return <LoadingState label={`Loading ${metadata.label} policy...`} />;
  if (panel.policyError && !policy) return <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800" role="alert"><p>{panel.policyError}</p><Button type="button" variant="secondary" className="mt-3" onClick={() => onRetry(policyKey)}>Retry policy and history</Button></div>;
  if (!policy) return <div className="rounded-2xl border border-outline-variant/15 bg-white p-5" role="status">No policy response is available.</div>;

  const currentHasSecret = policy.value !== null && hasSensitiveFields(policy.value);
  const schemaDrift = findPolicySchemaDrift(metadata.fields, policy.value);
  const schemaAvailable = schemaDrift.length === 0 && !currentHasSecret;
  const retentionPeriodsReady = policyKey !== 'retention' || effectiveRetentionPeriodsReady(policy.effectiveRetentionPeriods);
  const retentionPeriodKeys = new Set<string>(retentionPeriodFields.map(({ key }) => key));
  const policyEditorFields = policyKey === 'retention'
    ? metadata.fields.filter((field) => !retentionPeriodKeys.has(field.key))
    : metadata.fields;
  const retentionPeriodDisabled = protectedBusy || !schemaAvailable || !retentionPeriodsReady;

  return <section className="policy-detail" aria-labelledby={`${policyKey}-heading`}>
    <header className="policy-detail-hero">
      <div>
        <p className="policy-detail-eyebrow">{metadata.category}</p>
        <h2 id={`${policyKey}-heading`}>{metadata.label}</h2>
        <p className="policy-detail-key">{policyKey}</p>
        <div className="policy-detail-meta">
          {metadata.department ? <span>{metadata.department.replaceAll('_', ' ')}</span> : null}
          <span>{canManage ? 'Revision access' : 'View access'}</span>
        </div>
      </div>
      <div className="policy-detail-summary">
        <span className="policy-detail-status" data-state={policy.state}>{policy.state}</span>
        <p>Approved revision <strong>{policy.revision}</strong></p>
      </div>
    </header>
    <nav className="policy-detail-nav" aria-label="Policy detail sections">
      <a href="#policy-current">Current policy</a>
      <a href="#policy-editor">{canManage ? 'Edit values' : 'Access details'}</a>
      <a href="#policy-history">Revision history</a>
    </nav>

    {panel.policyError ? <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{panel.policyError}</div> : null}
    <div className="policy-detail-grid">
      <div id="policy-current" className="policy-detail-card policy-detail-current space-y-3">
        <h3 className="font-bold">Current active policy</h3>
        <p className="text-sm">State: <strong className="capitalize">{policy.state}</strong></p>
        <p className="text-sm">Approved revision: <strong>{policy.revision}</strong></p>
        {policy.approvedAt ? <p className="text-sm">Approved/effective: {safeDate(policy.approvedAt)}</p> : null}
        {policyKey === 'retention' ? <section className="space-y-3 rounded-lg border border-outline-variant/15 bg-surface-container-low p-4" aria-label="Effective retention periods">
          <div><h3 className="font-bold">Effective retention periods</h3><p className="mt-1 text-xs text-secondary">These are the current values used by the backend. The source and environment fallback are returned by the server.</p></div>
          {policy.effectiveRetentionPeriods?.length ? <dl className="grid gap-3 sm:grid-cols-2">{retentionPeriodFields.map(({ key, label }) => {
            const period = policy.effectiveRetentionPeriods?.find((item) => item.key === key);
            return <div key={key} className="rounded-lg bg-white p-3 text-sm"><dt className="font-bold">{label}</dt><dd className="mt-1"><strong>{period ? `${period.value} ${period.unit}` : 'Unavailable'}</strong>{period ? ` · Source: ${period.source === 'database' ? 'Console value (database)' : 'Environment'}` : null}</dd>{period ? <dd className="mt-1 text-xs text-secondary">Environment default: {period.environmentDefault} {period.unit} · <code>{period.environmentVariable}</code></dd> : null}</div>;
          })}</dl> : <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Effective period values have not been returned. Refresh the policy before changing retention periods.</p>}
        </section> : null}
        {policyKey === 'map_display_provider' && mapConfig ? <div className="rounded-lg bg-surface-container-low p-4 text-sm" aria-label="Effective map renderer">
          <p>Active renderer: <strong>{mapConfig.supportedProviders.find((provider) => provider.id === mapConfig.provider)?.label ?? mapConfig.provider}</strong></p>
          <p className="mt-1 text-xs text-secondary">{mapConfig.selectionSource === 'default' ? 'Backend default · no explicit policy selected' : `Selected by Console policy · revision ${mapConfig.policyRevision}`}</p>
        </div> : null}
        {policyKey === 'map_display_provider' && mapConfigStatus !== 'ready' ? <div role={mapConfigStatus === 'error' ? 'alert' : 'status'} className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <p>{mapConfigStatus === 'loading' ? 'Loading the effective map renderer…' : 'The effective map renderer could not be confirmed. Map changes are unavailable until it can be reloaded.'}</p>
          {mapConfigStatus === 'error' ? <Button type="button" variant="secondary" className="mt-2" onClick={onRetryMapConfig}>Retry map configuration</Button> : null}
        </div> : null}
        {policyKey === 'map_display_provider'
          ? policy.state === 'unconfigured' ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{metadata.unconfiguredNote}</p> : null
          : policy.state === 'unconfigured'
            ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{metadata.unconfiguredNote ?? 'No approved value is configured. No default values are supplied here.'}</p>
            : <div className="max-h-80 overflow-auto rounded-lg bg-surface-container-low p-4 text-sm" aria-label={`${metadata.label} current values`}><PolicyValueDisplay value={policyValueForDisplay(policyKey, policy.value)} /></div>}
        {currentHasSecret ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Sensitive fields are redacted. Editing is disabled to avoid resubmitting redacted values.</p> : null}
        <p className="text-xs text-secondary">A configured Console policy does not by itself confirm that external providers, credentials, datasets, or runtime services are available.</p>
      </div>

      {canManage ? <form id="policy-editor" className="policy-detail-card policy-detail-form space-y-3" noValidate onSubmit={(event) => void submitRevision(event)}>
        <div>
          <h3 className="font-bold">Edit policy values</h3>
          <p className="mt-1 text-sm text-secondary">Prepare a new revision below. You’ll confirm your identity with your authenticator before submitting.</p>
        </div>
        {metadata.note ? <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{metadata.note}</p> : null}
        {!schemaAvailable ? <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{currentHasSecret ? 'This policy contains sensitive fields and is read-only in this editor.' : `The active value contains fields not represented by this editor: ${schemaDrift.join(', ')}. Refresh or ask the policy owner to reconcile the schema before editing.`}</p> : null}
        {policyKey === 'verification_case_review' ? <section className="space-y-2 rounded-lg border border-outline-variant/15 bg-surface-container-low p-4" aria-label="Eligible senior Trust and Safety administrators">
          <div><h4 className="font-bold">Senior Trust &amp; Safety recipients</h4><p className="mt-1 text-xs leading-5 text-secondary">Select active Executive Admin accounts. Each option shows the staff departments returned by the directory; their account IDs are submitted to the backend for eligibility validation.</p></div>
          {verificationRecipientDirectoryStatus === 'loading' ? <LoadingState label="Loading Executive administrators…" /> : null}
          {verificationRecipientDirectoryStatus === 'restricted' ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">The staff directory is available to Executive admins only. Ask an Executive admin to select the recipients for this revision.</p> : null}
          {verificationRecipientDirectoryStatus === 'error' ? <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800"><p>Executive administrator candidates could not be loaded. {verificationRecipientDirectoryError}</p><Button type="button" variant="secondary" className="mt-2" onClick={() => void loadVerificationRecipientCandidates()}>Retry Executive administrators</Button></div> : null}
          {verificationRecipientDirectoryStatus === 'ready' && !verificationRecipientCandidates.length ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">No active Executive Admin accounts were returned by the staff directory.</p> : null}
          {verificationRecipientDirectoryStatus === 'ready' && verificationRecipientCandidates.length > 0 ? <p role="status" className="text-sm">{verificationRecipientCandidates.length} active Executive Admin candidate{verificationRecipientCandidates.length === 1 ? '' : 's'} returned. Choose between 1 and 50 unique recipients.</p> : null}
          {verificationRecipientDirectoryStatus === 'ready' && selectedVerificationRecipientIds.some((identityId) => typeof identityId === 'string' && identityId && !availableVerificationRecipientIds.has(identityId)) ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">A previously saved recipient is no longer in the staff directory. Replace or remove that selection before submitting.</p> : null}
          {selectedExecutiveCandidatesWithoutTrustSafety ? <p role="note" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">The selected Executive admin has no direct Trust &amp; Safety assignment. The current backend policy validator requires both department assignments and may reject this selection.</p> : null}
          {verificationRecipientDirectoryStatus === 'ready' && verificationRecipientCandidates.length > 0 ? <Button type="button" variant="secondary" onClick={() => void loadVerificationRecipientCandidates()}>Refresh Executive admins</Button> : null}
        </section> : null}
        {policyKey === 'retention' ? <section className="space-y-4 rounded-lg border border-outline-variant/15 p-4" aria-label="Editable retention periods">
          <div><h4 className="font-bold">Retention period settings</h4><p className="mt-1 text-xs leading-5 text-secondary">Choose the environment default or set a Console value for each period. Periods use whole days from 1 to 36,500. An inactive-account period triggers an administrator review suggestion; reaching a period does not automatically delete every record. Legal holds and the approved deletion workflow still apply.</p></div>
          {!retentionPeriodsReady ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">The backend did not return all effective retention periods with valid sources and defaults. Refresh this policy before editing period settings.</p> : null}
          {retentionPeriodFields.map(({ key, label, help }) => {
            const period = policy.effectiveRetentionPeriods?.find((item) => item.key === key);
            const mode = retentionModeFor(draft.value, key);
            const helpId = `retention-${key}-help`;
            return <div key={key} className="grid gap-3 rounded-lg bg-surface-container-low p-3 sm:grid-cols-[minmax(0,1fr)_minmax(220px,0.8fr)] sm:items-start">
              <div><h5 className="text-sm font-bold">{label}</h5><p id={helpId} className="mt-1 text-xs leading-5 text-secondary">{help}</p><p className="mt-2 text-xs text-secondary">Currently active: <strong>{period ? `${period.value} days` : 'Unavailable'}</strong> · {period ? (period.source === 'database' ? 'Console value' : 'Environment default') : 'Source unavailable'}</p>{period ? <p className="mt-1 text-xs text-secondary">Environment default: {period.environmentDefault} days · <code>{period.environmentVariable}</code></p> : null}</div>
              <div><label className="block text-xs font-bold" htmlFor={`retention-mode-${key}`}>Period source<select id={`retention-mode-${key}`} aria-label={`${label} period source`} aria-describedby={helpId} className="mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm font-normal" disabled={retentionPeriodDisabled || !period} value={mode} onChange={(event) => updateRetentionChoice(key, event.target.value === 'console' ? 'console' : 'environment')}><option value="environment">Use environment default{period ? ` (${period.environmentDefault} days)` : ''}</option><option value="console">Set a Console value</option></select></label>
                {mode === 'console' ? <label className="mt-2 block text-xs font-bold" htmlFor={`retention-value-${key}`}>Console value (days)<input id={`retention-value-${key}`} aria-label={`${label} Console value in days`} aria-describedby={helpId} type="number" min={1} max={36500} step={1} inputMode="numeric" className="mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm font-normal" disabled={retentionPeriodDisabled} value={retentionInputFor(draft.value, key)} onChange={(event) => updateRetentionInput(key, event.target.value)} /></label> : null}
              </div>
            </div>;
          })}
        </section> : null}
        {policyKey === 'map_display_provider' && !availableMapProviders.length && mapConfigStatus === 'ready' ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No supported map renderer has a browser SDK credential configured for this deployment. Ask the site operator to configure a restricted public browser key.</p> : null}
        <AdminPolicyValueEditor fields={policyEditorFields} value={draft.value} onChange={updateValue} disabled={protectedBusy || !schemaAvailable || !retentionPeriodsReady || (policyKey === 'map_display_provider' && (!mapConfig || !availableMapProviders.length))} enumOptions={policyKey === 'map_display_provider' ? { provider: mapProviderOptions } : policyKey === 'verification_case_review' ? verificationRecipientEnumOptions : undefined} />
        <label className="block text-sm font-semibold">Reason<textarea aria-label="Reason" required className="mt-1 w-full rounded-lg border border-outline-variant/30 px-3 py-2" rows={3} maxLength={500} value={draft.reason} onChange={(event) => updateReason(event.target.value)} /><span className="mt-1 block text-xs font-normal text-secondary">{draft.reason.trim().length}/500 characters</span></label>
        {formError ? <p role="alert" className="text-sm text-red-700">{formError}</p> : null}
        {panel.validationErrors.length ? <ul role="alert" aria-label="Server validation errors" className="list-disc space-y-1 rounded-lg bg-red-50 p-3 pl-8 text-sm text-red-800">{panel.validationErrors.map((message, index) => <li key={`${index}:${message}`}>{message}</li>)}</ul> : null}
        {panel.needsReview ? <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><input className="mt-1" type="checkbox" onChange={() => onAcknowledgeReview(policyKey)} /><span>I reviewed the refreshed current policy and revision history before preparing another revision.</span></label> : null}
        {panel.notice ? <div role="status" className="rounded-lg bg-surface-container-low p-3 text-sm"><p>{panel.notice}</p>{panel.notice.toLowerCase().includes('authenticator') ? <Link className="mt-2 inline-block font-bold text-primary underline" to="/dashboard/admin/settings">Open account security settings</Link> : null}</div> : null}
        {panel.writeDenied ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">The backend denied policy write access for this selected staff profile. Policy changes are disabled.</p> : null}
        <Button type={panel.writeDenied ? 'button' : 'submit'} loading={protectedBusy} disabled={panel.writeDenied || protectedBusy || panel.loading || panel.needsReview || !schemaAvailable || !retentionPeriodsReady || (policyKey === 'map_display_provider' && (!mapConfig || !availableMapProviders.length)) || (policyKey === 'verification_case_review' && !verificationRecipientDirectoryReady)}>{panel.writeDenied ? 'Policy editing unavailable' : 'Submit policy revision'}</Button>
      </form> : <div id="policy-editor" className="policy-detail-card policy-detail-readonly space-y-3"><span className="material-symbols-outlined" aria-hidden="true">lock</span><h3 className="font-bold">Read-only policy access</h3><p className="text-sm text-secondary">The current staff access projection permits viewing this policy but does not include policy revision authority.</p></div>}
    </div>

    <div id="policy-history" className="policy-detail-card policy-detail-history">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Revision history</h3><Button type="button" variant="secondary" disabled={panel.loading || panel.historyLoading} onClick={() => onRetry(policyKey)}>Refresh policy and history</Button></div>
      {panel.historyError ? <div role="alert" className="mt-3 text-sm text-red-700"><p>{panel.historyError}</p><Button type="button" variant="secondary" className="mt-2" onClick={() => onRetry(policyKey)}>Retry history</Button></div> : null}
      {panel.historyLoading && panel.revisions.length === 0 ? <LoadingState label="Loading revision history..." /> : null}
      {panel.revisions.length === 0 && !panel.historyLoading && !panel.loading ? <div className="policy-detail-empty"><span className="material-symbols-outlined" aria-hidden="true">history</span><p>No revisions have been returned for this policy.</p><span>Submitted revisions and their decisions will appear here.</span></div> : null}
      <ol className="mt-3 space-y-3">
        {panel.revisions.map((revision) => {
          const isPending = revision.state === 'pending';
          const currentPersonPrepared = Boolean(currentIdentityId && revision.preparedBy === currentIdentityId);
          const canPresentDecision = isPending && Boolean(currentIdentityId) && !currentPersonPrepared;
          return <li key={revision.id} className="policy-detail-revision">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2"><span className="policy-detail-status" data-state={revision.state}>{revision.state}</span><span className="text-xs text-secondary">Based on revision {revision.basedOnRevision}</span></div>
              <span className="text-xs text-secondary">Submitted {safeDate(revision.createdAt)}</span>
            </div>
            <p className="mt-2 text-sm"><strong>Reason:</strong> {revision.reason}</p>
            <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold">View submitted policy values</summary><div className="mt-2 max-h-60 overflow-auto rounded-lg bg-surface-container-low p-3 text-sm"><PolicyValueDisplay value={policyValueForDisplay(policyKey, revision.value)} /></div></details>
            {revision.approvedAt ? <p className="mt-2 text-xs text-secondary">Approved/effective {safeDate(revision.approvedAt)}</p> : null}
            {revision.rejectedAt ? <p className="mt-2 text-xs text-secondary">Rejected {safeDate(revision.rejectedAt)}</p> : null}
            {isPending && currentPersonPrepared ? <p className="mt-3 text-sm text-secondary">Prepared by your account; a separate authorized decision maker must use the server decision workflow.</p> : null}
            {isPending && !currentIdentityId ? <p className="mt-3 text-sm text-secondary">Decision controls are hidden because the signed-in identity could not be confirmed.</p> : null}
            {canPresentDecision && canApprove && <div className="mt-3"><p className="mb-2 text-xs text-secondary">The backend remains authoritative for decision access and separation of duties.</p><div className="flex flex-wrap gap-2"><Button type="button" disabled={protectedBusy} onClick={() => requestDecision(revision, 'approved')}>Approve revision</Button><Button type="button" variant="secondary" disabled={protectedBusy} onClick={() => requestDecision(revision, 'rejected')}>Reject revision</Button></div></div>}
          </li>;
        })}
      </ol>
      {panel.nextCursor ? <Button type="button" variant="secondary" className="mt-4" loading={panel.loadingMore} disabled={panel.loadingMore || panel.loading} onClick={() => void onLoadMore(policyKey)}>Load more history</Button> : null}
    </div>
  </section>;
};

interface PolicyIndexProps {
  policyKeys: readonly AdminPolicyKey[];
  panels: PolicyPanels;
  mapConfig: MapsConfig | null;
  onSelect: (key: AdminPolicyKey) => void;
  onRefresh: (key: AdminPolicyKey) => void;
}

const PolicyIndex = ({ policyKeys, panels, mapConfig, onSelect, onRefresh }: PolicyIndexProps) => <div className="space-y-7">
  {getAdminPolicyCategories().filter((category) => policyKeys.some((key) => getAdminPolicyMetadata(key).category === category)).map((category) => <section key={category} aria-labelledby={`category-${category.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}>
    <h2 id={`category-${category.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`} className="mb-3 text-lg font-bold">{category}</h2>
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {policyKeys.filter((key) => getAdminPolicyMetadata(key).category === category).map((key) => {
        const metadata = getAdminPolicyMetadata(key);
        const panel = panels[key];
        const policy = panel.policy;
        return <li key={key} className="rounded-xl border border-outline-variant/15 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div><h3 className="font-bold">{metadata.label}</h3><p className="mt-1 break-all font-mono text-xs text-secondary">{key}</p>{metadata.department ? <p className="mt-1 text-xs text-secondary">Department: <span className="font-mono">{metadata.department}</span></p> : <p className="mt-1 text-xs text-secondary">Department assignment is checked by the backend.</p>}</div>
            {policy ? <span className="rounded-full bg-surface-container-low px-2 py-1 text-xs font-semibold capitalize">{policy.state}</span> : null}
          </div>
          {panel.loading && !policy ? <p className="mt-3 text-sm text-secondary">Loading current policy…</p> : null}
          {panel.policyError ? <div className="mt-3" role="alert"><p className="text-sm text-red-700">{panel.policyError}</p><Button type="button" variant="secondary" className="mt-2" onClick={() => onRefresh(key)}>Retry</Button></div> : null}
          {policy ? <>
            <p className="mt-3 text-sm">Approved revision: <strong>{policy.revision}</strong></p>
            {policy.approvedAt ? <p className="mt-1 text-xs text-secondary">Effective {safeDate(policy.approvedAt)}</p> : null}
            {key === 'map_display_provider' && mapConfig ? <p className="mt-2 text-sm">Active renderer: <strong>{mapConfig.supportedProviders.find((provider) => provider.id === mapConfig.provider)?.label ?? mapConfig.provider}</strong></p> : null}
            <div className="mt-2 line-clamp-4 break-words text-xs text-secondary">{key === 'map_display_provider'
              ? policy.state === 'unconfigured' ? (metadata.unconfiguredNote ?? 'No explicit renderer is selected.') : 'The active renderer is shown from the public map configuration.'
              : policy.state === 'unconfigured' ? (metadata.unconfiguredNote ?? 'No approved policy value is configured.') : policy.value === null ? 'No value returned.' : <PolicyValueDisplay value={policyValueForDisplay(key, policy.value)} />}</div>
            <p className="mt-2 text-xs text-secondary">Revision access is checked by the backend for the selected staff profile.</p>
          </> : null}
          <Button type="button" variant="secondary" className="mt-4 w-full" disabled={!policy} onClick={() => onSelect(key)}>View and edit policy</Button>
        </li>;
      })}
    </ul>
  </section>)}
</div>;

const AdminPolicies = () => {
  const { user, activeProfile, token, adminAccess } = useAuth();
  const { state: mapConfigState, refresh: refreshMapConfig, hasCredential: hasMapCredential } = useMapConfig();
  const mapConfig = mapConfigState.status === 'ready' ? mapConfigState.config : null;
  const canManagePolicies = Boolean(adminAccess && !adminAccess.readOnly && hasAdminCapability(adminAccess, 'policies.manage'));
  const canApprovePolicies = Boolean(adminAccess && adminAccess.isExecutive && !adminAccess.readOnly && hasAdminCapability(adminAccess, 'policies.approve'));
  const canLoadVerificationRecipients = Boolean(adminAccess?.isExecutive && adminAccess.canManageStaff && !adminAccess.readOnly);
  const canReadAllPolicies = Boolean(adminAccess && (
    adminAccess.isExecutive || adminAccess.isInternalAudit ||
    adminAccess.staffDepartments.includes('executive') || adminAccess.staffDepartments.includes('internal_audit')
  ));
  const accessiblePolicyKeys = adminPolicyKeys.filter((key) => {
    if (canReadAllPolicies) return true;
    const department = getAdminPolicyMetadata(key).department;
    return Boolean(department && adminAccess?.staffDepartments.includes(department));
  });
  const [panels, setPanels] = useState<PolicyPanels>(makePanels);
  const [selectedKey, setSelectedKey] = useState<AdminPolicyKey | null>(null);
  const [draftResetVersion, setDraftResetVersion] = useState(0);
  const [draftDirty, setDraftDirty] = useState(false);
  const requestVersions = useRef<Record<AdminPolicyKey, number>>(makeRequestVersions());
  const loadingMoreRef = useRef<Set<AdminPolicyKey>>(new Set());
  const actionRef = useRef<ActiveAction | null>(null);
  const stepUp = useBoundStepUp<AdminPolicyRevision>();
  const currentIdentityId = user?._id ?? null;

  const refreshPolicy = useCallback(async (key: AdminPolicyKey, includeHistory = false) => {
    const requestVersion = ++requestVersions.current[key];
    setPanels((current) => ({ ...current, [key]: {
      ...current[key], loading: true, historyLoading: includeHistory, policyError: null,
      historyError: includeHistory ? null : current[key].historyError, validationErrors: [],
    } }));
    const policyPromise = adminPolicyService.getPolicy(key);
    const historyPromise = includeHistory ? adminPolicyService.getHistory(key, { limit: 25 }) : null;
    const [policyResult, historyResult] = await Promise.all([
      Promise.allSettled([policyPromise]),
      historyPromise ? Promise.allSettled([historyPromise]) : Promise.resolve(null),
    ]);
    if (requestVersions.current[key] !== requestVersion) return;
    const policyOutcome = policyResult[0];
    const historyOutcome = historyResult?.[0];
    setPanels((current) => {
      const next: PolicyPanelState = { ...current[key], loading: false, historyLoading: false };
      if (policyOutcome.status === 'fulfilled') {
        next.policy = policyOutcome.value.policy;
        next.policyError = null;
      } else next.policyError = errorText(policyOutcome.reason);
      if (historyOutcome) {
        if (historyOutcome.status === 'fulfilled') {
          next.revisions = historyOutcome.value.revisions;
          next.nextCursor = historyOutcome.value.nextCursor;
          next.historyError = null;
        } else next.historyError = errorText(historyOutcome.reason);
      }
      return { ...current, [key]: next };
    });
    if (key === 'map_display_provider') return await refreshMapConfig();
    return null;
  }, [refreshMapConfig]);

  const canManagePolicy = (key: AdminPolicyKey) => {
    if (!canManagePolicies) return false;
    if (key === 'retention') {
      return Boolean(adminAccess && !adminAccess.isInternalAudit && !adminAccess.readOnly &&
        adminAccess.effectiveDepartments?.includes('compliance_data_protection') &&
        hasAdminCapability(adminAccess, 'policies.manage'));
    }
    if (key !== 'map_display_provider') return true;
    return Boolean(adminAccess && !adminAccess.isInternalAudit && !adminAccess.readOnly &&
      adminAccess.effectiveDepartments?.includes('technical') &&
      hasAdminCapability(adminAccess, 'policies.manage'));
  };

  useEffect(() => {
    const loadingKeys = loadingMoreRef.current;
    const versions = requestVersions.current;
    setPanels(makePanels());
    setSelectedKey(null);
    setDraftDirty(false);
    actionRef.current = null;
    for (const key of accessiblePolicyKeys) void refreshPolicy(key);
    return () => {
      for (const key of accessiblePolicyKeys) versions[key] += 1;
      loadingKeys.clear();
    };
  }, [activeProfile?.id, accessiblePolicyKeys.join('|'), refreshPolicy, token]);

  const selectPolicy = (key: AdminPolicyKey) => {
    if (!accessiblePolicyKeys.includes(key)) return;
    if (draftDirty && !window.confirm('Discard unsaved policy changes and open another policy?')) return;
    setDraftDirty(false);
    setSelectedKey(key);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    void refreshPolicy(key, true);
  };

  const returnToIndex = () => {
    if (draftDirty && !window.confirm('Discard unsaved policy changes and return to the policy index?')) return;
    setDraftDirty(false);
    setSelectedKey(null);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const loadMore = async (key: AdminPolicyKey) => {
    if (!accessiblePolicyKeys.includes(key)) return;
    const cursor = panels[key].nextCursor;
    if (!cursor || loadingMoreRef.current.has(key)) return;
    const requestVersion = requestVersions.current[key];
    loadingMoreRef.current.add(key);
    setPanels((current) => ({ ...current, [key]: { ...current[key], loadingMore: true, historyError: null } }));
    try {
      const result = await adminPolicyService.getHistory(key, { limit: 25, before: cursor });
      if (requestVersions.current[key] !== requestVersion) return;
      setPanels((current) => {
        const existingIds = new Set(current[key].revisions.map((revision) => revision.id));
        return { ...current, [key]: {
          ...current[key],
          revisions: [...current[key].revisions, ...result.revisions.filter((revision) => !existingIds.has(revision.id))],
          nextCursor: result.nextCursor,
          loadingMore: false,
        } };
      });
    } catch (error) {
      if (requestVersions.current[key] === requestVersion) setPanels((current) => ({ ...current, [key]: { ...current[key], loadingMore: false, historyError: errorText(error) } }));
    } finally {
      loadingMoreRef.current.delete(key);
    }
  };

  const refreshAfterError = async (key: AdminPolicyKey, error: unknown, action: 'prepare' | 'decision') => {
    const code = error instanceof ApiRequestError ? error.code : undefined;
    const status = error instanceof ApiRequestError ? error.status : undefined;
    const validationErrors = validationMessages(error);
    if (code === 'CONFLICT_POLICY_VERSION') {
      await refreshPolicy(key, true);
      setPanels((current) => ({ ...current, [key]: { ...current[key], needsReview: true, notice: `The approved policy revision changed. The current policy and history were refreshed; review them before preparing again.${requestIdSuffix(error)}`, validationErrors } }));
      return;
    }
    if (code === 'CONFLICT_POLICY_DECIDED') {
      await refreshPolicy(key, true);
      setPanels((current) => ({ ...current, [key]: { ...current[key], notice: `This revision was already decided. Refreshed history shows the server-recorded decision.${requestIdSuffix(error)}`, validationErrors } }));
      return;
    }
    if (status === undefined || status >= 500) {
      await refreshPolicy(key, true);
      setPanels((current) => ({ ...current, [key]: { ...current[key], notice: `The ${action} result could not be confirmed. Policy and history were refreshed; inspect the server state before taking another action.${requestIdSuffix(error)}`, validationErrors } }));
    } else {
      setPanels((current) => ({ ...current, [key]: { ...current[key], notice: errorText(error), validationErrors } }));
    }
  };

  const beginPrepare = async (key: AdminPolicyKey, value: AdminPolicyValue, reason: string) => {
    if (!canManagePolicy(key) || !accessiblePolicyKeys.includes(key)) return;
    const expectedRevision = panels[key].policy?.revision;
    if (!Number.isInteger(expectedRevision) || expectedRevision === undefined || expectedRevision < 0 || panels[key].needsReview) return;
    const body: PrepareAdminPolicyRevisionInput = { value, reason, expectedRevision };
    const path = `/api/admin/policies/${key}/revisions`;
    actionRef.current = { key, kind: 'prepare' };
    setPanels((current) => ({ ...current, [key]: { ...current[key], notice: null, validationErrors: [] } }));
    const started = await stepUp.begin({
      method: 'POST', path, body, label: `Submit ${getAdminPolicyMetadata(key).label} revision`,
      execute: async (challengeId, exactBody) => {
        try { return await adminPolicyService.prepareRevision(key, exactBody, challengeId); }
        catch (error) { await refreshAfterError(key, error, 'prepare'); throw error; }
      },
    });
    if (!started) {
      actionRef.current = null;
      setPanels((current) => ({ ...current, [key]: { ...current[key], notice: stepUp.getError() ?? 'The policy revision request could not start.' } }));
    }
  };

  const beginDecision = async (key: AdminPolicyKey, revision: AdminPolicyRevision, decision: 'approved' | 'rejected') => {
    if (!canApprovePolicies || !accessiblePolicyKeys.includes(key)) return;
    if (!currentIdentityId || revision.preparedBy === currentIdentityId) return;
    const path = `/api/admin/policies/${key}/revisions/${encodeURIComponent(revision.id)}/${decision}`;
    actionRef.current = { key, kind: decision };
    setPanels((current) => ({ ...current, [key]: { ...current[key], notice: null } }));
    const started = await stepUp.begin({
      method: 'POST', path, body: {}, label: `${decision === 'approved' ? 'Approve' : 'Reject'} ${getAdminPolicyMetadata(key).label} revision`,
      execute: async (challengeId) => {
        try { return await adminPolicyService.decideRevision(key, revision.id, decision, challengeId); }
        catch (error) { await refreshAfterError(key, error, 'decision'); throw error; }
      },
    });
    if (!started) {
      actionRef.current = null;
      setPanels((current) => ({ ...current, [key]: { ...current[key], notice: stepUp.getError() ?? 'The policy decision request could not start.' } }));
    }
  };

  const completeProtectedAction = async (code: string): Promise<boolean> => {
    const action = actionRef.current;
    if (!action) return false;
    const result = await stepUp.complete(code);
    if (!result.ok) {
      const writeDenied = action.kind === 'prepare' && isPolicyWriteDenied(stepUp.errorCode);
      setPanels((current) => ({ ...current, [action.key]: {
        ...current[action.key],
        writeDenied: current[action.key].writeDenied || writeDenied,
        notice: result.error ?? 'Authenticator verification did not complete.',
      } }));
      return false;
    }
    actionRef.current = null;
    if (action.kind === 'prepare') setDraftResetVersion((version) => version + 1);
    const responseState = result.value.state;
    const revisionLabel = action.key === 'retention'
      ? `Retention policy revision ${result.value.basedOnRevision + 1}`
      : `Revision ${result.value.id}`;
    let message = action.kind === 'prepare'
      ? `${revisionLabel} was submitted. The server reports its state as “${responseState}”.`
      : `${revisionLabel} is ${responseState} according to the server.`;
    setPanels((current) => ({ ...current, [action.key]: { ...current[action.key], notice: message } }));
    const refreshedMapConfig = await refreshPolicy(action.key, true);
    if (action.key === 'map_display_provider') {
      const submittedValue = isObject(result.value.value) ? result.value.value.provider : undefined;
      if (refreshedMapConfig && submittedValue === refreshedMapConfig.provider) {
        const label = refreshedMapConfig.supportedProviders.find((provider) => provider.id === refreshedMapConfig.provider)?.label ?? refreshedMapConfig.provider;
        message = `The active map renderer is now ${label}, confirmed by the refreshed map configuration.`;
      } else {
        message = 'The policy response was received, but the refreshed map configuration does not confirm the submitted renderer. Review the current policy and active map settings before trying again.';
      }
      setPanels((current) => ({ ...current, [action.key]: { ...current[action.key], notice: message } }));
    }
    setPanels((current) => {
      const revisions = current[action.key].revisions;
      const existingIndex = revisions.findIndex((revision) => revision.id === result.value.id);
      const nextRevisions = existingIndex < 0
        ? [result.value, ...revisions]
        : revisions.map((revision) => revision.id === result.value.id ? result.value : revision);
      return { ...current, [action.key]: {
        ...current[action.key], revisions: nextRevisions,
      } };
    });
    return true;
  };

  const cancelProtectedAction = () => {
    actionRef.current = null;
    stepUp.cancel();
  };

  const selectedPanel = selectedKey ? panels[selectedKey] : null;
  const currentDescription = useMemo(() => selectedKey ? getAdminPolicyMetadata(selectedKey).label : 'Policy registry', [selectedKey]);

  return <AdminLayout>
    <section className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8" aria-labelledby="admin-policies-heading">
      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-secondary">Platform administration</p>
        <h1 id="admin-policies-heading" className="mt-1 text-3xl font-black">Policies</h1>
        <p className="mt-2 max-w-3xl text-sm text-secondary">Review current policy values, revision history, and submit protected changes. The backend checks staff authority, selected profile, policy schema, and revision conflicts.</p>
      </header>
      {!selectedKey ? <>
        <p className="text-sm text-secondary">Choose a policy assigned to your current staff department to review its server state and revision history. Executive and Internal Audit access follows the backend policy-read rules.</p>
        {accessiblePolicyKeys.length ? <PolicyIndex policyKeys={accessiblePolicyKeys} panels={panels} mapConfig={mapConfig} onSelect={selectPolicy} onRefresh={(key) => void refreshPolicy(key)} /> : <p role="status" className="rounded-xl border border-outline-variant/20 bg-white p-5 text-sm text-secondary">No policy is assigned to this staff department in the frontend contract registry. The backend remains authoritative.</p>}
      </> : <>
        <div className="policy-detail-toolbar">
          <Button type="button" variant="secondary" onClick={returnToIndex}>Back to policy index</Button>
          <Button type="button" variant="secondary" loading={Boolean(selectedPanel?.loading || selectedPanel?.historyLoading)} loadingLabel="Refreshing policy…" onClick={() => void refreshPolicy(selectedKey, true)}>Refresh {currentDescription}</Button>
        </div>
        <PolicyEditor
          key={`${activeProfile?.id ?? 'no-active-profile'}:${selectedKey}`}
          policyKey={selectedKey}
          panel={selectedPanel!}
          draftResetVersion={draftResetVersion}
          currentIdentityId={currentIdentityId}
          canManage={canManagePolicy(selectedKey)}
          canApprove={canApprovePolicies}
          mapConfig={mapConfig}
          mapConfigStatus={mapConfigState.status}
          onRetryMapConfig={() => void refreshMapConfig()}
          hasMapCredential={hasMapCredential}
          protectedBusy={stepUp.busy || Boolean(stepUp.challenge)}
          onPrepare={beginPrepare}
          onDecision={beginDecision}
          onLoadMore={loadMore}
          onRetry={(key) => void refreshPolicy(key, true)}
          onAcknowledgeReview={(key) => setPanels((current) => ({ ...current, [key]: { ...current[key], needsReview: false } }))}
          onDirtyChange={setDraftDirty}
          canLoadVerificationRecipients={canLoadVerificationRecipients}
        />
      </>}
      <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={cancelProtectedAction} onSubmit={completeProtectedAction} />
    </section>
  </AdminLayout>;
};

export default AdminPolicies;

export const RetiredProfileSeatsPolicy = () => <AdminLayout>
  <main className="mx-auto max-w-2xl p-4 sm:p-8">
    <section className="rounded-2xl border border-outline-variant/20 bg-white p-6 shadow-sm" role="status">
      <p className="text-xs font-bold uppercase tracking-widest text-secondary">Platform administration</p>
      <h1 className="mt-2 text-2xl font-black">This policy is no longer available</h1>
      <p className="mt-3 text-sm text-secondary">Profile seat prices are managed through the active Profile billing catalogue. This retired policy has no current settings or revision history.</p>
      <Link className="mt-5 inline-flex rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-on-primary" to="/dashboard/admin/policies">Return to policy list</Link>
    </section>
  </main>
</AdminLayout>;
