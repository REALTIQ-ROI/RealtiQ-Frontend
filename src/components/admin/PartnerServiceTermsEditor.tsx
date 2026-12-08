import { useMemo, useState } from 'react';
import { POLICY_NULL_SENTINEL } from '../../services/adminPolicyForm';
import {
  PARTNER_KIND_LABELS,
  PARTNER_PAYMENT_TERMS,
  PARTNER_SERVICE_DEFINITIONS,
  PARTNER_SPECIALTY_LABELS,
} from '../../services/partnerServiceTermsCatalog';

type DraftRow = Record<string, unknown>;
interface Props {
  value: Record<string, unknown>;
  disabled: boolean;
  onChange: (path: Array<string | number>, value: unknown) => void;
}

const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const stringArray = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const inputClass = 'mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm disabled:bg-surface-container-low disabled:text-secondary';

const PartnerServiceTermsEditor = ({ value, disabled, onChange }: Props) => {
  const services: DraftRow[] = Array.isArray(value.services) ? value.services.filter((row): row is DraftRow => typeof row === 'object' && row !== null && !Array.isArray(row)) : [];
  const grouped = useMemo(() => {
    const groups = new Map<string, typeof PARTNER_SERVICE_DEFINITIONS[number][]>();
    for (const service of PARTNER_SERVICE_DEFINITIONS) {
      groups.set(service.kind, [...(groups.get(service.kind) ?? []), service]);
    }
    return [...groups.entries()];
  }, []);
  const firstKind = grouped[0]?.[0];
  const firstService = grouped[0]?.[1][0];
  const [openKinds, setOpenKinds] = useState<Set<string>>(() => new Set(firstKind ? [firstKind] : []));
  const [openServices, setOpenServices] = useState<Set<string>>(() => new Set(firstService ? [`${firstService.kind}:${firstService.serviceKey}`] : []));
  const readyCount = PARTNER_SERVICE_DEFINITIONS.filter((definition) => {
    const row = services.find((item) => item.kind === definition.kind && item.serviceKey === definition.serviceKey);
    if (!row || !text(row.label).trim() || !stringArray(row.specialties).length || !stringArray(row.paymentTerms).length) return false;
    const terms = stringArray(row.paymentTerms);
    const deposit = row.depositPercent;
    return terms.includes('deposit_plus_balance')
      ? typeof deposit === 'string' && deposit.trim() !== ''
      : deposit === POLICY_NULL_SENTINEL || deposit === null;
  }).length;

  const toggleValue = (index: number, field: 'specialties' | 'paymentTerms', option: string, checked: boolean) => {
    const currentRow = services[index] ?? {};
    const current = stringArray(currentRow[field]);
    const next = checked ? [...current, option] : current.filter((item) => item !== option);
    onChange(['services', index, field], next);
    if (field === 'paymentTerms') {
      if (next.includes('deposit_plus_balance') && !current.includes('deposit_plus_balance')) {
        onChange(['services', index, 'depositPercent'], '');
      } else if (!next.includes('deposit_plus_balance')) {
        onChange(['services', index, 'depositPercent'], POLICY_NULL_SENTINEL);
      }
    }
  };

  return <section aria-label="Partner service rules" className="space-y-4">
    <div className="rounded-xl border border-outline-variant/20 bg-surface-container-low p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h4 className="text-lg font-bold">Services and payment terms</h4><p className="mt-1 text-sm text-secondary">Set up every service. Each one needs a name, at least one eligible specialty and at least one payment option.</p></div>
        <span role="status" className="rounded-full bg-white px-3 py-1 text-sm font-semibold">{readyCount} of {PARTNER_SERVICE_DEFINITIONS.length} services started</span>
      </div>
      <p className="mt-3 text-sm text-secondary">Only the terms selected here will be offered for new bookings. Existing bookings keep the terms already agreed. Until a partner completes the threshold below, only payment after customer acceptance is available to them.</p>
      <p className="mt-2 text-xs text-secondary">The acceptance window below tells customers how long they have to review a submitted report. It does not approve a partner or a service.</p>
    </div>
    {grouped.map(([kind, definitions]) => {
      const kindOpen = openKinds.has(kind);
      return <section key={kind} className="rounded-xl border border-outline-variant/20 bg-white p-4 sm:p-5">
        <button type="button" className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={kindOpen} onClick={() => setOpenKinds((current) => {
          const next = new Set(current);
          if (next.has(kind)) next.delete(kind); else next.add(kind);
          return next;
        })}>
          <span><span className="block font-bold">{PARTNER_KIND_LABELS[kind] ?? 'Partner services'}</span><span className="text-xs font-normal text-secondary">{definitions.length} supported service{definitions.length === 1 ? '' : 's'}</span></span>
          <span aria-hidden="true" className="text-secondary">{kindOpen ? '−' : '+'}</span>
        </button>
        {kindOpen ? <div className="mt-4 space-y-3">
          {definitions.map((definition) => {
            const id = `${definition.kind}:${definition.serviceKey}`;
            const rowIndex = services.findIndex((item) => item.kind === definition.kind && item.serviceKey === definition.serviceKey);
            const row = rowIndex >= 0 ? services[rowIndex] : null;
            const isOpen = openServices.has(id);
            const specialties = stringArray(row?.specialties);
            const terms = stringArray(row?.paymentTerms);
            const configuredLabel = text(row?.label).trim();
            const depositValue = text(row?.depositPercent);
            return <article key={id} className="rounded-lg border border-outline-variant/20">
              <button type="button" className="flex w-full items-start justify-between gap-3 p-3 text-left" aria-expanded={isOpen} disabled={!row} onClick={() => setOpenServices((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id); else next.add(id);
                return next;
              })}>
                <span className="min-w-0"><span className="block font-semibold">{configuredLabel || definition.title}</span><span className="block text-xs text-secondary">{configuredLabel ? `Service: ${definition.title}` : 'Service label not entered'}</span></span>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${configuredLabel && specialties.length && terms.length ? 'bg-surface-container-low text-primary' : 'bg-surface-container-low text-secondary'}`}>{configuredLabel && specialties.length && terms.length ? 'Choices added' : 'Needs choices'}</span>
              </button>
              {!row ? <p role="alert" className="px-3 pb-3 text-sm text-red-700">This service is missing from the saved settings. Refresh the policy before editing.</p> : null}
              {row && isOpen ? <div className="space-y-5 border-t border-outline-variant/15 p-4">
                <label className="block text-sm font-semibold">Service name
                  <input className={inputClass} aria-label={`${definition.title} service label`} value={text(row.label)} disabled={disabled} onChange={(event) => onChange(['services', rowIndex, 'label'], event.target.value)} />
                  <span className="mt-1 block text-xs font-normal text-secondary">This is the name customers see when choosing this service.</span>
                </label>
                <fieldset>
                  <legend className="text-sm font-semibold">Who can offer this service?</legend>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {definition.specialties.map((specialty) => <label key={specialty} className="flex min-h-11 items-start gap-2 rounded-lg bg-surface-container-low p-3 text-sm">
                      <input type="checkbox" className="mt-0.5 accent-primary" aria-label={`${definition.title} specialty ${specialty}`} checked={specialties.includes(specialty)} disabled={disabled} onChange={(event) => toggleValue(rowIndex, 'specialties', specialty, event.target.checked)} />
                      <span>{PARTNER_SPECIALTY_LABELS[specialty] ?? specialty}</span>
                    </label>)}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className="text-sm font-semibold">Payment options</legend>
                  <div className="mt-2 space-y-2">
                    {PARTNER_PAYMENT_TERMS.map((term) => <label key={term.value} className="flex items-start gap-2 rounded-lg bg-surface-container-low p-3 text-sm">
                      <input type="checkbox" className="mt-0.5 accent-primary" aria-label={`${definition.title} payment term ${term.value}`} checked={terms.includes(term.value)} disabled={disabled} onChange={(event) => toggleValue(rowIndex, 'paymentTerms', term.value, event.target.checked)} />
                      <span><strong className="block">{term.label}</strong><span className="text-xs text-secondary">{term.explanation}</span></span>
                    </label>)}
                  </div>
                </fieldset>
                {terms.includes('deposit_plus_balance') ? <label className="block max-w-sm text-sm font-semibold">Deposit percentage
                  <div className="mt-1 flex items-center"><input className={`${inputClass} mt-0`} aria-label={`${definition.title} deposit percentage`} type="number" min="0.01" max="99.99" step="0.01" inputMode="decimal" value={depositValue === POLICY_NULL_SENTINEL ? '' : depositValue} disabled={disabled} onChange={(event) => onChange(['services', rowIndex, 'depositPercent'], event.target.value)} /><span className="ml-2">%</span></div>
                  <span className="mt-1 block text-xs font-normal text-secondary">Choose a percentage greater than 0 and less than 100, with up to two decimal places.</span>
                </label> : null}
              </div> : null}
            </article>;
          })}
        </div> : null}
      </section>;
    })}
  </section>;
};

export default PartnerServiceTermsEditor;
