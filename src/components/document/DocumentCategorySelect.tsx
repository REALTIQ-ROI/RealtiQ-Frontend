import { useId } from 'react';

const categories = [
  ['offer_letter', 'Offer letter'],
  ['inspection_report', 'Inspection report'],
  ['valuation_report', 'Valuation report'],
  ['service_agreement', 'Service agreement'],
  ['sale_agreement', 'Sale agreement'],
  ['lease_agreement', 'Lease agreement'],
  ['deed_of_assignment', 'Deed of assignment'],
  ['handover_certificate', 'Handover certificate'],
  ['verification_certificate', 'Verification certificate'],
  ['invoice', 'Invoice'],
  ['receipt', 'Receipt'],
  ['notice', 'Notice'],
  ['other', 'Other document'],
] as const;

export const documentCategoryLabel = (value: string) =>
  categories.find(([key]) => key === value)?.[1] ??
  value.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());

const DocumentCategorySelect = ({ value, onChange, compact = false }: {
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
}) => {
  const id = useId();
  return <div className="block text-sm font-semibold">
  <label htmlFor={id}>Document category</label>
  <select id={id} aria-describedby={compact ? undefined : `${id}-help`} required value={value} onChange={(event) => onChange(event.target.value)}
    className="mt-1 block w-full rounded-lg border px-3 py-2">
    <option value="">Choose a category</option>
    {value && !categories.some(([key]) => key === value) ? <option value={value}>{documentCategoryLabel(value)}</option> : null}
    {categories.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select>
  {!compact ? <span id={`${id}-help`} className="mt-1 block text-xs font-normal text-secondary">Choose what kind of document you’re creating.</span> : null}
</div>;
};

export default DocumentCategorySelect;
