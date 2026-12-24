import { useMemo, useState } from 'react';
import { useCanonicalFieldDictionary } from '../../hooks/useCanonicalFieldDictionary';
import {
  canonicalMutationAllowed,
  reconcileCanonicalFieldRegistry,
  runtimeCanonicalField,
  type CanonicalMutationDraft,
} from '../../utils/canonicalFieldRegistry';
import type { CanonicalMutationOperation, CanonicalMutationTarget } from '../../services/canonicalFieldService';
import { groupedFieldVocabularyOptions } from '../../utils/propertyVocabulary';

const fieldInput = 'w-full rounded-lg border border-outline-variant/20 px-3 py-2 text-sm';

export interface CanonicalFieldMutationView {
  sourceLevel?: string;
  state?: string;
}

interface CanonicalFieldMutationsEditorProps {
  target: CanonicalMutationTarget;
  title?: string;
  value: CanonicalMutationDraft[];
  onChange: (value: CanonicalMutationDraft[]) => void;
  canonicalFields?: Record<string, unknown>;
  effectiveFields?: Record<string, unknown>;
  fieldSources?: Record<string, CanonicalFieldMutationView>;
  exclude?: string[];
  include?: string[];
  createMode?: boolean;
  allowedOperations?: CanonicalMutationOperation[];
}

const formatStoredValue = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (value === undefined) return '';
  return JSON.stringify(value, null, 2);
};

const operationOptions: Array<[CanonicalMutationOperation, string]> = [
  ['set', 'Set a value'],
  ['set_null', 'Leave this detail blank'],
  ['unset', 'Clear saved value'],
  ['reset_to_inherit', 'Use the project or unit-type value'],
];

const sourceDescription = (source?: CanonicalFieldMutationView): string => {
  if (!source) return 'Where this value comes from is unavailable';
  const level = source.sourceLevel === 'project'
    ? 'project'
    : source.sourceLevel === 'unit_type' || source.sourceLevel === 'unitType'
      ? 'unit type'
      : source.sourceLevel === 'property' || source.sourceLevel === 'unit'
        ? 'this unit'
        : null;
  if (!level) return 'Where this value comes from is unavailable';
  if (source.state === 'inherited') return `From the ${level}`;
  if (source.state === 'explicit' || source.state === 'overridden' || source.state === 'override') return `Set on the ${level}`;
  return `From the ${level}`;
};

const CanonicalFieldMutationsEditor = ({
  target,
  title = 'Additional details',
  value,
  onChange,
  canonicalFields,
  effectiveFields,
  fieldSources,
  exclude = [],
  include,
  createMode = false,
  allowedOperations,
}: CanonicalFieldMutationsEditorProps) => {
  const { dictionary, loading, error, refresh } = useCanonicalFieldDictionary();
  const registry = useMemo(() => dictionary ? reconcileCanonicalFieldRegistry(dictionary) : [], [dictionary]);
  const excluded = useMemo(() => new Set(exclude), [exclude]);
  const candidates = useMemo(() => registry.filter((field) => {
    if ((include && !include.includes(field.key)) || excluded.has(field.key) || !field.runtime || field.runtime.readOnly || field.runtime.systemOwned || field.runtime.transitionManaged) return false;
    const available = operationOptions.filter(([operation]) => !allowedOperations || allowedOperations.includes(operation));
    return createMode
      ? canonicalMutationAllowed(field, target, 'set')
      : available.some(([operation]) => canonicalMutationAllowed(field, target, operation));
  }), [allowedOperations, createMode, excluded, include, registry, target]);
  const [selectedKey, setSelectedKey] = useState('');
  const addField = () => {
    if (!selectedKey || value.some((item) => item.field === selectedKey)) return;
    const raw = Object.prototype.hasOwnProperty.call(canonicalFields ?? {}, selectedKey)
      ? formatStoredValue(canonicalFields?.[selectedKey])
      : '';
    onChange([...value, { field: selectedKey, operation: 'set', rawValue: raw }]);
    setSelectedKey('');
  };

  const changeDraft = (key: string, change: Partial<CanonicalMutationDraft>) => {
    onChange(value.map((item) => item.field === key ? { ...item, ...change } : item));
  };

  return <details className="rounded-xl border border-outline-variant/20 bg-white p-4">
    <summary className="cursor-pointer text-sm font-bold">{title}</summary>
    <p className="mt-2 text-xs text-secondary">Choose extra details to add. Some details are managed automatically and cannot be changed here.</p>
    {loading ? <p className="mt-3 text-sm text-secondary">Loading available details…</p> : null}
    {error ? <div role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Extra details are unavailable right now. Please try again. <button type="button" className="font-bold underline" onClick={refresh}>Try again</button></div> : null}
    {dictionary && !candidates.length ? <p className="mt-3 text-sm text-secondary">No extra details can be changed here.</p> : null}
    {dictionary && candidates.length ? <div className="mt-3 flex flex-col gap-2 sm:flex-row">
      <select aria-label="Additional detail" className={fieldInput} value={selectedKey} onChange={(event) => setSelectedKey(event.target.value)}>
        <option value="">Choose a property detail</option>
        {candidates.filter((field) => !value.some((item) => item.field === field.key)).map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
      </select>
      <button type="button" className="rounded-lg bg-surface-container px-4 py-2 text-sm font-bold" disabled={!selectedKey} onClick={addField}>Add detail</button>
    </div> : null}
    {value.length ? <div className="mt-4 space-y-3">{value.map((draft) => {
      const definition = runtimeCanonicalField(registry, draft.field);
      const runtime = definition?.runtime;
      if (!definition || !runtime) return null;
      const operations = createMode ? operationOptions.filter(([operation]) => operation === 'set') : operationOptions.filter(([operation]) => (!allowedOperations || allowedOperations.includes(operation)) && canonicalMutationAllowed(definition, target, operation));
      const source = fieldSources?.[draft.field];
      const hasExplicit = Object.prototype.hasOwnProperty.call(canonicalFields ?? {}, draft.field);
      const effective = effectiveFields?.[draft.field];
      const selectedMultiValues = (): string[] => {
        try {
          const parsed: unknown = JSON.parse(draft.rawValue || '[]');
          return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
        } catch { return []; }
      };
      const vocabularyGroups = groupedFieldVocabularyOptions(dictionary, runtime);
      return <div key={draft.field} className="rounded-lg border border-outline-variant/20 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-bold">{definition.label}</p>
          <p className="mt-1 text-xs text-secondary">{hasExplicit ? `Saved value: ${formatStoredValue(canonicalFields?.[draft.field])}` : 'No value is saved.'}{effective !== undefined ? ` · Value currently used: ${formatStoredValue(effective)}` : ' · Current value is not available.'}{` · ${sourceDescription(source)}`}</p>
          {runtime.readOnly || runtime.systemOwned ? <p className="text-xs text-amber-800">This detail is managed automatically and cannot be changed here.</p> : null}
        </div><button type="button" aria-label={`Remove ${definition.label} edit`} className="text-sm font-bold text-error underline" onClick={() => onChange(value.filter((item) => item.field !== draft.field))}>Remove</button></div>
        {createMode ? <p className="mt-2 text-xs text-secondary">Enter a value for this new item.</p> : <select aria-label={`How to change ${definition.label}`} className={`${fieldInput} mt-2`} value={draft.operation} onChange={(event) => changeDraft(draft.field, { operation: event.target.value as CanonicalMutationOperation })}>{operations.map(([operation, label]) => <option key={operation} value={operation}>{label}</option>)}</select>}
        {draft.operation === 'set' ? <div className="mt-2">{definition.kind === 'boolean' ? <select aria-label={`${definition.label} value`} className={fieldInput} value={draft.rawValue} onChange={(event) => changeDraft(draft.field, { rawValue: event.target.value })}><option value="">Choose Yes or No</option><option value="true">Yes</option><option value="false">No</option></select>
          : definition.kind === 'enum' && /milestone/i.test(definition.key) && vocabularyGroups.length ? <select aria-label={`${definition.label} value`} className={fieldInput} value={draft.rawValue} onChange={(event) => changeDraft(draft.field, { rawValue: event.target.value })}><option value="">Choose a value</option>{draft.rawValue && !vocabularyGroups.some((group) => group.values.some((option) => option.value === draft.rawValue)) ? <option value={draft.rawValue}>Unavailable option: {draft.rawValue}</option> : null}{vocabularyGroups.map((group) => <optgroup key={group.label} label={group.label}>{group.values.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>)}</select>
            : definition.kind === 'enum' && definition.options?.length ? <select aria-label={`${definition.label} value`} className={fieldInput} value={draft.rawValue} onChange={(event) => changeDraft(draft.field, { rawValue: event.target.value })}><option value="">Choose a value</option>{definition.options.map((option) => <option key={option} value={option}>{definition.optionLabels?.[option] ?? option}</option>)}</select>
            : definition.kind === 'multi_enum' && definition.options?.length ? <div aria-label={`${definition.label} values`} className="max-h-72 space-y-3 overflow-auto rounded-lg border border-outline-variant/20 p-3">{vocabularyGroups.map((group) => <fieldset key={group.label}><legend className="mb-1 text-xs font-bold text-secondary">{group.label}</legend><div className="space-y-1">{group.values.map((option) => <label key={option.value} className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={selectedMultiValues().includes(option.value)} onChange={(event) => {
                const current = selectedMultiValues();
                const next = event.target.checked ? [...current, option.value] : current.filter((item) => item !== option.value);
                changeDraft(draft.field, { rawValue: JSON.stringify(next) });
              }} />{option.label}{'priority' in option && option.priority ? <span className="text-xs text-secondary">Priority</span> : null}</label>)}</div></fieldset>)}</div>
              : runtime.dataType === 'milestone_target_list' ? <div aria-label={`${definition.label} entries`} className="space-y-3 rounded-lg border border-outline-variant/20 p-3">
                {(() => {
                  let rows: Array<{ milestone: string; targetMonth: string; originalTargetMonth?: string }> = [];
                  try { const parsed: unknown = JSON.parse(draft.rawValue || '[]'); if (Array.isArray(parsed)) rows = parsed.filter((item): item is { milestone: string; targetMonth: string; originalTargetMonth?: string } => Boolean(item && typeof item === 'object' && typeof (item as { milestone?: unknown }).milestone === 'string' && typeof (item as { targetMonth?: unknown }).targetMonth === 'string')); } catch { /* Serializer reports malformed values. */ }
                  const updateRows = (next: typeof rows) => changeDraft(draft.field, { rawValue: JSON.stringify(next) });
                  return <>
                    {rows.map((row, index) => <fieldset key={`${row.milestone}-${index}`} className="grid gap-2 rounded-lg bg-surface-container-low p-3 sm:grid-cols-3"><legend className="text-xs font-bold">Milestone {index + 1}</legend>
                      <label className="text-xs font-semibold">Milestone<select aria-label={`Milestone ${index + 1}`} className={fieldInput} value={row.milestone} onChange={(event) => updateRows(rows.map((item, rowIndex) => rowIndex === index ? { ...item, milestone: event.target.value } : item))}><option value="">Choose milestone</option>{vocabularyGroups.map((group) => <optgroup key={group.label} label={group.label}>{group.values.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>)}</select></label>
                      <label className="text-xs font-semibold">Target handover month<input aria-label={`Target handover month ${index + 1}`} type="month" className={fieldInput} value={row.targetMonth} onChange={(event) => updateRows(rows.map((item, rowIndex) => rowIndex === index ? { ...item, targetMonth: event.target.value } : item))} /></label>
                      <div className="flex items-end gap-2"><label className="flex-1 text-xs font-semibold">Original target month <span className="font-normal">(optional)</span><input aria-label={`Original target month ${index + 1}`} type="month" className={fieldInput} value={row.originalTargetMonth ?? ''} onChange={(event) => updateRows(rows.map((item, rowIndex) => rowIndex === index ? { ...item, ...(event.target.value ? { originalTargetMonth: event.target.value } : { originalTargetMonth: undefined }) } : item))} /></label><button type="button" className="rounded-lg px-2 py-2 text-sm font-bold text-error underline" onClick={() => updateRows(rows.filter((_, rowIndex) => rowIndex !== index))}>Remove</button></div>
                    </fieldset>)}
                    <button type="button" className="rounded-lg bg-surface-container px-3 py-2 text-xs font-bold" onClick={() => updateRows([...rows, { milestone: '', targetMonth: '' }])}>Add milestone</button>
                  </>;
                })()}
              </div>
              : definition.kind === 'multi_enum' ? <p role="status" className="text-xs text-amber-800">No current options are available, so this field cannot be changed right now.</p>
                : definition.kind === 'json' || definition.kind === 'coordinates' ? <textarea aria-label={`${definition.label} value`} className={fieldInput} rows={4} value={draft.rawValue} onChange={(event) => changeDraft(draft.field, { rawValue: event.target.value })} placeholder="Enter the value" />
                : <input aria-label={`${definition.label} value`} className={fieldInput} type={definition.kind === 'integer' || definition.kind === 'decimal' ? 'number' : definition.kind === 'date' ? 'date' : definition.kind === 'month' ? 'month' : 'text'} min={definition.min} max={definition.max} step={definition.kind === 'integer' ? 1 : 'any'} value={draft.rawValue} onChange={(event) => changeDraft(draft.field, { rawValue: event.target.value })} placeholder={definition.unit ? `Value (${definition.unit})` : 'Enter a value'} />}
        </div> : null}
      </div>;
    })}</div> : null}
  </details>;
};

export default CanonicalFieldMutationsEditor;
