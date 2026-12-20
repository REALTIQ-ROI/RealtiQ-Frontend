import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import './AdminPolicies.css';
import AdminPolicyValueEditor from '../../../components/admin/AdminPolicyValueEditor';
import FeeScheduleEditor from '../../../components/admin/FeeScheduleEditor';
import NigeriaGazetteerCandidateSetup from '../../../components/admin/NigeriaGazetteerCandidateSetup';
import TitleVerificationStateBandsEditor from '../../../components/admin/TitleVerificationStateBandsEditor';
import PartnerServiceTermsEditor from '../../../components/admin/PartnerServiceTermsEditor';
import ProfileTrustScoringEditor from '../../../components/admin/ProfileTrustScoringEditor';
import { createTrustScoringDraft, serializeTrustScoringDraft } from '../../../services/profileTrustScoringForm';
import AdminLayout from '../../../components/layout/AdminLayout';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import Button from '../../../components/ui/Button';
import LoadingState from '../../../components/ui/LoadingState';
import { confirmAction } from '../../../utils/appDialog';
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { ApiRequestError } from '../../../lib/axios';
import { useAuth } from '../../../contexts/AuthContext';
import { useMapConfig } from '../../../contexts/MapConfigContext';
import type { MapsConfig, SupportedMapProvider } from '../../../services/mapsConfigService';
import { hasAdminCapability } from '../../../services/adminAccessService';
import { staffAccessChangeService, type AdminStaffRecord } from '../../../services/staffAccessChangeService';
import { propertyService } from '../../../services/propertyService';
import type { Property } from '../../../types';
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
  POLICY_NULL_SENTINEL,
  findPolicySchemaDrift,
  resizePolicyArraysForCount,
  serializePolicyDraft,
  updatePolicyDraftAtPath,
  policyMoneyValuesForDisplay,
} from '../../../services/adminPolicyForm';
import { createFeeScheduleDraft, serializeFeeScheduleDraft } from '../../../services/feeScheduleCatalog';
import { createBlankPartnerServiceTermsValue, PARTNER_SERVICE_DEFINITIONS } from '../../../services/partnerServiceTermsCatalog';
import { adminGazetteerService, type GazetteerStatesResponse } from '../../../services/adminGazetteerService';
import { hasCompleteApprovedGazetteerStateList, validateTitleVerificationStateBands, type ApprovedGazetteerStateList } from '../../../services/titleVerificationStateBands';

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

const policyValueForDisplay = (key: AdminPolicyKey, value: AdminPolicyJsonValue | null, currentStates?: GazetteerStatesResponse | null, recipientNames?: ReadonlyMap<string, string>): AdminPolicyJsonValue | null => {
  if ((key === 'data_protection_review' || key === 'verification_case_review') && isObject(value)) {
    const { seniorRecipientIds, ...otherValues } = value;
    return {
      ...otherValues,
      seniorRecipients: Array.isArray(seniorRecipientIds)
        ? seniorRecipientIds.map((identityId) => typeof identityId === 'string'
          ? recipientNames?.get(identityId) ?? 'Name and email unavailable'
          : 'Name and email unavailable')
        : [],
    } as AdminPolicyJsonValue;
  }
  if (key === 'fee_schedule' && isObject(value)) {
    return createFeeScheduleDraft(value) as unknown as AdminPolicyJsonValue;
  }
  if (key === 'company_verification' && isObject(value)) {
    return Object.prototype.hasOwnProperty.call(value, 'internationalIds')
      ? { internationalIds: value.internationalIds as AdminPolicyJsonValue }
      : {};
  }
  if (key === 'title_verification_state_bands' && isObject(value)) {
    const displayed = policyMoneyValuesForDisplay(getAdminPolicyMetadata(key).fields, value);
    if (isObject(displayed) && Array.isArray(displayed.states)) {
      const directoryMatches = currentStates?.state === 'ready'
        && currentStates.approved === true
        && currentStates.revision === value.gazetteerRevision;
      const namesById = new Map(directoryMatches ? currentStates.states.map((state) => [state.stateId.toLowerCase(), state.name]) : []);
      return {
        ...displayed,
        states: displayed.states.map((row) => {
          if (!isObject(row)) return row as AdminPolicyJsonValue;
            const { stateId, ...values } = row;
            return { ...values, state: typeof stateId === 'string' ? namesById.get(stateId.toLowerCase()) ?? 'Name unavailable from the current approved list' : 'Name unavailable from the current approved list' } as AdminPolicyJsonValue;
        }),
      } as AdminPolicyJsonValue;
    }
    return displayed;
  }
  return policyMoneyValuesForDisplay(getAdminPolicyMetadata(key).fields, value);
};

const policyStateLabels: Record<string, string> = { unconfigured: 'Not set up yet', configured: 'Active', approved: 'Approved', pending: 'Waiting for review', prepared: 'Sent for review', rejected: 'Declined', unavailable: 'Unavailable', ready: 'Ready' };
const policyStateLabel = (state: string) => policyStateLabels[state] ?? 'Status unavailable';
const departmentLabels: Record<string, string> = { executive: 'Executive / Super Admin', sales_partnerships: 'Sales & Partnerships', customer_support: 'Customer Support', trust_safety: 'Trust & Safety', legal_verification: 'Legal & Verification', escrow_operations: 'Escrow Operations', finance: 'Finance', listings_quality: 'Listings Quality', third_party_network: 'Third-Party Network', technical: 'Technical', data_market_intelligence: 'Data & Market Intelligence', marketing_growth: 'Marketing & Growth', compliance_data_protection: 'Compliance & Data Protection', internal_audit: 'Internal Audit' };
const departmentLabel = (id: string) => departmentLabels[id] ?? 'Assigned team';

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
  .replace(/Minor$/i, '')
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/[_-]+/g, ' ')
  .replace(/^./, (first) => first.toUpperCase());

const propertySelectOption = (property: Pick<Property, '_id' | 'title' | 'publicReference'>) => ({
  value: property._id,
  label: `${property.title}${property.publicReference ? ` · ${property.publicReference}` : ''}`,
});

const isMongoId = (value: string) => /^[a-f\d]{24}$/i.test(value);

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
  if (error instanceof ApiRequestError) return error.message;
  return error instanceof Error ? error.message : 'This setting could not be changed. Please try again.';
};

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
  const value: Record<string, unknown> = policyKey === 'profile_trust_scoring'
    ? createTrustScoringDraft(policy?.value)
    : policyKey === 'fee_schedule'
    ? createFeeScheduleDraft(policy?.value ?? null)
    : policyKey === 'partner_service_terms' && policy?.value == null
      ? createBlankPartnerServiceTermsValue()
      : createPolicyDraft(fields, policy?.value ?? null);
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
  canReadGazetteer: boolean;
  onOpenNigeriaGazetteer: () => void;
}

const PolicyEditor = ({
  policyKey, panel, draftResetVersion, currentIdentityId, canManage, canApprove, mapConfig, mapConfigStatus, onRetryMapConfig, hasMapCredential, protectedBusy, onPrepare, onDecision, onLoadMore,
  onRetry, onAcknowledgeReview, onDirtyChange, canLoadVerificationRecipients, canReadGazetteer, onOpenNigeriaGazetteer,
}: PolicyEditorProps) => {
  const metadata = getAdminPolicyMetadata(policyKey);
  const policy = panel.policy;
  const availableMapProviders = policyKey === 'map_display_provider'
    ? (mapConfig?.supportedProviders ?? []).filter((provider) => hasMapCredential(provider.id))
    : [];
  const mapProviderOptions = availableMapProviders.map((provider) => ({ value: provider.id, label: provider.label }));
  const [draft, setDraft] = useState<EditorDraft>(() => createPolicyEditorDraft(policyKey, metadata.fields, policy));
  const [formError, setFormError] = useState<string | null>(null);
  const [gazetteerStates, setGazetteerStates] = useState<GazetteerStatesResponse | null>(null);
  const [gazetteerStatesLoading, setGazetteerStatesLoading] = useState(policyKey === 'title_verification_state_bands');
  const [gazetteerStatesError, setGazetteerStatesError] = useState<string | null>(null);
  const [stateBandReviewed, setStateBandReviewed] = useState(false);
  const baseline = useRef(draftSignature(draft));
  const [dirty, setDirty] = useState(false);
  const approvedNavigation = useRef(false);
  const lastDraftResetVersion = useRef(draftResetVersion);
  const keepFormEmptyAfterSubmit = useRef(false);
  const [verificationRecipientCandidates, setVerificationRecipientCandidates] = useState<AdminStaffRecord[]>([]);
  const [recipientDirectoryRecords, setRecipientDirectoryRecords] = useState<AdminStaffRecord[]>([]);
  const [verificationRecipientDirectoryStatus, setVerificationRecipientDirectoryStatus] = useState<'idle' | 'loading' | 'ready' | 'error' | 'restricted'>('idle');
  const [verificationRecipientDirectoryError, setVerificationRecipientDirectoryError] = useState<string | null>(null);
  const verificationRecipientDirectoryRequestVersion = useRef(0);
  const [sponsoredPropertyOptions, setSponsoredPropertyOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [sponsoredPropertyDirectoryStatus, setSponsoredPropertyDirectoryStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [sponsoredPropertyDirectoryError, setSponsoredPropertyDirectoryError] = useState<string | null>(null);
  const [sponsoredPropertyPage, setSponsoredPropertyPage] = useState(0);
  const [sponsoredPropertyPages, setSponsoredPropertyPages] = useState(0);
  const sponsoredPropertyDirectoryRequestVersion = useRef(0);
  const requestedSavedPropertyIds = useRef(new Set<string>());
  const policyFingerprint = policy ? JSON.stringify({ revision: policy.revision, state: policy.state, value: policy.value, effectiveRetentionPeriods: policy.effectiveRetentionPeriods }) : null;
  const initializedPolicyFingerprint = useRef(policyFingerprint);
  const approvedGazetteer: ApprovedGazetteerStateList | null = gazetteerStates?.state === 'ready'
    ? { approved: gazetteerStates.approved, revision: gazetteerStates.revision, states: gazetteerStates.states }
    : null;
  const gazetteerReady = hasCompleteApprovedGazetteerStateList(approvedGazetteer);
  const policyGazetteerRevision = isObject(policy?.value) && typeof policy.value.gazetteerRevision === 'number' ? policy.value.gazetteerRevision : null;
  const rawPolicyStateRows: Array<Record<string, unknown>> = isObject(policy?.value) && Array.isArray(policy.value.states)
    ? (policy.value.states as unknown[]).filter(isObject)
    : [];
  const activeStateIds = new Set(gazetteerStates?.state === 'ready' ? gazetteerStates.states.map((state) => state.stateId.toLowerCase()) : []);
  const rawPolicyStateIds = rawPolicyStateRows.flatMap((row): string[] => typeof row.stateId === 'string' ? [row.stateId.toLowerCase()] : []);
  const policyStateMappingMatches = rawPolicyStateRows.length === 37
    && rawPolicyStateIds.length === 37
    && new Set(rawPolicyStateIds).size === 37
    && rawPolicyStateIds.every((id) => activeStateIds.has(id));
  const policyUsesCurrentGazetteer = !policy || policy.value === null || Boolean(policyGazetteerRevision === gazetteerStates?.revision && policyStateMappingMatches);

  useEffect(() => {
    if (policyKey !== 'title_verification_state_bands') return undefined;
    let active = true;
    setGazetteerStatesLoading(true);
    setGazetteerStatesError(null);
    if (!canReadGazetteer) {
      setGazetteerStatesError('The selected staff profile cannot view approved state choices.');
      setGazetteerStatesLoading(false);
      return () => { active = false; };
    }
    void adminGazetteerService.getStates().then((result) => {
      if (!active) return;
      setGazetteerStates(result);
      setGazetteerStatesLoading(false);
    }).catch((error: unknown) => {
      if (!active) return;
      setGazetteerStatesError(errorText(error));
      setGazetteerStatesLoading(false);
    });
    return () => { active = false; };
  }, [canReadGazetteer, policyKey]);

  useEffect(() => {
    if (policyKey !== 'title_verification_state_bands' || !gazetteerReady || !policy || dirty) return;
    const currentDraft = createPolicyEditorDraft(policyKey, metadata.fields, policy);
    const savedRows = Array.isArray(currentDraft.value.states) ? currentDraft.value.states.filter(isObject) : [];
    const rowsById = new Map(savedRows.flatMap((row) => typeof row.stateId === 'string' ? [[row.stateId.toLowerCase(), row] as const] : []));
    const stateField = metadata.fields.find((field) => field.key === 'states');
    const states = gazetteerStates!.states.map((state) => {
      const saved = rowsById.get(state.stateId.toLowerCase());
      if (saved) return { ...saved, stateId: state.stateId };
      const blank = Object.fromEntries((stateField?.item?.fields ?? []).filter((field) => field.required !== false).map((field) => [field.key, '']));
      return { ...blank, stateId: state.stateId };
    });
    const next = { ...currentDraft, value: { ...currentDraft.value, gazetteerRevision: String(gazetteerStates!.revision), states } };
    baseline.current = draftSignature(next);
    setDraft(next);
    setStateBandReviewed(false);
  }, [dirty, gazetteerReady, gazetteerStates, metadata.fields, policy, policyKey]);

  const loadSponsoredProperties = useCallback(async (page = 1) => {
    const requestVersion = ++sponsoredPropertyDirectoryRequestVersion.current;
    setSponsoredPropertyDirectoryStatus('loading');
    setSponsoredPropertyDirectoryError(null);
    try {
      const params = new URLSearchParams({
        queryVersion: 'canonical-v1', sort: 'newest', status: 'available', withPhotosOnly: 'false',
        page: String(page), limit: '100',
      });
      const result = await propertyService.getProperties(params);
      if (requestVersion !== sponsoredPropertyDirectoryRequestVersion.current) return;
      const pageOptions = result.properties.map(propertySelectOption).filter((option) => option.value && option.label.trim());
      setSponsoredPropertyOptions((current) => {
        const byId = new Map(current.map((option) => [option.value, option]));
        pageOptions.forEach((option) => byId.set(option.value, option));
        return [...byId.values()];
      });
      setSponsoredPropertyPage(result.page || page);
      setSponsoredPropertyPages(result.pages ?? Math.ceil(result.total / Math.max(1, result.limit)));
      setSponsoredPropertyDirectoryStatus('ready');
    } catch (error) {
      if (requestVersion !== sponsoredPropertyDirectoryRequestVersion.current) return;
      setSponsoredPropertyDirectoryStatus('error');
      setSponsoredPropertyDirectoryError(errorText(error));
    }
  }, []);

  const sponsoredPlacementOptions = useMemo(() => {
    if (!isObject(policy?.value) || !Array.isArray(policy.value.placements)) return [];
    const ids = policy.value.placements.flatMap((entry) => isObject(entry) && typeof entry.placementId === 'string' ? [entry.placementId] : []);
    return [...new Set(ids)].map((id, index) => ({
      value: id,
      label: isMongoId(id) ? `Saved placement ${index + 1}` : humanizeKey(id),
    }));
  }, [policy?.value]);

  const savedPropertyIds = useMemo(() => {
    if (!isObject(policy?.value) || !Array.isArray(policy.value.placements)) return [];
    return [...new Set(policy.value.placements.flatMap((entry) => isObject(entry) && typeof entry.propertyId === 'string' ? [entry.propertyId] : []))];
  }, [policy?.value]);

  useEffect(() => {
    if (policyKey !== 'sponsored_placements' || !canManage) return undefined;
    void loadSponsoredProperties(1);
    return () => { sponsoredPropertyDirectoryRequestVersion.current += 1; };
  }, [canManage, loadSponsoredProperties, policyKey]);

  useEffect(() => {
    if (policyKey !== 'sponsored_placements' || !canManage || !savedPropertyIds.length) return;
    const known = new Set(sponsoredPropertyOptions.map((option) => option.value));
    const unresolved = savedPropertyIds.filter((id) => !known.has(id) && !requestedSavedPropertyIds.current.has(id));
    if (!unresolved.length) return;
    unresolved.forEach((id) => requestedSavedPropertyIds.current.add(id));
    setSponsoredPropertyOptions((current) => {
      const byId = new Map(current.map((option) => [option.value, option]));
      unresolved.forEach((id, index) => byId.set(id, { value: id, label: `Saved listing ${index + 1} · details loading` }));
      return [...byId.values()];
    });
    let active = true;
    void Promise.all(unresolved.map(async (id) => {
      try {
        const property = await propertyService.getPropertyById(id);
        return propertySelectOption({ _id: property._id, title: property.title, publicReference: property.publicReference });
      } catch {
        return { value: id, label: 'Saved listing · details unavailable' };
      }
    })).then((resolved) => {
      if (!active) return;
      setSponsoredPropertyOptions((current) => {
        const byId = new Map(current.map((option) => [option.value, option]));
        resolved.forEach((option) => byId.set(option.value, option));
        return [...byId.values()];
      });
    });
    return () => { active = false; };
  }, [canManage, policyKey, savedPropertyIds, sponsoredPropertyOptions]);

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
    setRecipientDirectoryRecords([]);
    if (!canLoadVerificationRecipients) {
      setVerificationRecipientDirectoryStatus('restricted');
      setVerificationRecipientCandidates([]);
      return;
    }
    setVerificationRecipientDirectoryStatus('loading');
    try {
      let directoryRecords: AdminStaffRecord[] = [];
      const records = policyKey === 'data_protection_review'
        ? await (async () => {
          const all: AdminStaffRecord[] = [];
          const seen = new Set<string>();
          let after: string | undefined;
          do {
            const page = await staffAccessChangeService.listStaff({ limit: 100, ...(after ? { after } : {}) });
            all.push(...page.staff);
            if (page.nextCursor && seen.has(page.nextCursor)) throw new Error('The staff list could not be completed. Refresh and try again.');
            if (page.nextCursor) seen.add(page.nextCursor);
            after = page.nextCursor ?? undefined;
          } while (after);
          directoryRecords = all;
          return all.filter((record) => record.role === 'admin' && record.accountStatus === 'active'
            && record.departments?.includes('compliance_data_protection') && !record.departments.includes('internal_audit'));
        })()
        : await staffAccessChangeService.listVerificationCaseReviewRecipientCandidates();
      if (verificationRecipientDirectoryRequestVersion.current !== requestVersion) return;
      setRecipientDirectoryRecords(directoryRecords.length ? directoryRecords : records);
      setVerificationRecipientCandidates(records);
      setVerificationRecipientDirectoryStatus('ready');
    } catch (error) {
      if (verificationRecipientDirectoryRequestVersion.current !== requestVersion) return;
      setVerificationRecipientDirectoryStatus('error');
      setVerificationRecipientDirectoryError(errorText(error));
    }
  }, [canLoadVerificationRecipients, policyKey]);

  useEffect(() => {
    if (!['verification_case_review', 'data_protection_review'].includes(policyKey)) return undefined;
    void loadVerificationRecipientCandidates();
    return () => { verificationRecipientDirectoryRequestVersion.current += 1; };
  }, [loadVerificationRecipientCandidates, policyKey]);

  useEffect(() => {
    if (!dirty) return undefined;
    const confirmPolicyNavigation = (event: MouseEvent) => {
      if (approvedNavigation.current) return;
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target || event.defaultPrevented) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.origin === window.location.origin
        && (destination.pathname !== window.location.pathname || destination.search !== window.location.search)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void confirmAction('Your unsaved policy changes will be lost.', 'Leave page', 'Discard changes and leave?').then((confirmed) => {
          if (!confirmed || !link.isConnected) return;
          approvedNavigation.current = true;
          onDirtyChange(false);
          link.click();
          approvedNavigation.current = false;
        });
      }
    };
    document.addEventListener('click', confirmPolicyNavigation, true);
    return () => document.removeEventListener('click', confirmPolicyNavigation, true);
  }, [dirty, onDirtyChange]);

  const updateValue = (path: Array<string | number>, nextValue: unknown) => {
    keepFormEmptyAfterSubmit.current = false;
    setDraft((current) => {
      if (policyKey === 'title_verification_state_bands' && path.length === 3 && path[0] === 'states' && typeof path[1] === 'number' && path[2] === 'travelCostMode') {
        const rowPath = ['states', path[1]] as Array<string | number>;
        const currentRows = Array.isArray(current.value.states) ? current.value.states : [];
        const rowAtIndex = currentRows[path[1]];
        const currentRow = isObject(rowAtIndex) ? rowAtIndex : {};
        let next = updatePolicyDraftAtPath(current.value, path, nextValue) as Record<string, unknown>;
        if (nextValue === 'none') {
          next = updatePolicyDraftAtPath(next, [...rowPath, 'travelCostMinor'], POLICY_NULL_SENTINEL) as Record<string, unknown>;
          next = updatePolicyDraftAtPath(next, [...rowPath, 'travelCostReference'], POLICY_NULL_SENTINEL) as Record<string, unknown>;
          next = updatePolicyDraftAtPath(next, [...rowPath, 'travelRecipientSubAccountCode'], '') as Record<string, unknown>;
        } else if (nextValue === 'at_cost') {
          next = updatePolicyDraftAtPath(next, [...rowPath, 'travelCostMinor'], POLICY_NULL_SENTINEL) as Record<string, unknown>;
          if (currentRow.travelCostReference === POLICY_NULL_SENTINEL) next = updatePolicyDraftAtPath(next, [...rowPath, 'travelCostReference'], '') as Record<string, unknown>;
        } else if (nextValue === 'flat') {
          if (currentRow.travelCostMinor === POLICY_NULL_SENTINEL) next = updatePolicyDraftAtPath(next, [...rowPath, 'travelCostMinor'], '') as Record<string, unknown>;
          if (currentRow.travelCostReference === POLICY_NULL_SENTINEL) next = updatePolicyDraftAtPath(next, [...rowPath, 'travelCostReference'], '') as Record<string, unknown>;
        }
        setStateBandReviewed(false);
        return { ...current, value: next };
      }
      const topLevelField = path.length === 1 && typeof path[0] === 'string'
        ? metadata.fields.find((field) => field.key === path[0])
        : undefined;
      const value = topLevelField?.type === 'number'
        ? resizePolicyArraysForCount(metadata.fields, current.value, topLevelField.key, nextValue)
        : updatePolicyDraftAtPath(current.value, path, nextValue) as Record<string, unknown>;
      return { ...current, value };
    });
    if (policyKey === 'title_verification_state_bands') setStateBandReviewed(false);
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
        compliance_data_protection: 'Compliance & Data Protection',
      }[department] ?? department.replaceAll('_', ' '))).join(' + ') || 'Administrator';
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
  const recipientNames = useMemo(() => new Map(recipientDirectoryRecords.map((record) => [
    record.identityId,
    `${record.name?.trim() || 'Name unavailable'} · ${record.email?.trim() || 'Email unavailable'}`,
  ])), [recipientDirectoryRecords]);

  const parseValue = (): AdminPolicyValue | null => {
    if (policyKey === 'profile_trust_scoring') {
      const result = serializeTrustScoringDraft(draft.value);
      if (result.errors.length || result.value === null) {
        setFormError(result.errors.join(' '));
        return null;
      }
      return result.value;
    }
    if (policyKey === 'fee_schedule') {
      const result = serializeFeeScheduleDraft(draft.value);
      if (result.errors.length || result.value === null) {
        setFormError(result.errors.join(' '));
        return null;
      }
      return result.value;
    }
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
          periodErrors.push(`${label}: enter a whole number of days from 1 to 36,500, or choose Use website default.`);
        }
        valueDraft[key] = typeof raw === 'string' ? raw : '';
      }
      if (periodErrors.length) {
        setFormError(periodErrors.join(' '));
        return null;
      }
    }
    if (policyKey === 'title_verification_state_bands' && gazetteerStates?.state === 'ready') {
      valueDraft.gazetteerRevision = String(gazetteerStates.revision);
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
    if (policyKey === 'title_verification_state_bands') {
      if (gazetteerStatesLoading) { setFormError('Wait for the approved state choices to finish loading.'); return; }
      if (!gazetteerReady || !approvedGazetteer) { setFormError('The approved Nigeria location dataset does not contain all 37 states and FCT. Review the location dataset before changing this setting.'); return; }
      if (!policyUsesCurrentGazetteer) { setFormError('This saved setting uses an earlier location dataset. Review the current dataset and rebuild all 37 state rows before submitting.'); return; }
      if (!stateBandReviewed) { setFormError('Review all 37 state values before continuing to authenticator confirmation.'); return; }
    }
    if (policyKey === 'partner_service_terms') {
      const services = Array.isArray(draft.value.services) ? draft.value.services.filter(isObject) : [];
      const incomplete = PARTNER_SERVICE_DEFINITIONS.filter((definition) => {
        const row = services.find((item) => item.kind === definition.kind && item.serviceKey === definition.serviceKey);
        return !row || typeof row.label !== 'string' || !row.label.trim()
          || !Array.isArray(row.specialties) || row.specialties.length === 0
          || !Array.isArray(row.paymentTerms) || row.paymentTerms.length === 0;
      });
      if (incomplete.length) {
        setFormError(`Complete all ${PARTNER_SERVICE_DEFINITIONS.length} services. Each one needs a customer-facing name, at least one eligible specialty and at least one payment option. Check the service list above for unfinished entries.`);
        return;
      }
    }
    if (policyKey === 'verification_case_review' || policyKey === 'data_protection_review') {
      if (verificationRecipientDirectoryStatus !== 'ready') {
        setFormError(verificationRecipientDirectoryStatus === 'restricted'
          ? 'The staff directory is unavailable for this selected profile.'
          : 'Load the eligible administrator directory before submitting this policy change.');
        return;
      }
      if (!verificationRecipientCandidates.length) {
        setFormError(policyKey === 'data_protection_review' ? 'No active Data Protection administrator is currently available in the staff directory.' : 'No active Executive administrator is currently available in the staff directory.');
        return;
      }
      if (selectedVerificationRecipientIds.length < 1 || selectedVerificationRecipientIds.length > 50
        || !selectedVerificationRecipientsAreListed
        || new Set(selectedVerificationRecipientIds).size !== selectedVerificationRecipientIds.length) {
        setFormError(policyKey === 'data_protection_review' ? 'Select 1–50 unique active Data Protection administrators from the staff directory.' : 'Select 1–50 unique active Executive administrators from the staff directory.');
        return;
      }
    }
    if (!policy || !Number.isInteger(policy.revision) || policy.revision < 0) {
      setFormError('The current policy details are unavailable. Refresh before submitting.'); return;
    }
    if (policy.value && hasSensitiveFields(policy.value)) {
      setFormError('This setting contains private information and cannot be changed here.'); return;
    }
    const schemaDrift = findPolicySchemaDrift(metadata.fields, policy.value);
    if (schemaDrift.length) {
      setFormError('This setting includes choices this page cannot change. Refresh or contact your system administrator before continuing.');
      return;
    }
    const reason = draft.reason.trim();
    if (!reason || reason.length > 500) {
      setFormError('Enter a reason of 1–500 characters.'); return;
    }
    const value = parseValue();
    if (value === null) return;
    if (policyKey === 'title_verification_state_bands') {
      const stateBandErrors = validateTitleVerificationStateBands(value, approvedGazetteer);
      if (stateBandErrors.length) { setFormError(stateBandErrors.join(' ')); return; }
    }
    if (policyKey === 'map_display_provider') {
      const provider = isObject(value) ? value.provider : undefined;
      if (!mapConfig || typeof provider !== 'string' || !availableMapProviders.some((option) => option.id === provider)) {
        setFormError('Choose a map service available for this website.');
        return;
      }
    }
    await onPrepare(policyKey, value, reason);
  };

  const requestDecision = async (revision: AdminPolicyRevision, decision: 'approved' | 'rejected') => {
    const verb = decision === 'approved' ? 'approve' : 'reject';
    if (!await confirmAction(`Your access will be checked and the decision recorded.`, `${verb === 'approve' ? 'Approve' : 'Reject'} change`, `${verb === 'approve' ? 'Approve' : 'Reject'} this ${metadata.label} change?`)) return;
    void onDecision(policyKey, revision, decision);
  };

  if (panel.loading && !policy) return <LoadingState label={`Loading ${metadata.label} settings...`} />;
  if (panel.policyError && !policy) return <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800" role="alert"><p>{panel.policyError}</p><Button type="button" variant="secondary" className="mt-3" onClick={() => onRetry(policyKey)}>Try again</Button></div>;
  if (!policy) return <div className="rounded-2xl border border-outline-variant/15 bg-white p-5" role="status">These settings are temporarily unavailable.</div>;

  const currentHasSecret = policy.value !== null && hasSensitiveFields(policy.value);
  const schemaDrift = findPolicySchemaDrift(metadata.fields, policy.value);
  const schemaAvailable = schemaDrift.length === 0 && !currentHasSecret;
  const retentionPeriodsReady = policyKey !== 'retention' || effectiveRetentionPeriodsReady(policy.effectiveRetentionPeriods);
  const retentionPeriodKeys = new Set<string>(retentionPeriodFields.map(({ key }) => key));
  const policyEditorFields = policyKey === 'retention'
    ? metadata.fields.filter((field) => !retentionPeriodKeys.has(field.key))
    : policyKey === 'title_verification_state_bands'
      ? metadata.fields.filter((field) => field.key !== 'gazetteerRevision')
      : metadata.fields;
  const retentionPeriodDisabled = protectedBusy || !schemaAvailable || !retentionPeriodsReady;
  const titleStateRows = Array.isArray(draft.value.states) ? draft.value.states.filter(isObject) : [];
  const titleDraftReady = policyKey !== 'title_verification_state_bands' || Boolean(gazetteerReady && gazetteerStates
    && titleStateRows.length === 37 && draft.value.gazetteerRevision === String(gazetteerStates.revision));
  const canLoadCurrentValues = canManage && policy.value !== null && !currentHasSecret && schemaAvailable
    && (policyKey !== 'title_verification_state_bands' || (policyUsesCurrentGazetteer && titleDraftReady));
  const loadCurrentValues = async () => {
    if (!policy || policy.value === null) return;
    if (dirty && !await confirmAction('Your unsaved edits will be replaced with the current saved settings.', 'Load saved values', 'Discard unsaved changes?')) return;
    const next = createPolicyEditorDraft(policyKey, metadata.fields, policy);
    baseline.current = draftSignature(next);
    keepFormEmptyAfterSubmit.current = false;
    setDraft(next);
    setFormError(null);
    setDirty(false);
    setStateBandReviewed(false);
    onDirtyChange(false);
    document.getElementById('policy-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    onRetry(policyKey);
  };
  return <section className="policy-detail" aria-labelledby={`${policyKey}-heading`}>
    <header className="policy-detail-hero">
      <div>
        <p className="policy-detail-eyebrow">{metadata.category}</p>
        <h2 id={`${policyKey}-heading`}>{metadata.label}</h2>
        <div className="policy-detail-meta">
          {metadata.department ? <span>{departmentLabel(metadata.department)}</span> : null}
          <span>{canManage ? 'Can edit settings' : 'View only'}</span>
        </div>
      </div>
      <div className="policy-detail-summary">
        <span className="policy-detail-status" data-state={policy.state}>{policyStateLabel(policy.state)}</span>
      </div>
    </header>
    <nav className="policy-detail-nav" aria-label="Setting details">
      <a href="#policy-current">Current settings</a>
      <a href="#policy-editor">{canManage ? 'Edit values' : 'Access details'}</a>
      <a href="#policy-history">Change history</a>
    </nav>

    {panel.policyError ? <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{panel.policyError}</div> : null}
    <div className="policy-detail-grid">
      <div id="policy-current" className="policy-detail-card policy-detail-current space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold">Current settings</h3>
          {canLoadCurrentValues ? <Button type="button" variant="secondary" onClick={loadCurrentValues}>Edit current values</Button> : null}
        </div>
        <p className="text-sm">Status: <strong>{policyStateLabel(policy.state)}</strong></p>
        <p className="text-xs text-secondary">Current version: {policy.revision}</p>
        {policy.approvedAt ? <p className="text-sm">Approved/effective: {safeDate(policy.approvedAt)}</p> : null}
        {policyKey === 'retention' ? <section className="space-y-3 rounded-lg border border-outline-variant/15 bg-surface-container-low p-4" aria-label="Retention periods in use">
          <div><h3 className="font-bold">Retention periods in use</h3><p className="mt-1 text-xs text-secondary">These are the current values. Each value and its website default are shown.</p></div>
          {policy.effectiveRetentionPeriods?.length ? <dl className="grid gap-3 sm:grid-cols-2">{retentionPeriodFields.map(({ key, label }) => {
            const period = policy.effectiveRetentionPeriods?.find((item) => item.key === key);
            return <div key={key} className="rounded-lg bg-white p-3 text-sm"><dt className="font-bold">{label}</dt><dd className="mt-1"><strong>{period ? `${period.value} ${period.unit}` : 'Unavailable'}</strong>{period ? ` · Set by: ${period.source === 'database' ? 'Saved setting' : 'Website default'}` : null}</dd>{period ? <dd className="mt-1 text-xs text-secondary">Website default: {period.environmentDefault} {period.unit}</dd> : null}</div>;
          })}</dl> : <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">We could not load the current retention periods. Refresh before changing them.</p>}
        </section> : null}
        {policyKey === 'map_display_provider' && mapConfig ? <div className="rounded-lg bg-surface-container-low p-4 text-sm" aria-label="Map currently in use">
          <p>Map service in use: <strong>{mapConfig.supportedProviders.find((provider) => provider.id === mapConfig.provider)?.label ?? 'Selected map'}</strong></p>
          <p className="mt-1 text-xs text-secondary">{mapConfig.selectionSource === 'default' ? 'Website default · no saved choice yet' : 'Selected in the saved map settings'}</p>
        </div> : null}
        {policyKey === 'map_display_provider' && mapConfigStatus !== 'ready' ? <div role={mapConfigStatus === 'error' ? 'alert' : 'status'} className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <p>{mapConfigStatus === 'loading' ? 'Checking which map is in use…' : 'We could not check which map is active. Try again before changing it.'}</p>
          {mapConfigStatus === 'error' ? <Button type="button" variant="secondary" className="mt-2" onClick={onRetryMapConfig}>Check map setting again</Button> : null}
        </div> : null}
        {policyKey === 'map_display_provider'
          ? policy.state === 'unconfigured' ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{metadata.unconfiguredNote}</p> : null
          : policy.state === 'unconfigured'
            ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{metadata.unconfiguredNote ?? 'This setting has not been set up yet, and no starting values are available.'}</p>
            : <div className="max-h-80 overflow-auto rounded-lg bg-surface-container-low p-4 text-sm" aria-label={`${metadata.label} current values`}><PolicyValueDisplay value={policyValueForDisplay(policyKey, policy.value, policyKey === 'title_verification_state_bands' ? gazetteerStates : null, recipientNames)} /></div>}
        {policyKey === 'title_verification_state_bands' ? <div role="status" className="rounded-lg bg-surface-container-low p-3 text-sm">
          <p>Active Nigeria location dataset revision: <strong>{gazetteerStatesLoading ? 'Checking…' : gazetteerReady && gazetteerStates ? gazetteerStates.revision : 'Unavailable'}</strong></p>
          {gazetteerStatesError ? <p className="mt-1 text-red-700">{gazetteerStatesError}</p> : null}
          <p className="mt-1 text-secondary">State choices come from the approved Nigeria location dataset. A policy change is active only when its saved status says approved.</p>
        </div> : null}
        {currentHasSecret ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Sensitive fields are redacted. Editing is disabled to avoid resubmitting redacted values.</p> : null}
        <p className="text-xs text-secondary">Saving a setting does not by itself confirm that connected services, access details, or data sources are ready.</p>
      </div>

      {canManage ? <form id="policy-editor" className="policy-detail-card policy-detail-form space-y-3" noValidate onSubmit={(event) => void submitRevision(event)}>
        <div>
          <h3 className="font-bold">Edit setting values</h3>
          <p className="mt-1 text-sm text-secondary">Make a change below. Confirm it with your authenticator app before saving.</p>
        </div>
        {metadata.note && policyKey !== 'title_verification_state_bands' ? <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{metadata.note}</p> : null}
        {policyKey === 'title_verification_state_bands' ? <section className="space-y-2 rounded-xl border border-outline-variant/20 bg-surface-container-low p-4 text-sm" aria-label="Approved location state choices">
          <h4 className="font-bold">State choices for this setting</h4>
          {gazetteerStatesLoading ? <LoadingState label="Loading approved state choices…" /> : null}
          {gazetteerStatesError ? <p role="alert">The approved state choices could not be loaded. Refresh the page or review the Nigeria location dataset.</p> : null}
          {!gazetteerStatesLoading && !gazetteerStatesError && !gazetteerReady ? <p role="status">The approved Nigeria location dataset is {gazetteerStates?.state === 'incomplete' ? 'incomplete' : 'not set up'}. This editor opens only when all 37 approved state names are available.</p> : null}
          {gazetteerReady && gazetteerStates ? <p role="status">Using revision {gazetteerStates.revision} of the approved location dataset for all 37 states and FCT.</p> : null}
          {!policyUsesCurrentGazetteer ? <p role="alert">The saved setting uses an earlier location dataset. Review the current dataset and enter the state values again; saved amounts and references will not be remapped automatically.</p> : null}
          <p>Enter costs in whole naira. References and recipient codes must come from approved Finance, Legal and payout setup. Missing recipient routing can prevent a quote from being paid. This is REALTIQ administrative validation, not a government guarantee or statutory title warranty.</p>
          {!gazetteerReady && canReadGazetteer ? <Button type="button" variant="secondary" onClick={onOpenNigeriaGazetteer}>Review Nigeria location dataset</Button> : null}
        </section> : null}
        {!schemaAvailable ? <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{currentHasSecret ? 'This setting contains private information and cannot be changed here.' : 'This setting includes choices this page cannot change. Refresh or contact your system administrator before continuing.'}</p> : null}
        {['verification_case_review', 'data_protection_review'].includes(policyKey) ? <section className="space-y-2 rounded-lg border border-outline-variant/15 bg-surface-container-low p-4" aria-label="Eligible review administrators">
          <div><h4 className="font-bold">{policyKey === 'data_protection_review' ? 'Senior Data Protection recipients' : 'Senior Trust & Safety recipients'}</h4><p className="mt-1 text-xs leading-5 text-secondary">Select eligible active administrators from the staff directory.</p></div>
          {verificationRecipientDirectoryStatus === 'loading' ? <LoadingState label="Loading eligible administrators…" /> : null}
          {verificationRecipientDirectoryStatus === 'restricted' ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">The staff directory is unavailable for this selected profile. Choose an authorized staff profile.</p> : null}
          {verificationRecipientDirectoryStatus === 'error' ? <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800"><p>Eligible administrators could not be loaded. {verificationRecipientDirectoryError}</p><Button type="button" variant="secondary" className="mt-2" onClick={() => void loadVerificationRecipientCandidates()}>Retry staff list</Button></div> : null}
          {verificationRecipientDirectoryStatus === 'ready' && !verificationRecipientCandidates.length ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">There are no eligible active administrators available.</p> : null}
          {verificationRecipientDirectoryStatus === 'ready' && verificationRecipientCandidates.length > 0 ? <p role="status" className="text-sm">{verificationRecipientCandidates.length} eligible administrator{verificationRecipientCandidates.length === 1 ? '' : 's'} available. Choose between 1 and 50 unique recipients.</p> : null}
          {verificationRecipientDirectoryStatus === 'ready' && selectedVerificationRecipientIds.some((identityId) => typeof identityId === 'string' && identityId && !availableVerificationRecipientIds.has(identityId)) ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">A previously saved recipient is no longer in the staff directory. Replace or remove that selection before submitting.</p> : null}
          {policyKey === 'verification_case_review' && selectedExecutiveCandidatesWithoutTrustSafety ? <p role="note" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">This person is not assigned to Trust &amp; Safety. Choose someone with both Executive and Trust &amp; Safety access.</p> : null}
          {verificationRecipientDirectoryStatus === 'ready' && verificationRecipientCandidates.length > 0 ? <Button type="button" variant="secondary" onClick={() => void loadVerificationRecipientCandidates()}>Refresh staff list</Button> : null}
        </section> : null}
        {policyKey === 'retention' ? <section className="space-y-4 rounded-lg border border-outline-variant/15 p-4" aria-label="Editable retention periods">
          <div><h4 className="font-bold">Retention period settings</h4><p className="mt-1 text-xs leading-5 text-secondary">Use the website default or set a saved value for each period. Periods use whole days from 1 to 36,500. An inactive-account period triggers an administrator review suggestion; reaching a period does not automatically delete every record. Legal holds and the approved deletion process still apply.</p></div>
          {!retentionPeriodsReady ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">We could not load all current retention periods. Refresh before changing them.</p> : null}
          {retentionPeriodFields.map(({ key, label, help }) => {
            const period = policy.effectiveRetentionPeriods?.find((item) => item.key === key);
            const mode = retentionModeFor(draft.value, key);
            const helpId = `retention-${key}-help`;
            return <div key={key} className="grid gap-3 rounded-lg bg-surface-container-low p-3 sm:grid-cols-[minmax(0,1fr)_minmax(220px,0.8fr)] sm:items-start">
              <div><h5 className="text-sm font-bold">{label}</h5><p id={helpId} className="mt-1 text-xs leading-5 text-secondary">{help}</p><p className="mt-2 text-xs text-secondary">Currently active: <strong>{period ? `${period.value} days` : 'Unavailable'}</strong> · {period ? (period.source === 'database' ? 'Saved setting' : 'Website default') : 'Could not confirm the source'}</p>{period ? <p className="mt-1 text-xs text-secondary">Website default: {period.environmentDefault} days</p> : null}</div>
              <div><label className="block text-xs font-bold" htmlFor={`retention-mode-${key}`}>How should this period be set?<select id={`retention-mode-${key}`} aria-label={`${label} setting`} aria-describedby={helpId} className="mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm font-normal" disabled={retentionPeriodDisabled || !period} value={mode} onChange={(event) => updateRetentionChoice(key, event.target.value === 'console' ? 'console' : 'environment')}><option value="environment">Use website default{period ? ` (${period.environmentDefault} days)` : ''}</option><option value="console">Set a saved value</option></select></label>
                {mode === 'console' ? <label className="mt-2 block text-xs font-bold" htmlFor={`retention-value-${key}`}>Saved value (days)<input id={`retention-value-${key}`} aria-label={`${label} saved value in days`} aria-describedby={helpId} type="number" min={1} max={36500} step={1} inputMode="numeric" className="mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm font-normal" disabled={retentionPeriodDisabled} value={retentionInputFor(draft.value, key)} onChange={(event) => updateRetentionInput(key, event.target.value)} /></label> : null}
              </div>
            </div>;
          })}
        </section> : null}
        {policyKey === 'map_display_provider' && !availableMapProviders.length && mapConfigStatus === 'ready' ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No map option is ready to choose because this website has not been connected to a map service. Ask the site administrator to finish setup.</p> : null}
        {policyKey === 'sponsored_placements' ? <section className="space-y-2 rounded-lg border border-outline-variant/15 bg-surface-container-low p-4" aria-label="Sponsored placement choices">
          <div><h4 className="text-sm font-bold">Choose a listing</h4><p className="mt-1 text-xs text-secondary">Listings are shown by name and public reference. The listing ID is filled in when you select one.</p></div>
          {sponsoredPropertyDirectoryStatus === 'loading' && sponsoredPropertyPage === 0 ? <LoadingState label="Loading available listings…" /> : null}
          {sponsoredPropertyDirectoryStatus === 'error' ? <div role="alert" className="text-sm text-red-700"><p>Listing choices could not be loaded. {sponsoredPropertyDirectoryError}</p><Button type="button" variant="secondary" className="mt-2" onClick={() => void loadSponsoredProperties(sponsoredPropertyPage || 1)}>Retry listings</Button></div> : null}
          {sponsoredPropertyDirectoryStatus === 'ready' && !sponsoredPropertyOptions.length ? <p role="status" className="text-sm text-secondary">No available listings were returned.</p> : null}
          {sponsoredPropertyDirectoryStatus === 'loading' && sponsoredPropertyPage > 0 ? <p role="status" className="text-xs text-secondary">Loading more listings…</p> : null}
          {sponsoredPropertyDirectoryStatus === 'ready' && sponsoredPropertyPage > 0 && sponsoredPropertyPage < sponsoredPropertyPages ? <Button type="button" variant="secondary" onClick={() => void loadSponsoredProperties(sponsoredPropertyPage + 1)}>Load more listings</Button> : null}
          {!sponsoredPlacementOptions.length ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">No placement choices are available to select yet. This setting has no saved placement choices, and the admin policy contract does not provide a placement directory. Ask for the approved placement names before adding a placement.</p> : null}
        </section> : null}
        {policyKey === 'title_verification_state_bands' && gazetteerReady && !policyUsesCurrentGazetteer ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">This policy uses an earlier approved location dataset. The saved values are preserved for review, but they cannot be changed until the state mapping is reviewed against the current dataset.</p> : null}
        {policyKey === 'title_verification_state_bands' && gazetteerReady && !titleDraftReady ? <p role="status">Preparing the 37 state rows from the approved list…</p> : null}
        {policyKey === 'profile_trust_scoring'
          ? <ProfileTrustScoringEditor value={draft.value} onChange={updateValue} disabled={protectedBusy || !schemaAvailable} />
          : policyKey === 'fee_schedule'
          ? <FeeScheduleEditor value={draft.value} onChange={(next) => updateValue(['entries'], next.entries)} disabled={protectedBusy || !schemaAvailable} />
          : policyKey === 'partner_service_terms'
            ? <><div className="max-w-3xl rounded-xl border border-outline-variant/20 bg-white p-4 sm:p-5">
              <AdminPolicyValueEditor fields={policyEditorFields.filter((field) => field.key !== 'services')} value={draft.value} onChange={updateValue} disabled={protectedBusy || !schemaAvailable} />
            </div><PartnerServiceTermsEditor value={draft.value} disabled={protectedBusy || !schemaAvailable} onChange={updateValue} /></>
          : policyKey === 'title_verification_state_bands' && gazetteerReady && gazetteerStates && titleDraftReady && policyUsesCurrentGazetteer
            ? <><div className="max-w-xl rounded-xl border border-outline-variant/20 bg-white p-4 sm:p-5">
              <AdminPolicyValueEditor fields={policyEditorFields.filter((field) => field.key === 'effectiveFrom')} value={draft.value} onChange={updateValue} disabled={protectedBusy || !schemaAvailable} />
            </div><TitleVerificationStateBandsEditor
              states={gazetteerStates.states}
              rows={titleStateRows}
              policyOptions={gazetteerStates.policyOptions}
              disabled={protectedBusy || !schemaAvailable}
              onChange={(index, key, value) => updateValue(['states', index, key], value)}
            /></>
            : policyKey === 'title_verification_state_bands' ? null : <AdminPolicyValueEditor
            fields={policyEditorFields}
            value={draft.value}
            onChange={updateValue}
            disabled={protectedBusy || !schemaAvailable || !retentionPeriodsReady || (policyKey === 'map_display_provider' && (!mapConfig || !availableMapProviders.length))}
            enumOptions={policyKey === 'map_display_provider' ? { provider: mapProviderOptions } : ['verification_case_review', 'data_protection_review'].includes(policyKey) ? verificationRecipientEnumOptions : undefined}
            fieldOptions={policyKey === 'sponsored_placements' ? { propertyId: sponsoredPropertyOptions, placementId: sponsoredPlacementOptions } : undefined}
            fieldOptionMessages={policyKey === 'sponsored_placements' ? {
              propertyId: sponsoredPropertyDirectoryStatus === 'ready' && sponsoredPropertyPage < sponsoredPropertyPages
                ? 'More listings are available above.'
                : sponsoredPropertyDirectoryStatus === 'error' ? 'Retry the listing choices above.' : '',
              placementId: sponsoredPlacementOptions.length ? 'The placement key is filled in when you choose it.' : 'No saved placement choices are available for this setting yet.',
            } : undefined}
            disabledFieldOptions={policyKey === 'sponsored_placements' ? [
              ...(sponsoredPropertyDirectoryStatus !== 'ready' ? ['propertyId'] : []),
              ...(!sponsoredPlacementOptions.length ? ['placementId'] : []),
            ] : undefined}
          />}
        {policyKey === 'title_verification_state_bands' && gazetteerReady && titleDraftReady && policyUsesCurrentGazetteer ? <section className="rounded-lg border border-outline-variant/20 p-3" aria-label="Review state pricing">
          <p className="text-sm font-semibold">Review all 37 states before submitting this change.</p>
          <p className="mt-1 text-xs text-secondary">Location dataset revision: {gazetteerStates?.revision}. State IDs are attached from this approved list and cannot be edited.</p>
          <label className="mt-3 flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={stateBandReviewed} onChange={(event) => setStateBandReviewed(event.target.checked)} /><span>I reviewed all 37 state values and confirm they reflect the approved decisions.</span></label>
        </section> : null}
        <label className="block text-sm font-semibold">Reason<textarea aria-label="Reason" required className="mt-1 w-full rounded-lg border border-outline-variant/30 px-3 py-2" rows={3} maxLength={500} value={draft.reason} onChange={(event) => updateReason(event.target.value)} /><span className="mt-1 block text-xs font-normal text-secondary">{draft.reason.trim().length}/500 characters</span></label>
        {formError ? <p role="alert" className="text-sm text-red-700">{formError}</p> : null}
        {panel.validationErrors.length ? <ul role="alert" aria-label="Please review these fields" className="list-disc space-y-1 rounded-lg bg-red-50 p-3 pl-8 text-sm text-red-800">{panel.validationErrors.map((message, index) => <li key={`${index}:${message}`}>{message}</li>)}</ul> : null}
        {panel.needsReview ? <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><input className="mt-1" type="checkbox" onChange={() => onAcknowledgeReview(policyKey)} /><span>I reviewed the latest policy settings and change history before preparing another change.</span></label> : null}
        {panel.notice ? <div role="status" className="rounded-lg bg-surface-container-low p-3 text-sm"><p>{panel.notice}</p>{panel.notice.toLowerCase().includes('authenticator') ? <Link className="mt-2 inline-block font-bold text-primary underline" to="/dashboard/admin/settings">Open account security settings</Link> : null}</div> : null}
        {panel.writeDenied ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">This staff profile does not have permission to change this policy.</p> : null}
        <div className={policyKey === 'title_verification_state_bands' ? 'sticky bottom-0 z-10 -mx-4 border-t border-outline-variant/20 bg-white/95 p-4 backdrop-blur sm:-mx-6 lg:-mx-8' : ''}>
          <Button type={panel.writeDenied ? 'button' : 'submit'} loading={protectedBusy} disabled={panel.writeDenied || protectedBusy || panel.loading || panel.needsReview || !schemaAvailable || !retentionPeriodsReady || (policyKey === 'map_display_provider' && (!mapConfig || !availableMapProviders.length)) || (['verification_case_review', 'data_protection_review'].includes(policyKey) && !verificationRecipientDirectoryReady) || (policyKey === 'title_verification_state_bands' && (!gazetteerReady || !policyUsesCurrentGazetteer || !titleDraftReady || !stateBandReviewed))}>{panel.writeDenied ? 'Policy changes unavailable' : 'Submit policy change'}</Button>
        </div>
      </form> : <div id="policy-editor" className="policy-detail-card policy-detail-readonly space-y-3"><span className="material-symbols-outlined" aria-hidden="true">lock</span><h3 className="font-bold">View-only policy access</h3><p className="text-sm text-secondary">Your staff profile can view this policy but does not have permission to change it.</p></div>}
    </div>

    <div id="policy-history" className="policy-detail-card policy-detail-history">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Change history</h3><Button type="button" variant="secondary" disabled={panel.loading || panel.historyLoading} onClick={() => onRetry(policyKey)}>Refresh settings and history</Button></div>
      {['verification_case_review', 'data_protection_review'].includes(policyKey) && verificationRecipientDirectoryStatus === 'error' ? <div role="status" className="mt-3 text-sm text-secondary">Staff names are unavailable right now. <Button type="button" variant="secondary" className="ml-2" onClick={() => void loadVerificationRecipientCandidates()}>Retry staff list</Button></div> : null}
      {panel.historyError ? <div role="alert" className="mt-3 text-sm text-red-700"><p>{panel.historyError}</p><Button type="button" variant="secondary" className="mt-2" onClick={() => onRetry(policyKey)}>Retry history</Button></div> : null}
      {panel.historyLoading && panel.revisions.length === 0 ? <LoadingState label="Loading change history..." /> : null}
      {panel.revisions.length === 0 && !panel.historyLoading && !panel.loading ? <div className="policy-detail-empty"><span className="material-symbols-outlined" aria-hidden="true">history</span><p>There is no change history for this policy yet.</p><span>Submitted changes and their decisions will appear here.</span></div> : null}
      <ol className="mt-3 space-y-3">
        {panel.revisions.map((revision) => {
          const isPending = revision.state === 'pending';
          const currentPersonPrepared = Boolean(currentIdentityId && revision.preparedBy === currentIdentityId);
          const canPresentDecision = isPending && Boolean(currentIdentityId) && !currentPersonPrepared;
          return <li key={revision.id} className="policy-detail-revision">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2"><span className="policy-detail-status" data-state={revision.state}>{policyStateLabel(revision.state)}</span><span className="text-xs text-secondary">Based on the previous policy setting</span></div>
              <span className="text-xs text-secondary">Submitted {safeDate(revision.createdAt)}</span>
            </div>
            <p className="mt-2 text-sm"><strong>Reason:</strong> {revision.reason}</p>
            <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold">View submitted policy values</summary><div className="mt-2 max-h-60 overflow-auto rounded-lg bg-surface-container-low p-3 text-sm"><PolicyValueDisplay value={policyValueForDisplay(policyKey, revision.value, policyKey === 'title_verification_state_bands' ? gazetteerStates : null, recipientNames)} /></div></details>
            {revision.approvedAt ? <p className="mt-2 text-xs text-secondary">Approved/effective {safeDate(revision.approvedAt)}</p> : null}
            {revision.rejectedAt ? <p className="mt-2 text-xs text-secondary">Rejected {safeDate(revision.rejectedAt)}</p> : null}
            {isPending && currentPersonPrepared ? <p className="mt-3 text-sm text-secondary">You prepared this change. A different authorised person must approve or reject it.</p> : null}
            {isPending && !currentIdentityId ? <p className="mt-3 text-sm text-secondary">Sign in again before making a decision.</p> : null}
            {canPresentDecision && canApprove && <div className="mt-3"><p className="mb-2 text-xs text-secondary">A different authorized staff member must approve this change.</p><div className="flex flex-wrap gap-2"><Button type="button" disabled={protectedBusy} onClick={() => requestDecision(revision, 'approved')}>Approve change</Button><Button type="button" variant="secondary" disabled={protectedBusy} onClick={() => requestDecision(revision, 'rejected')}>Reject change</Button></div></div>}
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
  canReadGazetteer: boolean;
  onOpenNigeriaGazetteer: () => void;
}

const PolicyIndex = ({ policyKeys, panels, mapConfig, onSelect, onRefresh, canReadGazetteer, onOpenNigeriaGazetteer }: PolicyIndexProps) => <div className="space-y-7">
  {getAdminPolicyCategories().filter((category) => policyKeys.some((key) => getAdminPolicyMetadata(key).category === category)).map((category) => <section key={category} aria-labelledby={`category-${category.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}>
    <h2 id={`category-${category.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`} className="mb-3 text-lg font-bold">{category}</h2>
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {policyKeys.filter((key) => getAdminPolicyMetadata(key).category === category).map((key) => {
        const metadata = getAdminPolicyMetadata(key);
        const panel = panels[key];
        const policy = panel.policy;
        return <li key={key} className="rounded-xl border border-outline-variant/15 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div><h3 className="font-bold">{metadata.label}</h3>{metadata.department ? <p className="mt-1 text-xs text-secondary">Responsible team: <span>{metadata.department.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())}</span></p> : <p className="mt-1 text-xs text-secondary">Your staff department determines whether you can view this setting.</p>}</div>
            {policy ? <span className="rounded-full bg-surface-container-low px-2 py-1 text-xs font-semibold capitalize">{policyStateLabel(policy.state)}</span> : null}
          </div>
          {panel.loading && !policy ? <p className="mt-3 text-sm text-secondary">Loading current policy…</p> : null}
          {panel.policyError ? <div className="mt-3" role="alert"><p className="text-sm text-red-700">{panel.policyError}</p><Button type="button" variant="secondary" className="mt-2" onClick={() => onRefresh(key)}>Retry</Button></div> : null}
          {policy ? <>
            {policy.approvedAt ? <p className="mt-1 text-xs text-secondary">Effective {safeDate(policy.approvedAt)}</p> : null}
            {key === 'map_display_provider' && mapConfig ? <p className="mt-2 text-sm">Map service in use: <strong>{mapConfig.supportedProviders.find((provider) => provider.id === mapConfig.provider)?.label ?? 'Selected map'}</strong></p> : null}
            <div className="mt-2 line-clamp-4 break-words text-xs text-secondary">{key === 'map_display_provider'
              ? policy.state === 'unconfigured' ? (metadata.unconfiguredNote ?? 'No map setting has been saved yet.') : 'The map currently in use is shown above.'
              : policy.state === 'unconfigured' ? (metadata.unconfiguredNote ?? 'No approved setting is available yet.') : policy.value === null ? 'No saved value is available.' : <PolicyValueDisplay value={policyValueForDisplay(key, policy.value)} />}</div>
            <p className="mt-2 text-xs text-secondary">Your staff department determines which policy changes you can view.</p>
          </> : null}
          <Button type="button" variant="secondary" className="mt-4 w-full" disabled={!policy} onClick={() => onSelect(key)}>View and edit policy</Button>
        </li>;
  })}
    </ul>
  </section>)}
  {canReadGazetteer ? <section aria-labelledby="gazetteer-policy-heading"><h2 id="gazetteer-policy-heading" className="mb-3 text-lg font-bold">Location records</h2><article className="rounded-xl border border-outline-variant/15 bg-white p-4 shadow-sm"><h3 className="font-bold">Nigeria location dataset</h3><p className="mt-2 text-sm text-secondary">Review the active dataset and the candidate containing 37 states, 768 constitutional local government areas, and 6 FCT Area Councils. State choices for title-verification costs come from this same approved dataset.</p><Button type="button" variant="secondary" className="mt-4 w-full sm:w-auto" onClick={onOpenNigeriaGazetteer}>Review Nigeria location dataset</Button></article></section> : null}
</div>;

const AdminPolicies = () => {
  const { user, activeProfile, token, adminAccess } = useAuth();
  const { state: mapConfigState, refresh: refreshMapConfig, hasCredential: hasMapCredential } = useMapConfig();
  const mapConfig = mapConfigState.status === 'ready' ? mapConfigState.config : null;
  const canManagePolicies = Boolean(adminAccess && !adminAccess.readOnly && hasAdminCapability(adminAccess, 'policies.manage'));
  const canApprovePolicies = Boolean(adminAccess && adminAccess.isExecutive && !adminAccess.readOnly && hasAdminCapability(adminAccess, 'policies.approve'));
  const canLoadVerificationRecipients = Boolean(adminAccess && (adminAccess.canManageStaff || adminAccess.effectiveDepartments.includes('compliance_data_protection')));
  const canReadAllPolicies = Boolean(adminAccess && (
    adminAccess.isExecutive || adminAccess.isInternalAudit ||
    adminAccess.staffDepartments.includes('executive') || adminAccess.staffDepartments.includes('internal_audit')
  ));
  const canReadGazetteer = Boolean(adminAccess && (
    adminAccess.isExecutive || adminAccess.isInternalAudit ||
    adminAccess.effectiveDepartments.some((department) => ['finance', 'data_market_intelligence'].includes(department))
  ));
  const canReadGazetteerManagement = Boolean(adminAccess && (
    adminAccess.isExecutive || adminAccess.isInternalAudit || adminAccess.effectiveDepartments.includes('data_market_intelligence')
  ));
  const canPrepareGazetteer = Boolean(adminAccess && !adminAccess.readOnly && !adminAccess.isInternalAudit
    && adminAccess.effectiveDepartments.includes('data_market_intelligence'));
  const canApproveGazetteer = Boolean(adminAccess?.isExecutive && !adminAccess.readOnly && !adminAccess.isInternalAudit);
  const accessiblePolicyKeys = adminPolicyKeys.filter((key) => {
    if (canReadAllPolicies) return true;
    const department = getAdminPolicyMetadata(key).department;
    return Boolean(department && adminAccess?.staffDepartments.includes(department));
  });
  const [panels, setPanels] = useState<PolicyPanels>(makePanels);
  const [selectedKey, setSelectedKey] = useState<AdminPolicyKey | null>(null);
  const [showNigeriaGazetteerSetup, setShowNigeriaGazetteerSetup] = useState(false);
  const [draftResetVersion, setDraftResetVersion] = useState(0);
  const [draftDirty, setDraftDirty] = useState(false);
  const requestVersions = useRef<Record<AdminPolicyKey, number>>(makeRequestVersions());
  const loadingMoreRef = useRef<Set<AdminPolicyKey>>(new Set());
  const actionRef = useRef<ActiveAction | null>(null);
  const stepUp = useBoundStepUp<AdminPolicyRevision>();
  const currentIdentityId = user?._id ?? null;
  const dataProtectionPolicyDiagnostics = useMemo(() => ({
    selectedProfileId: activeProfile?.id,
    staff: {
      isAdmin: Boolean(adminAccess),
      hasComplianceDataProtection: Boolean(adminAccess?.effectiveDepartments.includes('compliance_data_protection')),
      isInternalAudit: Boolean(adminAccess?.isInternalAudit),
      readOnly: Boolean(adminAccess?.readOnly),
      isExecutive: Boolean(adminAccess?.isExecutive),
    },
  }), [activeProfile?.id, adminAccess]);

  const refreshPolicy = useCallback(async (key: AdminPolicyKey, includeHistory = false) => {
    const requestVersion = ++requestVersions.current[key];
    setPanels((current) => ({ ...current, [key]: {
      ...current[key], loading: true, historyLoading: includeHistory, policyError: null,
      historyError: includeHistory ? null : current[key].historyError, validationErrors: [],
    } }));
    const policyPromise = adminPolicyService.getPolicy(key, key === 'data_protection_review' ? dataProtectionPolicyDiagnostics : undefined);
    const historyPromise = includeHistory ? adminPolicyService.getHistory(key, { limit: 25 }, key === 'data_protection_review' ? dataProtectionPolicyDiagnostics : undefined) : null;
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
  }, [dataProtectionPolicyDiagnostics, refreshMapConfig]);

  const canManagePolicy = (key: AdminPolicyKey) => {
    if (!canManagePolicies) return false;
    if (key === 'retention' || key === 'data_protection_review' || key === 'company_verification') {
      return Boolean(adminAccess && !adminAccess.isInternalAudit && !adminAccess.readOnly &&
        (adminAccess.effectiveDepartments?.includes('compliance_data_protection') || (key === 'company_verification' && adminAccess.isExecutive)) &&
        hasAdminCapability(adminAccess, 'policies.manage'));
    }
    if (key === 'title_verification_state_bands') {
      return Boolean(adminAccess && !adminAccess.isInternalAudit && !adminAccess.readOnly
        && (adminAccess.isExecutive || adminAccess.effectiveDepartments.includes('finance'))
        && hasAdminCapability(adminAccess, 'policies.manage'));
    }
    if (key === 'partner_service_terms') {
      return Boolean(adminAccess && !adminAccess.isInternalAudit && !adminAccess.readOnly
        && (adminAccess.isExecutive || adminAccess.effectiveDepartments.includes('third_party_network'))
        && hasAdminCapability(adminAccess, 'policies.manage'));
    }
    if (key === 'profile_trust_scoring') {
      return Boolean(adminAccess && !adminAccess.isInternalAudit && !adminAccess.readOnly
        && (adminAccess.isExecutive || adminAccess.effectiveDepartments.includes('trust_safety'))
        && hasAdminCapability(adminAccess, 'policies.manage'));
    }
    if (key !== 'map_display_provider') return true;
    return Boolean(adminAccess && !adminAccess.isInternalAudit && !adminAccess.readOnly &&
      adminAccess.effectiveDepartments?.includes('technical') &&
      hasAdminCapability(adminAccess, 'policies.manage'));
  };

  const canApprovePolicy = (key: AdminPolicyKey) => canApprovePolicies
    && !(key === 'partner_service_terms' && adminAccess?.isInternalAudit);

  useEffect(() => {
    const loadingKeys = loadingMoreRef.current;
    const versions = requestVersions.current;
    setPanels(makePanels());
    setSelectedKey(null);
    setShowNigeriaGazetteerSetup(false);
    setDraftDirty(false);
    actionRef.current = null;
    for (const key of accessiblePolicyKeys) void refreshPolicy(key);
    return () => {
      for (const key of accessiblePolicyKeys) versions[key] += 1;
      loadingKeys.clear();
    };
  }, [activeProfile?.id, accessiblePolicyKeys.join('|'), refreshPolicy, token]);

  const selectPolicy = async (key: AdminPolicyKey) => {
    if (!accessiblePolicyKeys.includes(key)) return;
    if (draftDirty && !await confirmAction('Your unsaved policy changes will be lost.', 'Open policy', 'Discard unsaved changes?')) return;
    setDraftDirty(false);
    setShowNigeriaGazetteerSetup(false);
    setSelectedKey(key);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    void refreshPolicy(key, true);
  };

  const returnToIndex = async () => {
    if (draftDirty && !await confirmAction('Your unsaved policy changes will be lost.', 'Return to policies', 'Discard unsaved changes?')) return;
    setDraftDirty(false);
    setSelectedKey(null);
    setShowNigeriaGazetteerSetup(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const openNigeriaGazetteerSetup = async () => {
    if (!canReadGazetteer) return;
    if (draftDirty && !await confirmAction('Your unsaved policy changes will be lost.', 'Open location list', 'Discard unsaved changes?')) return;
    setDraftDirty(false);
    setSelectedKey(null);
    setShowNigeriaGazetteerSetup(true);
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
      const result = await adminPolicyService.getHistory(key, { limit: 25, before: cursor }, key === 'data_protection_review' ? dataProtectionPolicyDiagnostics : undefined);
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

  const refreshAfterError = async (key: AdminPolicyKey, error: unknown, _action: 'prepare' | 'decision') => {
    const code = error instanceof ApiRequestError ? error.code : undefined;
    const status = error instanceof ApiRequestError ? error.status : undefined;
    const validationErrors = validationMessages(error);
    if (code === 'CONFLICT_POLICY_VERSION') {
      await refreshPolicy(key, true);
      setPanels((current) => ({ ...current, [key]: { ...current[key], needsReview: true, notice: 'The approved setting changed. Review the current values and history before making another change.', validationErrors } }));
      return;
    }
    if (code === 'CONFLICT_POLICY_DECIDED') {
      await refreshPolicy(key, true);
      setPanels((current) => ({ ...current, [key]: { ...current[key], notice: 'This change was already decided. The latest history is shown below.', validationErrors } }));
      return;
    }
    if (status === undefined || status >= 500) {
      await refreshPolicy(key, true);
      setPanels((current) => ({ ...current, [key]: { ...current[key], notice: 'We could not confirm this change. The latest settings and history were refreshed; review them before taking another action.', validationErrors } }));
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
      ...(key === 'data_protection_review' ? { diagnosticContext: dataProtectionPolicyDiagnostics } : {}),
      execute: async (challengeId, exactBody) => {
        try { return await adminPolicyService.prepareRevision(key, exactBody, challengeId, key === 'data_protection_review' ? dataProtectionPolicyDiagnostics : undefined); }
        catch (error) { await refreshAfterError(key, error, 'prepare'); throw error; }
      },
    });
    if (!started) {
      actionRef.current = null;
      setPanels((current) => ({ ...current, [key]: { ...current[key], notice: stepUp.getError() ?? 'The policy change request could not start.' } }));
    }
  };

  const beginDecision = async (key: AdminPolicyKey, revision: AdminPolicyRevision, decision: 'approved' | 'rejected') => {
    if (!canApprovePolicy(key) || !accessiblePolicyKeys.includes(key)) return;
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
    const changeLabel = action.key === 'retention' ? 'Retention settings' : 'Policy settings';
    let message = action.kind === 'prepare'
      ? `${changeLabel} were submitted. Current status: ${policyStateLabel(responseState).toLowerCase()}.`
      : `${changeLabel}: ${policyStateLabel(responseState).toLowerCase()}.`;
    setPanels((current) => ({ ...current, [action.key]: { ...current[action.key], notice: message } }));
    const refreshedMapConfig = await refreshPolicy(action.key, true);
    if (action.key === 'map_display_provider') {
      const submittedValue = isObject(result.value.value) ? result.value.value.provider : undefined;
      if (refreshedMapConfig && submittedValue === refreshedMapConfig.provider) {
        const label = refreshedMapConfig.supportedProviders.find((provider) => provider.id === refreshedMapConfig.provider)?.label ?? refreshedMapConfig.provider;
        message = `The website is now using ${label}.`;
      } else {
        message = 'Your choice was saved, but the website is not using it yet. Check the current map settings before trying again.';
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
        <h1 id="admin-policies-heading" className="mt-1 text-3xl font-black">Console settings</h1>
        <p className="mt-2 max-w-3xl text-sm text-secondary">Review current settings and past changes. Your staff access and the latest saved details are checked before a change is made.</p>
      </header>
      {showNigeriaGazetteerSetup ? <NigeriaGazetteerCandidateSetup key={activeProfile?.id ?? 'no-active-profile'} canRead={canReadGazetteer} canReadManagement={canReadGazetteerManagement} canPrepare={canPrepareGazetteer} canApprove={canApproveGazetteer} currentIdentityId={currentIdentityId} onBack={() => { setShowNigeriaGazetteerSetup(false); setSelectedKey(null); }} /> : !selectedKey ? <>
        <p className="text-sm text-secondary">Choose a setting available to your staff team to review its current values and past changes. Executive and Internal Audit access follows their assigned permissions.</p>
        {accessiblePolicyKeys.length || canReadGazetteer ? <PolicyIndex policyKeys={accessiblePolicyKeys} panels={panels} mapConfig={mapConfig} onSelect={selectPolicy} onRefresh={(key) => void refreshPolicy(key)} canReadGazetteer={canReadGazetteer} onOpenNigeriaGazetteer={openNigeriaGazetteerSetup} /> : <p role="status" className="rounded-xl border border-outline-variant/20 bg-white p-5 text-sm text-secondary">No settings are available for this staff team.</p>}
      </> : <>
        <div className="policy-detail-toolbar">
          <Button type="button" variant="secondary" onClick={returnToIndex}>Back to settings</Button>
          <Button type="button" variant="secondary" loading={Boolean(selectedPanel?.loading || selectedPanel?.historyLoading)} loadingLabel="Refreshing policy…" onClick={() => void refreshPolicy(selectedKey, true)}>Refresh {currentDescription}</Button>
        </div>
        <PolicyEditor
          key={`${activeProfile?.id ?? 'no-active-profile'}:${selectedKey}`}
          policyKey={selectedKey}
          panel={selectedPanel!}
          draftResetVersion={draftResetVersion}
          currentIdentityId={currentIdentityId}
          canManage={canManagePolicy(selectedKey)}
          canApprove={selectedKey ? canApprovePolicy(selectedKey) : false}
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
          canReadGazetteer={canReadGazetteer}
          onOpenNigeriaGazetteer={openNigeriaGazetteerSetup}
        />
      </>}
      <StepUpDialog challenge={stepUp.challenge} busy={stepUp.busy} error={stepUp.error} onCancel={cancelProtectedAction} onSubmit={completeProtectedAction} />
    </section>
  </AdminLayout>;
};

export default AdminPolicies;

const RetiredPolicyNotice = ({ message }: { message: string }) => <AdminLayout>
  <main className="mx-auto max-w-2xl p-4 sm:p-8">
    <section className="rounded-2xl border border-outline-variant/20 bg-white p-6 shadow-sm" role="status">
      <p className="text-xs font-bold uppercase tracking-widest text-secondary">Platform administration</p>
      <h1 className="mt-2 text-2xl font-black">This policy is no longer available</h1>
      <p className="mt-3 text-sm text-secondary">{message}</p>
      <Link className="mt-5 inline-flex rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-on-primary" to="/dashboard/admin/policies">Return to policy list</Link>
    </section>
  </main>
</AdminLayout>;

export const RetiredProfileSeatsPolicy = () => <RetiredPolicyNotice message="Team seat prices are managed with the current profile billing settings. This page no longer has settings or change history." />;

export const RetiredProfilePublicationPlansPolicy = () => <RetiredPolicyNotice message="This setting is no longer available. Use the Profile Billing Catalogue to manage plans." />;
