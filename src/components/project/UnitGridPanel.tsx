import ModalPortal from '../ui/ModalPortal';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiRequestError } from '../../lib/axios';
import { useAsync } from '../../hooks/useAsync';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { projectService, type UnitGridEditRequest, type UnitGridExportQuery, type UnitGridJob, type UnitGridJobRequest, type UnitGridMutation, type UnitGridOperation, type UnitGridQuery, type UnitGridRow, type UnitTypeDto } from '../../services/projectService';
import { stepUpService } from '../../services/stepUpService';
import { canonicalMutationAllowed, parseCanonicalInput, reconcileCanonicalFieldRegistry, serializeCanonicalMutationDrafts, type CanonicalMutationDraft } from '../../utils/canonicalFieldRegistry';
import { useCanonicalFieldDictionary } from '../../hooks/useCanonicalFieldDictionary';
import { fieldVocabularyLabel, fieldVocabularyOptions, vocabularyLabel } from '../../utils/propertyVocabulary';
import CanonicalFieldMutationsEditor from '../canonical/CanonicalFieldMutationsEditor';
import StepUpDialog from '../auth/StepUpDialog';
import Button from '../ui/Button';
import { downloadBlob } from '../../utils/download';
import { plainLanguageText } from '../../utils/apiErrorMessage';

type EditableField = string;
type JobAction = UnitGridJobRequest['action'];
type ReviewedTarget = { id: string; label: string; version: number };
type GridReview =
  | { kind: 'edit'; request: UnitGridEditRequest; summary: string; rowCount: number; targets: ReviewedTarget[] }
  | { kind: 'job'; request: UnitGridJobRequest; summary: string; rowCount: number; targets: ReviewedTarget[] };
const terminalJobStates = new Set(['completed', 'partially_completed', 'failed', 'cancelled']);
const statusLabel = (state: string): string => ({
  published: 'Published', unpublished: 'Not published', blocked: 'Needs attention', needs_review: 'Under review', archived: 'Archived',
  queued: 'Waiting to start', processing: 'In progress', completed: 'Completed', partially_completed: 'Partly completed', failed: 'Could not be completed', cancelled: 'Cancelled',
  pending: 'Waiting', available: 'Available', unavailable: 'Unavailable',
}[state] ?? 'Status updated');
const unitFieldSourceLabel = (source?: { sourceLevel: string; state: string }): string => {
  if (source?.sourceLevel === 'project') return 'From project';
  if (source?.sourceLevel === 'unitType' || source?.sourceLevel === 'unit_type') return 'From unit type';
  if (source?.sourceLevel === 'unit') return 'Set for this unit';
  return '';
};
const bulkActionLabel: Record<JobAction, string> = {
  availability: 'Change availability', field_edit: 'Edit details', price_adjustment: 'Adjust asking price',
  publish: 'Publish ready units', unpublish: 'Unpublish units', archive: 'Archive units', confirm: 'Confirm details',
};
const displayValue = (value: unknown, key: string, dictionary?: ReturnType<typeof useCanonicalFieldDictionary>['dictionary']): string => {
  if (value === null) return 'Not applicable';
  if (value === false) return 'No';
  if (value === true) return 'Yes';
  if (value === 0) return '0';
  if (value === '') return 'No value entered';
  if (typeof value === 'string') return fieldVocabularyLabel(dictionary, key, value) ?? (key === 'propertyType' ? vocabularyLabel(dictionary, 'propertyTypes', value) : undefined) ?? value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map((item) => typeof item === 'string' ? fieldVocabularyLabel(dictionary, key, item) ?? vocabularyLabel(dictionary, 'amenities', item) ?? item : displayValue(item, key, dictionary)).join(', ');
  if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => `${String(dictionary?.fields.find((item) => item.key === childKey)?.label ?? childKey.replace(/([a-z])([A-Z])/g, '$1 $2'))}: ${displayValue(childValue, childKey, dictionary)}`).join(' · ');
  return 'Not set';
};

const sourceValue = (fieldsValue: Record<string, unknown>, key: string, dictionary?: ReturnType<typeof useCanonicalFieldDictionary>['dictionary']): string => {
  if (!Object.prototype.hasOwnProperty.call(fieldsValue, key)) return 'Not provided';
  return displayValue(fieldsValue[key], key, dictionary);
};
const mutationLabel = (mutation: UnitGridMutation, dictionary?: ReturnType<typeof useCanonicalFieldDictionary>['dictionary']): string => {
  const label = String(dictionary?.fields.find((item) => item.key === mutation.field)?.label ?? mutation.field.replace(/([a-z])([A-Z])/g, '$1 $2'));
  if (mutation.operation === 'reset_to_inherit') return `${label}: use shared value`;
  if (mutation.operation === 'unset') return `${label}: clear saved value`;
  return `${label}: ${displayValue(mutation.value, mutation.field, dictionary)}`;
};

const errorText = (raw: unknown): string => raw instanceof ApiRequestError ? raw.message : raw instanceof Error ? raw.message : 'We could not complete that action. Please try again.';

const unitTypeName = (unitType: UnitTypeDto, index: number, dictionary?: ReturnType<typeof useCanonicalFieldDictionary>['dictionary']): string => {
  const name = unitType.canonicalFields.unitTypeName;
  if (typeof name === 'string' && name.trim()) return name.trim();
  const propertyType = fieldVocabularyLabel(dictionary, 'propertyType', unitType.canonicalFields.propertyType);
  return propertyType ? `${propertyType} type` : `Unit type ${index + 1}`;
};

const unitName = (row: UnitGridRow): string => {
  if (row.publicReference?.trim()) return row.publicReference;
  const identifier = row.effectiveFields.unitIdentifier;
  return typeof identifier === 'string' && identifier.trim() ? identifier : 'Unit without an identifier';
};

const UnitGridPanel = ({ projectId }: { projectId: string }) => {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<UnitGridQuery['sort']>('newest');
  const [currency, setCurrency] = useState<'' | 'NGN' | 'USD'>('');
  const [availabilityFilter, setAvailabilityFilter] = useState<UnitGridQuery['availability']>();
  const [publicationFilter, setPublicationFilter] = useState<UnitGridQuery['publicationState']>();
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [unitTypeFilter, setUnitTypeFilter] = useState('');
  const [propertyTypeFilter, setPropertyTypeFilter] = useState('');
  const [minimumPriceInput, setMinimumPriceInput] = useState('');
  const [maximumPriceInput, setMaximumPriceInput] = useState('');
  const [priceBounds, setPriceBounds] = useState<{ minPrice?: number; maxPrice?: number }>({});
  const [refreshKey, setRefreshKey] = useState(0);
  const gridQuery: UnitGridQuery = {
    page, limit: 25, sort, search: search || undefined,
    availability: availabilityFilter, publicationState: publicationFilter, problemsOnly: problemsOnly || undefined,
    unitTypeId: unitTypeFilter.trim() || undefined, propertyType: propertyTypeFilter.trim() || undefined,
    ...priceBounds,
    currency: (sort?.startsWith('price_') || priceBounds.minPrice !== undefined || priceBounds.maxPrice !== undefined) && currency ? currency : undefined,
  };
  const { data: grid, loading, error, execute } = useAsync(() => projectService.getUnitGrid(projectId, gridQuery), true, `${projectId}:${JSON.stringify(gridQuery)}:${refreshKey}`);
  const { dictionary } = useCanonicalFieldDictionary();
  const [unitTypes, setUnitTypes] = useState<UnitTypeDto[]>([]);
  const [unitTypesLoading, setUnitTypesLoading] = useState(false);
  const [unitTypesError, setUnitTypesError] = useState<string | null>(null);
  const fields = useMemo(() => dictionary
    ? reconcileCanonicalFieldRegistry(dictionary).filter((item) => item.entities.includes('unit') && canonicalMutationAllowed(item, 'project_unit', 'set'))
    : [], [dictionary]);
  const propertyTypeOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((item) => item.key === 'propertyType'), dictionary), [dictionary]);
  const currencyOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((item) => item.key === 'currency'), dictionary), [dictionary]);
  const availabilityOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((item) => item.key === 'availability'), dictionary), [dictionary]);
  const targetAvailabilityOptions = availabilityOptions.filter((option) => !['sold', 'not released'].includes(option.label.trim().toLowerCase()));
  const [selected, setSelected] = useState<string[]>([]);
  const [field, setField] = useState<EditableField>('bedrooms');
  const selectedField = fields.find((item) => item.key === field) ?? fields[0];
  const fieldOptions: readonly string[] = selectedField.options ?? [];
  const [operation, setOperation] = useState<'set' | 'reset_to_inherit'>('set');
  const [fieldValue, setFieldValue] = useState('');
  const [runtimeDrafts, setRuntimeDrafts] = useState<CanonicalMutationDraft[]>([]);
  const [targetUnitTypeId, setTargetUnitTypeId] = useState('');
  const [jobAction, setJobAction] = useState<JobAction>('availability');
  const [availability, setAvailability] = useState('');
  const [adjustmentMode, setAdjustmentMode] = useState<'amount' | 'percentage'>('amount');
  const [adjustmentDirection, setAdjustmentDirection] = useState<'increase' | 'decrease'>('increase');
  const [adjustmentValue, setAdjustmentValue] = useState('');
  const [working, setWorking] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [lastOperation, setLastOperation] = useState<UnitGridOperation | null>(null);
  const [job, setJob] = useState<UnitGridJob | null>(null);
  const [jobPollingPaused, setJobPollingPaused] = useState(false);
  const [review, setReview] = useState<GridReview | null>(null);
  const [cancelJobReview, setCancelJobReview] = useState(false);
  const [undoClock, setUndoClock] = useState(Date.now());
  const undoStepUp = useBoundStepUp<unknown>();
  const operationKeyRef = useRef<{ signature: string; key: string } | null>(null);
  const jobKeyRef = useRef<{ signature: string; key: string } | null>(null);
  const jobStatusRequestRef = useRef<{ key: string; promise: Promise<UnitGridJob> } | null>(null);
  const jobStorageKey = `realtiq:unit-grid-job:${projectId}`;

  useEffect(() => {
    let active = true;
    setUnitTypesLoading(true);
    setUnitTypesError(null);
    void projectService.listUnitTypes(projectId).then((result) => {
      if (active) setUnitTypes(result.unitTypes ?? []);
    }).catch((raw: unknown) => {
      if (active) setUnitTypesError(errorText(raw));
    }).finally(() => {
      if (active) setUnitTypesLoading(false);
    });
    return () => { active = false; };
  }, [projectId, refreshKey]);

  const readJobStatus = useCallback((jobId: string): Promise<UnitGridJob> => {
    const key = `${projectId}:${jobId}`;
    if (jobStatusRequestRef.current?.key === key) return jobStatusRequestRef.current.promise;
    const request = projectService.getUnitGridJob(projectId, jobId);
    jobStatusRequestRef.current = { key, promise: request };
    void request.then(
      () => { if (jobStatusRequestRef.current?.promise === request) jobStatusRequestRef.current = null; },
      () => { if (jobStatusRequestRef.current?.promise === request) jobStatusRequestRef.current = null; },
    );
    return request;
  }, [projectId]);

  const refreshJob = async () => {
    if (!job || working) return;
    setActionError(null);
    try {
      setJob(await readJobStatus(job.id));
      setJobPollingPaused(false);
    } catch (raw) { setActionError(errorText(raw)); }
  };

  useEffect(() => {
    setJob(null);
    let savedJobId: string | null = null;
    try { savedJobId = window.sessionStorage.getItem(jobStorageKey); } catch { return; }
    if (!savedJobId) return;
    let active = true;
    void projectService.getUnitGridJob(projectId, savedJobId).then((saved) => {
      if (active) { setJob(saved); setJobPollingPaused(false); }
    }).catch((raw: unknown) => {
      if (active) setActionError(`Could not reopen the saved updates: ${errorText(raw)}`);
    });
    return () => { active = false; };
  }, [jobStorageKey, projectId]);

  const currentJobId = job?.id;
  const currentJobState = job?.state;
  useEffect(() => {
    if (!currentJobId || terminalJobStates.has(currentJobState ?? '') || jobPollingPaused) return;
    let active = true;
    let timer = 0;
    let attempts = 0;
    const poll = async () => {
      if (attempts >= 60) { setJobPollingPaused(true); return; }
      attempts += 1;
      try {
        const latest = await readJobStatus(currentJobId);
        if (!active) return;
        setJob(latest);
        if (terminalJobStates.has(latest.state)) return;
      } catch (raw) {
        if (active) setActionError(errorText(raw));
      }
      if (active) timer = window.setTimeout(() => void poll(), 5000);
    };
    timer = window.setTimeout(() => void poll(), 5000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [currentJobId, currentJobState, jobPollingPaused, readJobStatus]);

  useEffect(() => {
    if (!lastOperation?.undoExpiresAt) return;
    const timer = window.setInterval(() => setUndoClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [lastOperation?.undoExpiresAt]);

  const rows = (grid?.items ?? []).filter((row) => selected.includes(row._id));
  const hasActiveJob = Boolean(job && !terminalJobStates.has(job.state));
  const applyPriceBounds = () => {
    const min = minimumPriceInput.trim() === '' ? undefined : Number(minimumPriceInput);
    const max = maximumPriceInput.trim() === '' ? undefined : Number(maximumPriceInput);
    if ((min !== undefined || max !== undefined) && !currency) {
      setActionError('Choose a currency before filtering prices.');
      return;
    }
    if ((min !== undefined && (!Number.isFinite(min) || min < 0)) || (max !== undefined && (!Number.isFinite(max) || max < 0)) || (min !== undefined && max !== undefined && min > max)) {
      setActionError('Enter valid non-negative price bounds with minimum no higher than maximum.');
      return;
    }
    setActionError(null);
    setPriceBounds({ minPrice: min, maxPrice: max });
    setPage(1);
    setSelected([]);
  };

  const exportGrid = async () => {
    if (exporting) return;
    const usesPrice = Boolean(sort?.startsWith('price_') || priceBounds.minPrice !== undefined || priceBounds.maxPrice !== undefined);
    if (usesPrice && !currency) {
      setActionError('Choose a currency before exporting a price-sorted or price-filtered grid.');
      return;
    }
    const query: UnitGridExportQuery = {
      sort,
      search: search || undefined,
      availability: availabilityFilter,
      publicationState: publicationFilter,
      problemsOnly: problemsOnly || undefined,
      unitTypeId: unitTypeFilter.trim() || undefined,
      propertyType: propertyTypeFilter.trim() || undefined,
      ...priceBounds,
      currency: usesPrice ? currency as 'NGN' | 'USD' : undefined,
    };
    setExporting(true);
    setExportStatus('');
    try {
      const blob = await projectService.downloadUnitGridCsv(projectId, query);
      downloadBlob(blob, 'project-unit-grid-filtered.csv');
      setExportStatus('Downloaded all project units that match your current filters.');
    } catch (raw) { setActionError(errorText(raw)); }
    finally { setExporting(false); }
  };
  const keyFor = (ref: typeof operationKeyRef, signature: string) => {
    if (ref.current?.signature === signature) return ref.current.key;
    const key = `grid_${crypto.randomUUID()}`;
    ref.current = { signature, key };
    return key;
  };

  const currentMutation = (): UnitGridMutation | null => {
    const config = fields.find((item) => item.key === field);
    if (!config) { setActionError('Detail choices are unavailable. Refresh the project before editing.'); return null; }
    if (operation === 'reset_to_inherit') {
      if (!config.inherits) { setActionError('This detail does not use a shared project or unit type value.'); return null; }
      return { field, operation };
    }
    const parsed = parseCanonicalInput(config, fieldValue);
    if (!parsed.ok) { setActionError(parsed.error); return null; }
    if (config.condition === 'Terraced House or Townhouse' && rows.some((row) => !['terraced house', 'townhouse'].includes(String(row.effectiveFields.propertyType ?? '').toLowerCase()))) {
      setActionError('Terrace floors apply only to Terraced House or Townhouse units. Filter or select only applicable units.');
      return null;
    }
    if (config.key === 'loadingVehicleAccessType' && rows.some((row) => row.effectiveFields.loadingVehicleAccess !== true)) {
      setActionError('Loading access type can be changed only when every selected unit has loading vehicle access enabled.');
      return null;
    }
    return { field, operation: 'set', value: parsed.value };
  };

  const currentMutations = (): UnitGridMutation[] | null => {
    let mutations: Array<{ field: string; operation: string; value?: unknown }> = [];
    if (runtimeDrafts.length) {
      if (!dictionary) { setActionError('These details are unavailable right now. Refresh the project before editing.'); return null; }
      const serialized = serializeCanonicalMutationDrafts(runtimeDrafts, reconcileCanonicalFieldRegistry(dictionary), 'project_unit');
      if (Object.keys(serialized.errors).length) { setActionError(Object.values(serialized.errors).join(' ')); return null; }
      if (serialized.mutations.some((mutation) => mutation.operation === 'set_null')) {
        setActionError('This detail cannot be cleared this way. Choose a value, clear it or use the shared value when available.');
        return null;
      }
      mutations = serialized.mutations;
    }
    if (operation === 'reset_to_inherit' || fieldValue.trim() !== '') {
      const mutation = currentMutation();
      if (!mutation) return null;
      mutations = [...mutations, mutation];
    }
    if (!mutations.length) { setActionError('Enter a value or choose how this detail should be used.'); return null; }
    if (new Set(mutations.map((mutation) => mutation.field)).size !== mutations.length) { setActionError('Remove duplicate details before continuing.'); return null; }
    return mutations.map((mutation) => ({
      field: mutation.field,
      operation: mutation.operation as UnitGridMutation['operation'],
      ...(Object.prototype.hasOwnProperty.call(mutation, 'value') ? { value: mutation.value } : {}),
    }));
  };

  const selectedRows = (): UnitGridRow[] | null => {
    if (!grid || !rows.length || rows.length !== selected.length) { setActionError('Select units from this page before continuing.'); return null; }
    if (rows.some((row) => !Number.isInteger(row.version))) { setActionError('Some selected units have changed. Refresh the list before continuing.'); return null; }
    return rows;
  };

  const handleFailure = (raw: unknown) => {
    setActionError(errorText(raw));
    if (raw instanceof ApiRequestError && raw.status === 409) {
      setConflict(true);
      operationKeyRef.current = null;
      jobKeyRef.current = null;
    }
  };

  const submitDirectEdit = async () => {
    if (conflict || working || !grid) return;
    setActionError(null);
    const targets = selectedRows();
    const mutations = currentMutations();
    if (!targets || !mutations?.length) return;
    const unsigned = { expectedProjectVersion: grid.projectVersion, rows: targets.map((row) => ({ unitId: row._id, expectedVersion: row.version, canonicalFieldMutations: mutations })) };
    const signature = JSON.stringify(unsigned);
    setReview({
      kind: 'edit',
      request: { ...unsigned, operationKey: keyFor(operationKeyRef, signature) },
      rowCount: targets.length,
      targets: targets.map((row) => ({ id: row._id, label: unitName(row), version: row.version })),
      summary: mutations.map((mutation) => mutationLabel(mutation, dictionary)).join(' · '),
    });
  };

  const submitTypeMove = async () => {
    if (conflict || working || !grid) return;
    setActionError(null);
    const targets = selectedRows();
    if (!targets) return;
    const targetType = unitTypes.find((item) => item.id === targetUnitTypeId);
    if (!targetType) { setActionError('Choose a current unit type from this project.'); return; }
    const unsigned = { expectedProjectVersion: grid.projectVersion, rows: targets.map((row) => ({ unitId: row._id, expectedVersion: row.version, unitTypeId: targetType.id })) };
    const signature = JSON.stringify(unsigned);
    const typeIndex = unitTypes.findIndex((item) => item.id === targetType.id);
    setReview({ kind: 'edit', request: { ...unsigned, operationKey: keyFor(operationKeyRef, signature) }, rowCount: targets.length, targets: targets.map((row) => ({ id: row._id, label: unitName(row), version: row.version })), summary: `Move selected units to ${unitTypeName(targetType, typeIndex, dictionary)}` });
  };

  const submitJob = async () => {
    if (conflict || working || !grid) return;
    if (hasActiveJob) {
      setActionError('Wait for the current updates to finish before starting another set.');
      return;
    }
    if (jobAction === 'confirm') {
      setActionError('The listing update reminder is unavailable right now. You can continue with other changes.');
      return;
    }
    if (jobAction === 'availability' && !targetAvailabilityOptions.some((option) => option.value === availability)) {
      setActionError('Choose an availability option from the list.');
      return;
    }
    setActionError(null);
    const targets = selectedRows();
    if (!targets) return;
    let mutations: UnitGridMutation[] | null = null;
    if (jobAction === 'field_edit') {
      mutations = currentMutations();
      if (!mutations?.length) return;
    }
    const adjustment = Number(adjustmentValue);
    if (jobAction === 'price_adjustment' && (!Number.isFinite(adjustment) || adjustment <= 0 || (adjustmentMode === 'amount' && !Number.isInteger(adjustment)))) {
      setActionError('Enter a positive price adjustment. Amount changes must be whole numbers.');
      return;
    }
    const unsigned: Omit<UnitGridJobRequest, 'operationKey'> = {
      expectedProjectVersion: grid.projectVersion,
      action: jobAction,
      ...(jobAction === 'availability' ? { actionOptions: { targetAvailability: availability } } : {}),
      ...(jobAction === 'price_adjustment' ? { actionOptions: { mode: adjustmentMode, direction: adjustmentDirection, value: adjustment } } : {}),
      rows: targets.map((row) => ({ unitId: row._id, expectedVersion: row.version, ...(mutations ? { canonicalFieldMutations: mutations } : {}) })),
    };
    const signature = JSON.stringify(unsigned);
    const options = unsigned.actionOptions?.targetAvailability
      ? ` · Set availability to ${fieldVocabularyLabel(dictionary, 'availability', unsigned.actionOptions.targetAvailability) ?? unsigned.actionOptions.targetAvailability}`
      : unsigned.actionOptions?.mode
        ? ` · ${unsigned.actionOptions.direction === 'increase' ? 'Increase' : 'Decrease'} by ${unsigned.actionOptions.value}${unsigned.actionOptions.mode === 'percentage' ? '%' : ` ${currency}`}`
        : '';
    setReview({
      kind: 'job',
      request: { ...unsigned, operationKey: keyFor(jobKeyRef, signature) },
      rowCount: targets.length,
      targets: targets.map((row) => ({ id: row._id, label: unitName(row), version: row.version })),
      summary: `${bulkActionLabel[jobAction]}${options}${mutations ? ` · ${mutations.map((mutation) => mutationLabel(mutation, dictionary)).join(' · ')}` : ''}`,
    });
  };

  const confirmReview = async () => {
    if (!review || working || conflict) return;
    const current = review;
    if (current.kind === 'job' && hasActiveJob) {
      setReview(null);
      setActionError('These updates are still in progress. Refresh the progress before starting another set of updates.');
      return;
    }
    setWorking(true);
    setActionError(null);
    try {
      if (current.kind === 'edit') {
        const result = await projectService.editUnitGrid(projectId, current.request);
        setLastOperation(result.operation);
        setSelected([]);
        setRuntimeDrafts([]);
        operationKeyRef.current = null;
      } else {
        const created = await projectService.createUnitGridJob(projectId, current.request);
        setJob(created);
        setJobPollingPaused(false);
        try { window.sessionStorage.setItem(jobStorageKey, created.id); } catch { /* Recovery remains available through the current job panel. */ }
        setSelected([]);
        if (current.request.action === 'field_edit') setRuntimeDrafts([]);
        jobKeyRef.current = null;
      }
      setReview(null);
      setRefreshKey((value) => value + 1);
    } catch (raw) {
      setReview(null);
      handleFailure(raw);
    } finally { setWorking(false); }
  };

  const dismissJob = () => {
    try { window.sessionStorage.removeItem(jobStorageKey); } catch { /* The current panel can still be closed. */ }
    setJob(null);
  };

  const cancelJob = async () => {
    if (!job || working || terminalJobStates.has(job.state)) return;
    setWorking(true);
    setActionError(null);
    try {
      setJob(await projectService.cancelUnitGridJob(projectId, job.id));
      setCancelJobReview(false);
    } catch (raw) {
      handleFailure(raw);
    }
    finally { setWorking(false); }
  };

  const beginUndo = async (operationId: string, undoExpiresAt?: string | null) => {
    const expiry = undoExpiresAt ? Date.parse(undoExpiresAt) : null;
    if (undoExpiresAt && (!Number.isFinite(expiry) || expiry === null)) {
      setActionError('.Refresh its status before trying again.');
      return;
    }
    if (expiry !== null && expiry <= undoClock) {
      setActionError('The time to undo this change has passed. Refresh the unit list to check its current status.');
      if (lastOperation?.id === operationId) setLastOperation({ ...lastOperation, undoAvailable: false });
      return;
    }
    setActionError(null);
    const path = `/api/projects/${encodeURIComponent(projectId)}/unit-grid/operations/${encodeURIComponent(operationId)}/undo`;
    await undoStepUp.begin({ method: 'POST', path, body: {}, label: `Undo unit-grid operation ${operationId}`,
      execute: (challengeId, exactBody) => stepUpService.undoUnitGridOperation(projectId, operationId, challengeId, exactBody) });
  };

  const checkJobRowUndo = async (operationId: string, unitId: string) => {
    if (!job || working) return;
    setActionError(null);
    try {
      const latest = await readJobStatus(job.id);
      setJob(latest);
      const row = latest.rows.find((candidate) => candidate.unitId === unitId && candidate.operationId === operationId);
      if (!row?.undoAvailable) {
        setActionError('This unit can no longer be restored from that update.');
        return;
      }
      await beginUndo(operationId, row.undoExpiresAt);
    } catch (raw) { handleFailure(raw); }
  };

  const completeUndo = async (code: string): Promise<boolean> => {
    if (working) return false;
    setActionError(null);
    setWorking(true);
    try {
      const result = await undoStepUp.complete(code);
      if (!result.ok) {
        const message = result.error ?? undoStepUp.error ?? '';
        if (message.includes('CONFLICT_GRID_UNDO_EXPIRED') && lastOperation) setLastOperation({ ...lastOperation, undoAvailable: false });
        if (message.includes('CONFLICT_')) {
          setActionError(message);
          setRefreshKey((value) => value + 1);
          if (job) {
            try { setJob(await readJobStatus(job.id)); } catch { /* Keep the undo conflict visible if status refresh is unavailable. */ }
          }
        }
        return false;
      }
      setLastOperation(null);
      setRefreshKey((value) => value + 1);
      if (job) setJob(await readJobStatus(job.id));
      return true;
    } catch (raw) {
      if (raw instanceof ApiRequestError && raw.status === 409) {
        if (raw.code === 'CONFLICT_GRID_UNDO_EXPIRED' && lastOperation) setLastOperation({ ...lastOperation, undoAvailable: false });
        setActionError(errorText(raw));
        setRefreshKey((value) => value + 1);
        if (job) {
          try { setJob(await readJobStatus(job.id)); } catch { /* Keep the undo conflict visible if status refresh is unavailable. */ }
        }
      } else handleFailure(raw);
    }
    finally { setWorking(false); }
    return false;
  };

  const selectVisibleFailedJobRows = () => {
    const failedIds = new Set((job?.rows ?? []).filter((row) => row.state === 'failed').map((row) => row.unitId));
    const visibleRows = (grid?.items ?? []).filter((row) => failedIds.has(row._id));
    if (!visibleRows.length) {
      setActionError('No units from this update that need attention are visible on this page. Refresh the list and review the affected units before trying again.');
      return;
    }
    setSelected(visibleRows.map((row) => row._id));
    setActionError('Units that did not update on this page are selected. Review their latest details, then choose what to change and try again.');
  };

  return <section className="rounded-xl border border-outline-variant/10 bg-white p-5">
    <h2 className="text-xl font-black">Unit inventory</h2>
    <p className="mt-1 text-sm text-secondary">Details shown here include values inherited from the project or unit type. Edits apply to the units you select.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <input aria-label="Search units" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} className="min-w-[180px] flex-1 rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" placeholder="Search units" />
      <Button type="button" variant="secondary" onClick={() => { setPage(1); setSelected([]); setSearch(searchInput.trim()); }}>Search</Button>
      <Button type="button" variant="secondary" loading={exporting} loadingLabel="Exporting..." title="Downloads all units matching your filters, including units on other pages." onClick={() => void exportGrid()}>Download matching units (CSV)</Button>
      <select aria-label="Sort units" value={sort} onChange={(event) => { const next = event.target.value as UnitGridQuery['sort']; if (next?.startsWith('price_') && !currency) { setActionError('Choose a currency before sorting by price.'); return; } setActionError(null); setSort(next); setPage(1); setSelected([]); }} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm">{[['newest', 'Newest'], ['price_asc', 'Price low to high'], ['price_desc', 'Price high to low'], ['availability', 'Availability'], ['publication', 'Publication'], ['unit_type', 'Unit type']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <Button type="button" variant="secondary" disabled={loading || unitTypesLoading} onClick={() => { setRefreshKey((value) => value + 1); void execute(); }}>Refresh units</Button>
    </div>
    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <select aria-label="Currency for price filters" value={currency} onChange={(event) => { const next = event.target.value as '' | 'NGN' | 'USD'; if (!next && (sort?.startsWith('price_') || priceBounds.minPrice !== undefined || priceBounds.maxPrice !== undefined)) { setActionError('Clear price sorting and bounds before removing the currency.'); return; } setCurrency(next); setActionError(null); setPage(1); setSelected([]); }} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" disabled={!currencyOptions.length}><option value="">Choose currency for price sort and bounds</option>{currency && !currencyOptions.some((option) => option.value === currency) ? <option value={currency}>Unavailable option: {currency}</option> : null}{currencyOptions.map((option) => <option key={option.value} value={option.value}>{option.label} for price sort and bounds</option>)}</select>
      <select aria-label="Filter by availability" value={availabilityFilter ?? ''} onChange={(event) => { setAvailabilityFilter(event.target.value || undefined); setPage(1); setSelected([]); }} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" disabled={!availabilityOptions.length}><option value="">All availability</option>{availabilityFilter && !availabilityOptions.some((option) => option.value === availabilityFilter) ? <option value={availabilityFilter}>Unavailable option: {availabilityFilter}</option> : null}{availabilityOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      <select aria-label="Filter by publication status" value={publicationFilter ?? ''} onChange={(event) => { setPublicationFilter((event.target.value || undefined) as UnitGridQuery['publicationState']); setPage(1); setSelected([]); }} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm"><option value="">All publication states</option>{['published', 'unpublished', 'blocked', 'needs_review', 'archived'].map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}</select>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={problemsOnly} onChange={(event) => { setProblemsOnly(event.target.checked); setPage(1); setSelected([]); }} />Problems only</label>
      <select aria-label="Filter by unit type" value={unitTypeFilter} onChange={(event) => { setUnitTypeFilter(event.target.value); setPage(1); setSelected([]); }} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" disabled={unitTypesLoading || Boolean(unitTypesError)}><option value="">All unit types</option>{unitTypeFilter && !unitTypes.some((item) => item.id === unitTypeFilter) ? <option value={unitTypeFilter}>Previously chosen unit type is no longer available</option> : null}{unitTypes.map((item, index) => <option key={item.id} value={item.id}>{unitTypeName(item, index, dictionary)}</option>)}</select>
      <select aria-label="Filter by property type" value={propertyTypeFilter} onChange={(event) => { setPropertyTypeFilter(event.target.value); setPage(1); setSelected([]); }} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" disabled={!dictionary}><option value="">All property types</option>{propertyTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      <input aria-label="Minimum price" type="number" min={0} value={minimumPriceInput} onChange={(event) => setMinimumPriceInput(event.target.value)} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" placeholder="Minimum price" />
      <input aria-label="Maximum price" type="number" min={0} value={maximumPriceInput} onChange={(event) => setMaximumPriceInput(event.target.value)} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" placeholder="Maximum price" />
      <Button type="button" variant="secondary" onClick={applyPriceBounds}>Apply price bounds</Button>
    </div>
    {loading ? <p className="mt-3 text-sm text-secondary">Loading units…</p> : null}
    {error ? <p role="alert" className="mt-3 text-sm text-error">{error}</p> : null}
    {unitTypesError ? <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-error"><span>Unit type choices could not be loaded: {unitTypesError}</span><Button type="button" variant="secondary" onClick={() => setRefreshKey((value) => value + 1)}>Retry unit types</Button></div> : null}
    {exportStatus ? <p role="status" className="mt-3 text-sm text-secondary">{exportStatus}</p> : null}
    {grid ? <>
      <p className="mt-3 text-xs font-semibold text-secondary">{grid.pagination.total} units · Page {grid.pagination.page} of {grid.pagination.pages}</p>
      <div className="mt-3 flex items-center gap-3 text-xs font-semibold text-secondary"><label className="flex items-center gap-2"><input type="checkbox" checked={grid.items.length > 0 && grid.items.every((row) => selected.includes(row._id))} onChange={(event) => setSelected(event.target.checked ? grid.items.map((row) => row._id) : [])} />Select this page</label><span>{selected.length} selected</span></div>
      <div className="mt-3 max-h-[520px] space-y-3 overflow-y-auto">
        {grid.items.map((row) => <div key={row._id} className="rounded-lg border border-outline-variant/20 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={selected.includes(row._id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, row._id] : current.filter((id) => id !== row._id))} />{unitName(row)}</label><span className="text-xs text-secondary">{statusLabel(row.readiness.publicationState)}</span></div>
          <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">{['unitIdentifier', 'propertyType', 'bedrooms', 'fullBathrooms', 'powderRooms', 'allBedroomsEnSuite', 'parkingSpaces', 'negotiable', 'internalFloorArea', 'unitFootprint', 'wholeBuildingFootprint', 'plotSize', 'terraceFloors', 'furnishing', 'occupancy', 'unitFeatures', 'buildStage', 'completedBeforeHandover', 'projectedHandoverMonth', 'askingPrice', 'currency', 'availability'].map((key) => <div key={key}><span className="font-bold text-secondary">{String(dictionary?.fields.find((item) => item.key === key)?.label ?? key.replace(/([a-z])([A-Z])/g, '$1 $2'))}: </span>{sourceValue(row.effectiveFields, key, dictionary)}{unitFieldSourceLabel(row.fieldSources[key]) ? <span className="ml-1 text-secondary">({unitFieldSourceLabel(row.fieldSources[key])})</span> : null}{Object.prototype.hasOwnProperty.call(row.rawOverrides, key) ? <span className="ml-1 text-primary">This unit: {sourceValue(row.rawOverrides, key, dictionary)}</span> : null}</div>)}</div>
          {row.readiness.blockers?.length ? <p className="mt-2 text-xs text-amber-800">Before this unit can be published, review: {row.readiness.blockers.map((item) => dictionary?.fields.find((field) => field.key === item.field)?.label ?? 'the required project details').join(', ')}.</p> : null}
          {row.readiness.problems ? <p className="mt-1 text-xs font-semibold text-amber-800">This unit has readiness problems.</p> : null}
        </div>)}
        {!grid.items.length ? <p className="rounded-lg border border-dashed border-outline-variant/20 p-5 text-sm text-secondary">No units match these filters.</p> : null}
      </div>
      <div className="mt-3 flex items-center gap-2"><Button type="button" variant="secondary" disabled={page <= 1 || loading} onClick={() => { setPage((value) => value - 1); setSelected([]); }}>Previous</Button><Button type="button" variant="secondary" disabled={page >= grid.pagination.pages || loading} onClick={() => { setPage((value) => value + 1); setSelected([]); }}>Next</Button></div>
    </> : null}
    <div className="mt-6 grid gap-4 border-t border-outline-variant/20 pt-5 lg:grid-cols-2">
      <div className="space-y-3"><h3 className="font-black">Edit unit details</h3>{selectedField ? <><div className="grid gap-2 sm:grid-cols-2"><select aria-label="Detail" value={selectedField.key} onChange={(event) => { const nextField = event.target.value; setField(nextField); setFieldValue(''); if (!fields.find((item) => item.key === nextField)?.inherits) setOperation('set'); }} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm">{fields.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select><select aria-label="How to apply this detail" value={operation} onChange={(event) => setOperation(event.target.value as 'set' | 'reset_to_inherit')} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm"><option value="set">Set a different value</option><option value="reset_to_inherit" disabled={!selectedField.inherits}>Use shared value</option></select></div>
        {operation === 'set' ? selectedField.kind === 'boolean' ? <select aria-label="Detail value" value={fieldValue} onChange={(event) => setFieldValue(event.target.value)} className="w-full rounded-lg border border-outline-variant/20 px-3 py-2 text-sm"><option value="">Choose Yes or No</option><option value="true">Yes</option><option value="false">No</option></select> : selectedField.kind === 'enum' ? <select aria-label="Detail value" value={fieldValue} onChange={(event) => setFieldValue(event.target.value)} className="w-full rounded-lg border border-outline-variant/20 px-3 py-2 text-sm"><option value="">Choose a value</option>{fieldOptions.map((item) => <option key={item} value={item}>{selectedField.optionLabels?.[item] ?? item}</option>)}</select> : <input aria-label="Detail value" type={selectedField.kind === 'text' ? 'text' : selectedField.kind === 'month' ? 'month' : 'number'} min={selectedField.min} max={selectedField.max} step={selectedField.kind === 'integer' ? 1 : 'any'} value={fieldValue} onChange={(event) => setFieldValue(event.target.value)} className="w-full rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" placeholder={selectedField.kind === 'text' ? 'Enter a value' : 'Enter a value, including 0'} /> : <p className="text-xs text-secondary">The selected field will inherit from its unit type or project unless you set a different value.</p>}</> : <p role="status" className="text-sm text-secondary">Unit detail choices are unavailable right now. Refresh the project and try again.</p>}
        <Button type="button" disabled={!rows.length || working || conflict} onClick={() => void submitDirectEdit()}>Apply to selected units</Button>
        <CanonicalFieldMutationsEditor target="project_unit" title="More unit details" value={runtimeDrafts} onChange={setRuntimeDrafts} canonicalFields={rows.length === 1 ? rows[0].rawOverrides : undefined} effectiveFields={rows.length === 1 ? rows[0].effectiveFields : undefined} fieldSources={rows.length === 1 ? rows[0].fieldSources : undefined} allowedOperations={['set', 'unset', 'reset_to_inherit']} />
        <div className="border-t border-outline-variant/20 pt-3"><label className="text-xs font-bold text-secondary" htmlFor="unit-grid-target-type">Move selected units to unit type</label><select id="unit-grid-target-type" value={targetUnitTypeId} onChange={(event) => setTargetUnitTypeId(event.target.value)} className="mt-1 w-full rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" disabled={unitTypesLoading || Boolean(unitTypesError)}><option value="">Choose a unit type</option>{unitTypes.map((item, index) => <option key={item.id} value={item.id}>{unitTypeName(item, index, dictionary)}</option>)}</select><Button type="button" variant="secondary" disabled={!rows.length || !targetUnitTypeId || working || conflict || unitTypesLoading || Boolean(unitTypesError)} onClick={() => void submitTypeMove()}>Move selected units</Button></div>
      </div>
      <div className="space-y-3"><h3 className="font-black">Bulk update</h3><select aria-label="Bulk update action" value={jobAction} onChange={(event) => setJobAction(event.target.value as JobAction)} className="w-full rounded-lg border border-outline-variant/20 px-3 py-2 text-sm">{[['availability', 'Set availability'], ['field_edit', 'Edit selected field'], ['price_adjustment', 'Adjust asking price'], ['publish', 'Publish ready units'], ['unpublish', 'Unpublish'], ['archive', 'Archive']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><p className="text-xs text-secondary">The listing update reminder is unavailable right now. You can continue with other changes.</p>
        {jobAction === 'availability' ? <select aria-label="Target availability" value={availability} onChange={(event) => setAvailability(event.target.value)} className="w-full rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" disabled={!targetAvailabilityOptions.length}><option value="">Choose target availability</option>{availability && !targetAvailabilityOptions.some((option) => option.value === availability) ? <option value={availability}>Unavailable option: {availability}</option> : null}{targetAvailabilityOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : null}
        {jobAction === 'price_adjustment' ? <div className="flex flex-wrap gap-2"><select aria-label="Price adjustment mode" value={adjustmentMode} onChange={(event) => setAdjustmentMode(event.target.value as typeof adjustmentMode)} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm"><option value="amount">Amount</option><option value="percentage">Percentage</option></select><select aria-label="Price adjustment direction" value={adjustmentDirection} onChange={(event) => setAdjustmentDirection(event.target.value as typeof adjustmentDirection)} className="rounded-lg border border-outline-variant/20 px-3 py-2 text-sm"><option value="increase">Increase</option><option value="decrease">Decrease</option></select><input aria-label="Price adjustment value" type="number" min={0} value={adjustmentValue} onChange={(event) => setAdjustmentValue(event.target.value)} className="min-w-[100px] flex-1 rounded-lg border border-outline-variant/20 px-3 py-2 text-sm" /></div> : null}
        {jobAction === 'archive' ? <p className="text-xs font-semibold text-amber-800">Archive retains history and may be rejected for sold or transaction-linked units.</p> : null}
        {hasActiveJob ? <p role="status" className="text-xs text-secondary">Updates are already in progress. Wait for them to finish before starting another set.</p> : null}
        <Button type="button" disabled={!rows.length || working || conflict || hasActiveJob} onClick={() => void submitJob()}>Start selected updates</Button>
      </div>
    </div>
    {actionError || (!undoStepUp.challenge && undoStepUp.error) ? <p role="alert" className="mt-4 rounded-lg bg-error-container p-3 text-sm text-on-error-container">{actionError ?? undoStepUp.error}</p> : null}
    {conflict ? <div role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Some project or unit details changed while you were editing. Your selections and entries are saved here. <button type="button" className="font-bold underline" onClick={async () => { const latest = await execute(); if (latest) setConflict(false); }}>Load the latest details</button></div> : null}
    {lastOperation ? <div className="mt-5 rounded-lg bg-surface-container-low p-4 text-sm"><h3 className="font-bold">Unit changes · {statusLabel(lastOperation.state)}</h3><p>{lastOperation.rowCount} units updated.</p>{lastOperation.undoExpiresAt ? <p className="mt-1 text-xs text-secondary">Time to restore ends {new Date(lastOperation.undoExpiresAt).toLocaleString()}.</p> : null}{lastOperation.undoAvailable ? <Button type="button" variant="secondary" disabled={working || (Boolean(lastOperation.undoExpiresAt) && (!Number.isFinite(Date.parse(lastOperation.undoExpiresAt!)) || Date.parse(lastOperation.undoExpiresAt!) <= undoClock))} onClick={() => void beginUndo(lastOperation.id, lastOperation.undoExpiresAt)}>{lastOperation.undoExpiresAt && Number.isFinite(Date.parse(lastOperation.undoExpiresAt)) && Date.parse(lastOperation.undoExpiresAt) <= undoClock ? 'The time to restore has passed' : 'Restore this change'}</Button> : null}{lastOperation.undoAvailable && !lastOperation.undoExpiresAt ? <p className="mt-1 text-xs text-secondary">You can try to undo this change. We will check whether you can restore it when you continue.</p> : null}</div> : null}
    {job ? <div className="mt-5 rounded-lg bg-surface-container-low p-4 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Updates · {statusLabel(job.state)}</h3><div className="flex gap-2"><Button type="button" variant="secondary" disabled={working} onClick={() => void refreshJob()}>Refresh progress</Button><Button type="button" variant="ghost" disabled={working} onClick={dismissJob}>Close progress details</Button>{!terminalJobStates.has(job.state) ? <Button type="button" variant="secondary" disabled={working} onClick={() => setCancelJobReview(true)}>Stop remaining updates</Button> : null}</div></div><p className="mt-2 text-xs text-secondary">{job.progress.completed} completed · {job.progress.failed} failed · {job.progress.cancelled} cancelled · {job.progress.remaining} remaining</p><p className="mt-1 text-[11px] text-secondary">Created {new Date(job.createdAt).toLocaleString()}{job.startedAt ? ` · Started ${new Date(job.startedAt).toLocaleString()}` : ''}{job.completedAt ? ` · Finished ${new Date(job.completedAt).toLocaleString()}` : ''}</p>{job.state === 'queued' ? <p role="status" className="mt-2 text-xs text-secondary">These updates are waiting to start.</p> : null}{jobPollingPaused && !terminalJobStates.has(job.state) ? <p role="status" className="mt-2 text-xs text-amber-800">Automatic progress updates have stopped. Refresh to check again.</p> : null}{job.state === 'partially_completed' ? <p className="mt-2 text-xs font-semibold text-amber-800">Some units were updated and others were not. Review each unit before trying again.</p> : null}<div className="mt-3 space-y-2">{job.rows.map((row) => <div key={`${row.index}:${row.unitId}`} className="rounded bg-white p-2 text-xs"><span className="font-bold">Unit · {statusLabel(row.state)}</span>{row.error ? <span className="ml-2 text-error">{plainLanguageText(row.error.message)}</span> : null}{row.operationId && row.undoAvailable ? <><span className="ml-2 text-secondary">{row.undoExpiresAt ? `Restore until ${new Date(row.undoExpiresAt).toLocaleString()}` : 'You may be able to restore this change'}</span><button type="button" disabled={working || undoStepUp.busy || (Boolean(row.undoExpiresAt) && Date.parse(row.undoExpiresAt!) <= undoClock)} className="ml-2 font-bold text-primary underline" onClick={() => void checkJobRowUndo(row.operationId!, row.unitId)}>Review and restore</button></> : null}</div>)}</div>{job.rows.some((row) => row.state === 'failed') ? <Button type="button" variant="secondary" className="mt-3" disabled={working || conflict} onClick={selectVisibleFailedJobRows}>Select units needing attention on this page</Button> : null}</div> : null}
    {cancelJobReview && job ? <ModalPortal><div className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-labelledby="grid-cancel-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"><h3 id="grid-cancel-title" className="text-xl font-black">Stop remaining updates?</h3><p className="mt-3 text-sm text-secondary">Units already updated: {job.progress.completed}. Stopping will not undo those changes.</p><div className="mt-5 flex justify-end gap-2"><Button type="button" variant="secondary" disabled={working} onClick={() => setCancelJobReview(false)}>Keep updates running</Button><Button type="button" loading={working} loadingLabel="Requesting..." disabled={working} onClick={() => void cancelJob()}>Stop remaining updates</Button></div></section></div></ModalPortal> : null}
    {review ? <ModalPortal><div className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-labelledby="grid-review-title" className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl"><p className="text-xs font-bold uppercase tracking-widest text-secondary">Review your changes</p><h3 id="grid-review-title" className="mt-2 text-xl font-black">{review.kind === 'job' ? 'Start these updates?' : 'Apply these unit changes?'}</h3><p className="mt-3 text-sm text-secondary">{review.rowCount} selected unit(s)</p><ul aria-label="Selected units" className="mt-2 max-h-32 overflow-y-auto rounded-lg bg-surface-container-low p-3 text-xs">{review.targets.map((target) => <li key={target.id}>{target.label}</li>)}</ul><p className="mt-2 break-words rounded-lg bg-surface-container-low p-3 text-sm">{review.summary}</p><p className="mt-3 text-xs text-secondary">These changes use the details currently shown. If anything has changed, refresh and review the latest details before submitting.</p><div className="mt-5 flex justify-end gap-2"><Button type="button" variant="secondary" disabled={working} onClick={() => setReview(null)}>Keep editing</Button><Button type="button" loading={working} loadingLabel="Submitting..." disabled={working || conflict} onClick={() => void confirmReview()}>{review.kind === 'job' ? 'Start updates' : 'Apply changes'}</Button></div></section></div></ModalPortal> : null}
    <StepUpDialog challenge={undoStepUp.challenge} busy={working || undoStepUp.busy} error={undoStepUp.error} onCancel={undoStepUp.cancel} onSubmit={completeUndo} />
  </section>;
};

export default UnitGridPanel;
