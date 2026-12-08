import { useMemo, useState } from 'react';
import { POLICY_NULL_SENTINEL } from '../../services/adminPolicyForm';
import type { GazetteerStatesResponse } from '../../services/adminGazetteerService';

type PolicyRow = Record<string, unknown>;

interface Props {
  states: GazetteerStatesResponse['states'];
  rows: PolicyRow[];
  policyOptions: GazetteerStatesResponse['policyOptions'];
  disabled: boolean;
  onChange: (index: number, key: string, value: unknown) => void;
}

const textValue = (value: unknown) => typeof value === 'string' && value !== POLICY_NULL_SENTINEL ? value : '';
const hasOptionalCode = (value: unknown) => !textValue(value) || /^[A-Za-z0-9_-]{1,120}$/.test(textValue(value));
const codeHelp = 'Use the approved Monnify subaccount code. Positive pass-through charges need matching routing before a quote can be paid.';

const TitleVerificationStateBandsEditor = ({ states, rows, policyOptions, disabled, onChange }: Props) => {
  const [search, setSearch] = useState('');
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [expandedStates, setExpandedStates] = useState<Set<string>>(() => new Set(states.slice(0, 1).map((state) => state.stateId)));
  const [sourceStateId, setSourceStateId] = useState('');
  const [selectedTargets, setSelectedTargets] = useState<Set<string>>(() => new Set());
  const orderedRows = useMemo(() => states.map((state, position) => {
    const matchedIndex = rows.findIndex((candidate) => String(candidate.stateId ?? '').toLowerCase() === state.stateId.toLowerCase());
    const index = matchedIndex >= 0 ? matchedIndex : position;
    return { state, index, row: rows[index] ?? {} };
  }), [rows, states]);
  const selectedSource = orderedRows.find(({ state }) => state.stateId === sourceStateId);
  const targets = orderedRows.filter(({ state }) => selectedTargets.has(state.stateId) && state.stateId !== sourceStateId);

  const setTargetSelected = (stateId: string, selected: boolean) => {
    setSelectedTargets((current) => {
      const next = new Set(current);
      if (selected) next.add(stateId);
      else next.delete(stateId);
      return next;
    });
  };

  const copySourceValues = () => {
    if (disabled || !selectedSource || !targets.length) return;
    const copiedFields = [
      'band', 'registrySearchCostMinor', 'registrySearchReference', 'travelCostMode',
      'travelCostMinor', 'travelCostReference', 'registryRecipientSubAccountCode', 'travelRecipientSubAccountCode',
    ];
    for (const target of targets) {
      for (const key of copiedFields) onChange(target.index, key, selectedSource.row[key] ?? '');
    }
  };

  const rowComplete = (row: PolicyRow) => {
    const hasRegistryValues = Boolean(policyOptions.bands.some((option) => String(option.value) === textValue(row.band)) && /^\d+$/.test(textValue(row.registrySearchCostMinor)) && textValue(row.registrySearchReference).trim());
    if (!hasRegistryValues || !hasOptionalCode(row.registryRecipientSubAccountCode) || !hasOptionalCode(row.travelRecipientSubAccountCode)) return false;
    if (row.travelCostMode === 'none') return row.travelCostMinor === POLICY_NULL_SENTINEL && row.travelCostReference === POLICY_NULL_SENTINEL;
    if (row.travelCostMode === 'flat') return Boolean(/^\d+$/.test(textValue(row.travelCostMinor)) && textValue(row.travelCostReference).trim());
    if (row.travelCostMode === 'at_cost') return Boolean(textValue(row.travelCostReference).trim());
    return false;
  };

  const completed = orderedRows.filter(({ row }) => rowComplete(row)).length;
  const visibleRows = orderedRows.filter(({ state, row }) => state.name.toLowerCase().includes(search.trim().toLowerCase()) && (!incompleteOnly || !rowComplete(row)));

  return <section className="min-w-0 space-y-4" aria-label="State pricing table">
    <div className="rounded-xl border border-outline-variant/20 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h4 className="text-lg font-bold">State pricing</h4><p className="mt-1 text-sm text-secondary">Open a state to enter its approved costs and travel arrangements.</p></div>
        <span role="status" className="rounded-full bg-surface-container-low px-3 py-1 text-sm font-semibold">{completed} of {states.length} filled in</span>
      </div>
      <progress aria-label="States with values filled in" value={completed} max={states.length || 1} className="mt-4 h-2 w-full accent-primary" />
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-sm font-semibold">Find a state<input type="search" className="mt-1 w-full rounded-lg border border-outline-variant/30 px-3 py-2.5 font-normal" placeholder="Search by state name" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={incompleteOnly} onChange={(event) => setIncompleteOnly(event.target.checked)} />Show states needing values</label>
      </div>
    </div>
    <div className="rounded-lg border border-outline-variant/15 bg-surface-container-low p-3">
      <h4 className="font-bold">Copy entered values to other states</h4>
      <p className="mt-1 text-xs leading-5 text-secondary">Choose a source state, then tick the states to update below. Copying replaces their pricing, references and recipients, including blank values. Selections are kept when you filter the list.</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="block flex-1 text-xs font-semibold" htmlFor="title-band-copy-source">Copy values from
          <select id="title-band-copy-source" className="mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm font-normal" value={sourceStateId} disabled={disabled} onChange={(event) => setSourceStateId(event.target.value)}>
            <option value="">Choose a state</option>
            {states.map((state) => <option key={state.stateId} value={state.stateId}>{state.name}</option>)}
          </select>
        </label>
        <button type="button" className="rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm font-semibold text-primary disabled:cursor-not-allowed disabled:opacity-50" disabled={disabled || !selectedSource || !targets.length} onClick={copySourceValues}>
          Copy values to {targets.length} selected state{targets.length === 1 ? '' : 's'}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <button type="button" className="font-semibold text-primary underline disabled:opacity-50" disabled={disabled} onClick={() => setSelectedTargets(new Set(states.map((state) => state.stateId)))}>Select all states</button>
        <button type="button" className="font-semibold text-primary underline disabled:opacity-50" disabled={disabled || !selectedTargets.size} onClick={() => setSelectedTargets(new Set())}>Clear selection</button>
      </div>
    </div>

    <div className="space-y-3">
      {!visibleRows.length ? <p role="status" className="rounded-xl border p-5 text-sm text-secondary">No states match these filters. Clear the search or show all states to continue.</p> : null}
      {visibleRows.map(({ state, index, row }) => {
        const travelMode = String(row.travelCostMode ?? '');
        const complete = rowComplete(row);
        const band = policyOptions.bands.find((option) => String(option.value) === textValue(row.band));
        return <article key={state.stateId} className="min-w-0 rounded-xl border border-outline-variant/20 bg-white p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <input className="mt-1.5 h-4 w-4 shrink-0 accent-primary" type="checkbox" aria-label={`Select ${state.name} to receive copied values`} checked={selectedTargets.has(state.stateId)} disabled={disabled} onChange={(event) => setTargetSelected(state.stateId, event.target.checked)} />
            <details className="min-w-0 flex-1" open={expandedStates.has(state.stateId)} onToggle={(event) => {
              const open = event.currentTarget.open;
              setExpandedStates((current) => {
                if (current.has(state.stateId) === open) return current;
                const next = new Set(current);
                if (open) next.add(state.stateId);
                else next.delete(state.stateId);
                return next;
              });
            }}>
              <summary className="cursor-pointer rounded text-primary focus-visible:outline focus-visible:outline-2">
                <span className="ml-1 font-bold">{state.name}</span>
                <span className="ml-3 inline-block rounded-full bg-surface-container-low px-2.5 py-1 text-xs font-semibold text-secondary">{complete ? 'Filled in' : 'Needs values'}</span>
                <span className="mt-1 block text-sm text-secondary">{band?.label ?? 'Band not selected'} · {textValue(row.registrySearchCostMinor) ? `₦${Number(textValue(row.registrySearchCostMinor)).toLocaleString('en-NG')}` : 'Registry cost not entered'}</span>
              </summary>
              {expandedStates.has(state.stateId) ? <div className="mt-5 space-y-5 border-t border-outline-variant/15 pt-5">
                <div className="min-w-0"><label className="mb-1.5 block text-sm font-semibold" htmlFor={`title-band-${index}`}>Verification band</label><select id={`title-band-${index}`} aria-label={`${state.name} band`} className="w-full min-w-0 rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" value={textValue(row.band)} disabled={disabled} onChange={(event) => onChange(index, 'band', event.target.value)}><option value="">Choose</option>{policyOptions.bands.map((option) => <option key={option.value} value={String(option.value)}>{option.value} — {option.label}</option>)}</select></div>
                <fieldset className="min-w-0 rounded-lg bg-surface-container-low p-4"><legend className="px-1 text-sm font-bold">Registry search</legend><div className="grid gap-4 md:grid-cols-2">
                <div className="min-w-0"><label className="mb-1.5 block text-sm font-semibold" htmlFor={`title-registry-cost-${index}`}>Registry search cost (₦)</label><input id={`title-registry-cost-${index}`} aria-label={`${state.name} registry search cost in whole naira`} type="number" min="0" step="1" inputMode="numeric" className="w-full min-w-0 rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" placeholder="Whole naira" value={textValue(row.registrySearchCostMinor)} disabled={disabled} onChange={(event) => onChange(index, 'registrySearchCostMinor', event.target.value)} /></div><div className="min-w-0"><label className="mb-1.5 block text-sm font-semibold" htmlFor={`title-registry-reference-${index}`}>Approved registry reference</label><input id={`title-registry-reference-${index}`} aria-label={`${state.name} registry reference`} type="text" maxLength={300} className="w-full min-w-0 rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" value={textValue(row.registrySearchReference)} disabled={disabled} onChange={(event) => onChange(index, 'registrySearchReference', event.target.value)} /></div>
                </div><p className="mt-2 text-xs text-secondary">Enter the cost in whole naira and the approved Finance or Legal reference.</p></fieldset>
                <fieldset className="min-w-0 rounded-lg bg-surface-container-low p-4"><legend className="px-1 text-sm font-bold">Travel arrangements</legend>
                <div className="min-w-0"><label className="mb-1.5 block text-sm font-semibold" htmlFor={`title-travel-mode-${index}`}>Travel charge</label><select id={`title-travel-mode-${index}`} aria-label={`${state.name} travel cost mode`} className="w-full min-w-0 rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" value={travelMode} disabled={disabled} onChange={(event) => onChange(index, 'travelCostMode', event.target.value)}><option value="">Choose</option>{policyOptions.travelCostModes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>{travelMode === 'at_cost' ? <span className="mt-1 block text-xs leading-4 text-secondary">The quote cannot be paid until the actual travel amount is known.</span> : null}</div>
                  {travelMode === 'none' ? <p className="mt-3 text-sm text-secondary">No travel amount or travel reference is needed.</p> : null}
                  {travelMode === 'flat' || travelMode === 'at_cost' ? <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="min-w-0"><label className="mb-1.5 block text-sm font-semibold" htmlFor={`title-travel-cost-${index}`}>Travel amount (₦)</label>{travelMode === 'flat' ? <><input id={`title-travel-cost-${index}`} aria-label={`${state.name} travel amount in whole naira`} type="number" min="0" step="1" inputMode="numeric" className="w-full min-w-0 rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" placeholder="Whole naira" value={textValue(row.travelCostMinor)} disabled={disabled} onChange={(event) => onChange(index, 'travelCostMinor', event.target.value)} /></> : <span className="text-secondary">{travelMode === 'at_cost' ? 'No fixed amount' : travelMode === 'none' ? 'No charge' : 'Choose a mode'}</span>}</div><div className="min-w-0"><label className="mb-1.5 block text-sm font-semibold" htmlFor={`title-travel-reference-${index}`}>Approved travel reference</label>{travelMode === 'flat' || travelMode === 'at_cost' ? <><input id={`title-travel-reference-${index}`} aria-label={`${state.name} travel reference`} type="text" maxLength={300} className="w-full min-w-0 rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" value={textValue(row.travelCostReference)} disabled={disabled} onChange={(event) => onChange(index, 'travelCostReference', event.target.value)} /></> : <span className="text-secondary">Not needed</span>}</div>
                  </div> : null}
                </fieldset>
                <fieldset className="min-w-0"><legend className="text-sm font-bold">Payment recipients</legend>
                  <p className="my-3 text-xs leading-5 text-secondary">Use codes from the approved Monnify payment setup. These are optional when saving, but charges cannot be paid without the matching recipient.</p>
                  <div className="grid gap-4 md:grid-cols-2">
                <div className="min-w-0"><label className="mb-1.5 block text-sm font-semibold" htmlFor={`title-registry-recipient-${index}`}>Registry recipient code (optional)</label><input id={`title-registry-recipient-${index}`} aria-label={`${state.name} registry recipient code`} aria-describedby="title-band-recipient-help" type="text" maxLength={120} pattern="[A-Za-z0-9_-]{1,120}" className="w-full min-w-0 rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" value={textValue(row.registryRecipientSubAccountCode)} disabled={disabled} onChange={(event) => onChange(index, 'registryRecipientSubAccountCode', event.target.value)} /></div>
                  {travelMode && travelMode !== 'none' ? <div className="min-w-0"><label className="mb-1.5 block text-sm font-semibold" htmlFor={`title-travel-recipient-${index}`}>Travel recipient code (optional)</label>{travelMode !== 'none' && travelMode ? <><input id={`title-travel-recipient-${index}`} aria-label={`${state.name} travel recipient code`} aria-describedby="title-band-recipient-help" type="text" maxLength={120} pattern="[A-Za-z0-9_-]{1,120}" className="w-full min-w-0 rounded-lg border border-outline-variant/30 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" value={textValue(row.travelRecipientSubAccountCode)} disabled={disabled} onChange={(event) => onChange(index, 'travelRecipientSubAccountCode', event.target.value)} /></> : <span className="text-secondary">Not needed</span>}</div> : null}
                  </div>
                </fieldset>
              </div> : null}
            </details>
          </div>
        </article>;
      })}
    </div>
    <p className="text-xs text-secondary">Showing {visibleRows.length} of {states.length} states. All states are included when you submit, even when hidden by a filter. Filled-in status does not mean the policy is approved.</p>
    <p className="sr-only" id="title-band-recipient-help">{codeHelp}</p>
  </section>;
};

export default TitleVerificationStateBandsEditor;
