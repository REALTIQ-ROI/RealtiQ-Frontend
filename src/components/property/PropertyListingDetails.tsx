import type { Dispatch, SetStateAction } from 'react';
import type { CanonicalFieldDictionary } from '../../services/canonicalFieldService';
import {
  canonicalMutationAllowed, type CanonicalFieldDefinition, type CanonicalMutationDraft,
} from '../../utils/canonicalFieldRegistry';
import { fieldVocabularyOptions } from '../../utils/propertyVocabulary';
import { RequiredMark } from '../ui/RequiredMark';

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type Detail = { key: string; label: string; help?: string; input?: 'number' | 'integer' | 'money' | 'charge' | 'boolean' | 'select' | 'month' | 'start' | 'text' };
type Section = { title: string; fields: Detail[] };

export const propertyDetailKeys = new Set(['unitFootprint', 'wholeBuildingFootprint', 'plotSize', 'terraceFloors', 'furnishing', 'servicedStatus', 'parkingSpaces', 'occupancy', 'architecturalStyle', 'architecturalStyleOther', 'allBedroomsEnSuite', 'reservePrice', 'negotiable', 'annualServiceCharge', 'completedBeforeHandover', 'constructionMilestone', 'projectedHandoverMonth', 'constructionStart']);

export const propertyDetailSections = (context: {
  category: string; propertyType: string; stage: string; completedBeforeHandover: boolean; bedrooms: string; hasArchitecturalStyle?: boolean;
}): Section[] => {
  const type = normalize(context.propertyType);
  const category = normalize(context.category);
  const stage = normalize(context.stage);
  const flats = category.includes('flat') || category.includes('apartment');
  const terrace = type === 'terraced house' || type === 'townhouse';
  const unfinished = stage === 'uncompleted building' || stage.includes('semi finished');
  const delivery = stage === 'off plan' || stage === 'under construction' || (unfinished && context.completedBeforeHandover);
  return [
    { title: 'Size and structure', fields: [
      { key: 'unitFootprint', label: 'Building footprint (m²)', input: 'number', help: 'Ground area occupied by the building. Internal floor area is entered separately.' },
      ...(flats || terrace ? [{ key: 'wholeBuildingFootprint', label: 'Whole-building footprint (m²)', input: 'number' as const, help: 'For attached units on a shared lot, enter the whole building’s footprint.' }] : []),
      { key: 'plotSize', label: flats ? 'Shared site area (m²)' : 'Plot size (m²)', input: 'number' },
      ...(terrace ? [{ key: 'terraceFloors', label: 'Number of floors', input: 'integer' as const }] : []),
    ] },
    { title: 'Condition and services', fields: [
      { key: 'furnishing', label: 'Furnishing', input: 'select' },
      { key: 'servicedStatus', label: 'Serviced property', input: 'select' },
      { key: 'parkingSpaces', label: 'Dedicated parking spaces', input: 'integer' },
      { key: 'occupancy', label: 'Occupancy', input: 'select' },
      { key: 'architecturalStyle', label: 'Architectural style', input: 'select' },
      ...(!context.hasArchitecturalStyle ? [{ key: 'architecturalStyleOther', label: 'Other architectural style', input: 'text' as const, help: 'Use this when the style is outside the available list.' }] : []),
      ...(Number(context.bedrooms) > 0 ? [{ key: 'allBedroomsEnSuite', label: 'Every bedroom has an en-suite', input: 'boolean' as const }] : []),
    ] },
    { title: 'Pricing and terms', fields: [
      { key: 'reservePrice', label: 'Private reserve price', input: 'money', help: 'Your minimum acceptable price, in the listing currency. Buyers cannot see it.' },
      { key: 'negotiable', label: 'Is the price negotiable?', input: 'boolean' },
      { key: 'annualServiceCharge', label: 'Annual service charge (₦)', input: 'charge' },
    ] },
    { title: 'Construction and handover', fields: [
      ...(unfinished ? [{ key: 'completedBeforeHandover', label: 'Will it be completed before handover?', input: 'boolean' as const }] : []),
      ...(delivery ? [
        { key: 'constructionMilestone', label: 'Construction milestone', input: 'select' as const },
        { key: 'projectedHandoverMonth', label: 'Projected handover', input: 'month' as const },
        { key: 'constructionStart', label: 'Construction start', input: 'start' as const },
      ] : []),
    ] },
  ];
};

const inputClass = 'w-full rounded-lg bg-surface-container-low px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary/20';

export const PropertyListingDetails = ({ sections, definitions, dictionary, initial, fallback, drafts, setDrafts, errors, reviewRequired }: {
  sections: Section[];
  definitions: readonly CanonicalFieldDefinition[];
  dictionary: CanonicalFieldDictionary | null | undefined;
  initial?: Record<string, unknown>;
  fallback?: Record<string, unknown>;
  drafts: CanonicalMutationDraft[];
  setDrafts: Dispatch<SetStateAction<CanonicalMutationDraft[]>>;
  errors: Record<string, string>;
  reviewRequired: boolean;
}) => {
  const update = (key: string, rawValue: string) => {
    setDrafts((current) => {
      const rest = current.filter((item) => item.field !== key);
      if (key === 'architecturalStyle' && rawValue) {
        const withoutOther = rest.filter((item) => item.field !== 'architecturalStyleOther');
        if ((initial?.architecturalStyleOther ?? fallback?.architecturalStyleOther) != null) withoutOther.push({ field: 'architecturalStyleOther', operation: 'unset', rawValue: '' });
        if (String(initial?.[key] ?? '') !== rawValue) withoutOther.push({ field: key, operation: 'set', rawValue });
        return withoutOther;
      }
      if (!rawValue) return (initial?.[key] ?? fallback?.[key]) != null
        ? [...rest, { field: key, operation: 'unset', rawValue: '' }] : rest;
      if (String(initial?.[key] ?? '') === rawValue) return rest;
      return [...rest, { field: key, operation: 'set', rawValue }];
    });
  };
  return <div className="space-y-5">
    {sections.map((section) => {
      const fields = section.fields.filter((field) => canonicalMutationAllowed(definitions.find((item) => item.key === field.key), 'property', 'set'));
      if (!fields.length) return null;
      return <section key={section.title} className="space-y-4 rounded-2xl border border-outline-variant/10 bg-white p-6">
        <h2 className="text-base font-black text-on-surface">{section.title}</h2>
        <div className="grid gap-5 md:grid-cols-2">{fields.map((field) => {
          const definition = definitions.find((item) => item.key === field.key)!;
          const draft = drafts.find((item) => item.field === field.key);
          const saved = initial?.[field.key] ?? fallback?.[field.key];
          const value = draft ? draft.operation === 'set' ? draft.rawValue : '' : typeof saved === 'string' || typeof saved === 'number' || typeof saved === 'boolean' ? String(saved) : '';
          const options = fieldVocabularyOptions(definition.runtime, dictionary);
          const select = field.input === 'boolean' || field.input === 'select';
          const special = field.input === 'charge' ? 'none' : field.input === 'start' ? 'Not started' : null;
          const id = 'property-detail-' + field.key;
          const required = reviewRequired && ['required_intake', 'conditional_required', 'required_conditional'].includes(definition.runtime?.requiredness ?? '');
          return <div key={field.key}>
            <label htmlFor={id} className="mb-2 block text-xs font-bold uppercase tracking-widest text-secondary">{field.label}<RequiredMark show={required} /></label>
            {select ? <select id={id} aria-required={required || undefined} aria-invalid={Boolean(errors[field.key]) || undefined} className={inputClass} value={value} onChange={(event) => update(field.key, event.target.value)}>
              <option value="">Choose an answer</option>
              {field.input === 'boolean' ? <><option value="true">Yes</option><option value="false">No</option></>
                : options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select> : <>
              {special && <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={value === special} onChange={(event) => update(field.key, event.target.checked ? special : '')} />{field.input === 'charge' ? 'No service charge' : 'Not started'}</label>}
              <input id={id} aria-required={required || undefined} aria-invalid={Boolean(errors[field.key]) || undefined} className={inputClass} type={field.input === 'month' || field.input === 'start' ? 'month' : ['number', 'integer', 'money', 'charge'].includes(field.input ?? '') ? 'number' : 'text'}
                min={definition.min ?? 0} step={field.input === 'integer' || field.input === 'money' || field.input === 'charge' ? 1 : 'any'}
                disabled={Boolean(special && value === special)} value={special && value === special ? '' : value}
                onChange={(event) => update(field.key, event.target.value)} />
            </>}
            {field.help && <p className="mt-1 text-xs text-secondary">{field.help}</p>}
            {errors[field.key] && <p role="alert" className="mt-1 text-xs text-error">{errors[field.key]}</p>}
          </div>;
        })}</div>
      </section>;
    })}
  </div>;
};
