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
  const [sourceStateId, setSourceStateId] = useState('');
  const [selectedTargets, setSelectedTargets] = useState<Set<string>>(() => new Set());
  const orderedRows = useMemo(() => states.map((state, index) => ({
    state,
    index,
    row: rows.find((candidate) => String(candidate.stateId ?? '').toLowerCase() === state.stateId.toLowerCase()) ?? rows[index] ?? {},
  })), [rows, states]);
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
    if (!selectedSource || !targets.length) return;
    const copiedFields = [
      'band', 'registrySearchCostMinor', 'registrySearchReference', 'travelCostMode',
      'travelCostMinor', 'travelCostReference', 'registryRecipientSubAccountCode', 'travelRecipientSubAccountCode',
    ];
    for (const target of targets) {
      for (const key of copiedFields) onChange(target.index, key, selectedSource.row[key] ?? '');
    }
  };

  const rowComplete = (row: PolicyRow) => {
    const hasRegistryValues = Boolean(textValue(row.band) && textValue(row.registrySearchCostMinor) && textValue(row.registrySearchReference).trim());
    if (!hasRegistryValues || !hasOptionalCode(row.registryRecipientSubAccountCode) || !hasOptionalCode(row.travelRecipientSubAccountCode)) return false;
    if (row.travelCostMode === 'none') return row.travelCostMinor === POLICY_NULL_SENTINEL && row.travelCostReference === POLICY_NULL_SENTINEL;
    if (row.travelCostMode === 'flat') return Boolean(textValue(row.travelCostMinor) && textValue(row.travelCostReference).trim());
    if (row.travelCostMode === 'at_cost') return Boolean(textValue(row.travelCostReference).trim());
    return false;
  };

  return <section className="space-y-4" aria-label="State pricing table">
    <div className="rounded-lg border border-outline-variant/15 bg-surface-container-low p-3">
      <h4 className="font-bold">Copy entered values to other states</h4>
      <p className="mt-1 text-xs leading-5 text-secondary">Choose a state whose values you entered, select the states that should use those same values, then copy. State names and IDs stay tied to the approved location list.</p>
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

    <div className="overflow-x-auto rounded-lg border border-outline-variant/20">
      <table className="min-w-[1120px] w-full text-left text-xs">
        <caption className="sr-only">All 37 state and FCT title-verification values. State identifiers come from the approved location list and cannot be edited here.</caption>
        <thead className="bg-surface-container-low"><tr>
          <th scope="col" className="p-2">Copy</th><th scope="col" className="p-2">State</th><th scope="col" className="p-2">Band</th><th scope="col" className="p-2">Registry search cost (₦)</th><th scope="col" className="p-2">Registry reference</th><th scope="col" className="p-2">Travel cost</th><th scope="col" className="p-2">Travel amount (₦)</th><th scope="col" className="p-2">Travel reference</th><th scope="col" className="p-2">Registry recipient code</th><th scope="col" className="p-2">Travel recipient code</th><th scope="col" className="p-2">Status</th>
        </tr></thead>
        <tbody>{orderedRows.map(({ state, index, row }) => {
          const travelMode = String(row.travelCostMode ?? '');
          const complete = rowComplete(row);
          return <tr key={state.stateId} className="border-t border-outline-variant/15 align-top">
            <td className="p-2"><input type="checkbox" aria-label={`Select ${state.name} to receive copied values`} checked={selectedTargets.has(state.stateId)} disabled={disabled} onChange={(event) => setTargetSelected(state.stateId, event.target.checked)} /></td>
            <th scope="row" className="p-2 text-sm font-semibold">{state.name}</th>
            <td className="p-2"><label className="sr-only" htmlFor={`title-band-${index}`}>{state.name} band</label><select id={`title-band-${index}`} aria-label={`${state.name} band`} className="w-40 rounded-lg border border-outline-variant/30 bg-white px-2 py-2 text-sm" value={textValue(row.band)} disabled={disabled} onChange={(event) => onChange(index, 'band', event.target.value)}><option value="">Choose</option>{policyOptions.bands.map((option) => <option key={option.value} value={String(option.value)}>{option.value} — {option.label}</option>)}</select></td>
            <td className="p-2"><label className="sr-only" htmlFor={`title-registry-cost-${index}`}>{state.name} registry search cost in whole naira</label><input id={`title-registry-cost-${index}`} aria-label={`${state.name} registry search cost in whole naira`} type="number" min="0" step="1" inputMode="numeric" className="w-36 rounded-lg border border-outline-variant/30 bg-white px-2 py-2 text-sm" placeholder="Whole naira" value={textValue(row.registrySearchCostMinor)} disabled={disabled} onChange={(event) => onChange(index, 'registrySearchCostMinor', event.target.value)} /></td>
            <td className="p-2"><label className="sr-only" htmlFor={`title-registry-reference-${index}`}>{state.name} registry reference</label><input id={`title-registry-reference-${index}`} aria-label={`${state.name} registry reference`} type="text" maxLength={300} className="w-52 rounded-lg border border-outline-variant/30 bg-white px-2 py-2 text-sm" value={textValue(row.registrySearchReference)} disabled={disabled} onChange={(event) => onChange(index, 'registrySearchReference', event.target.value)} /></td>
            <td className="p-2"><label className="sr-only" htmlFor={`title-travel-mode-${index}`}>{state.name} travel cost mode</label><select id={`title-travel-mode-${index}`} aria-label={`${state.name} travel cost mode`} className="w-48 rounded-lg border border-outline-variant/30 bg-white px-2 py-2 text-sm" value={travelMode} disabled={disabled} onChange={(event) => onChange(index, 'travelCostMode', event.target.value)}><option value="">Choose</option>{policyOptions.travelCostModes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>{travelMode === 'at_cost' ? <span className="mt-1 block max-w-48 text-[11px] leading-4 text-secondary">The quote cannot be paid until the actual travel amount is known.</span> : null}</td>
            <td className="p-2">{travelMode === 'flat' ? <><label className="sr-only" htmlFor={`title-travel-cost-${index}`}>{state.name} travel amount in whole naira</label><input id={`title-travel-cost-${index}`} aria-label={`${state.name} travel amount in whole naira`} type="number" min="0" step="1" inputMode="numeric" className="w-36 rounded-lg border border-outline-variant/30 bg-white px-2 py-2 text-sm" placeholder="Whole naira" value={textValue(row.travelCostMinor)} disabled={disabled} onChange={(event) => onChange(index, 'travelCostMinor', event.target.value)} /></> : <span className="text-secondary">{travelMode === 'at_cost' ? 'No fixed amount' : travelMode === 'none' ? 'No charge' : 'Choose a mode'}</span>}</td>
            <td className="p-2">{travelMode === 'flat' || travelMode === 'at_cost' ? <><label className="sr-only" htmlFor={`title-travel-reference-${index}`}>{state.name} travel reference</label><input id={`title-travel-reference-${index}`} aria-label={`${state.name} travel reference`} type="text" maxLength={300} className="w-52 rounded-lg border border-outline-variant/30 bg-white px-2 py-2 text-sm" value={textValue(row.travelCostReference)} disabled={disabled} onChange={(event) => onChange(index, 'travelCostReference', event.target.value)} /></> : <span className="text-secondary">Not needed</span>}</td>
            <td className="p-2"><label className="sr-only" htmlFor={`title-registry-recipient-${index}`}>{state.name} registry recipient code</label><input id={`title-registry-recipient-${index}`} aria-label={`${state.name} registry recipient code`} aria-describedby="title-band-recipient-help" type="text" maxLength={120} pattern="[A-Za-z0-9_-]{1,120}" className="w-44 rounded-lg border border-outline-variant/30 bg-white px-2 py-2 text-sm" value={textValue(row.registryRecipientSubAccountCode)} disabled={disabled} onChange={(event) => onChange(index, 'registryRecipientSubAccountCode', event.target.value)} /></td>
            <td className="p-2">{travelMode !== 'none' && travelMode ? <><label className="sr-only" htmlFor={`title-travel-recipient-${index}`}>{state.name} travel recipient code</label><input id={`title-travel-recipient-${index}`} aria-label={`${state.name} travel recipient code`} aria-describedby="title-band-recipient-help" type="text" maxLength={120} pattern="[A-Za-z0-9_-]{1,120}" className="w-44 rounded-lg border border-outline-variant/30 bg-white px-2 py-2 text-sm" value={textValue(row.travelRecipientSubAccountCode)} disabled={disabled} onChange={(event) => onChange(index, 'travelRecipientSubAccountCode', event.target.value)} /></> : <span className="text-secondary">Not needed</span>}</td>
            <td className="p-2"><span className={`inline-flex rounded-full px-2 py-1 font-semibold ${complete ? 'bg-surface-container-low text-primary' : 'bg-surface-container-low text-secondary'}`}>{complete ? 'Complete' : 'Needs values'}</span></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="sr-only" id="title-band-recipient-help">{codeHelp}</p>
  </section>;
};

export default TitleVerificationStateBandsEditor;
