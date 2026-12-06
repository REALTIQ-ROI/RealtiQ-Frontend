import { describe, expect, it } from 'vitest';
import {
  hasCompleteApprovedGazetteerStateList,
  validateTitleVerificationStateBands,
  type ApprovedGazetteerStateList,
} from './titleVerificationStateBands';

const stateList = (): ApprovedGazetteerStateList => ({
  approved: true,
  revision: 7,
  states: Array.from({ length: 37 }, (_, index) => ({
    stateId: (index + 1).toString(16).padStart(24, '0'),
    name: `Example test location ${index + 1}`,
  })),
});

interface StateBandTestRow {
  stateId: string;
  band: number;
  registrySearchCostMinor: number;
  registrySearchReference: string;
  travelCostMode: 'none' | 'flat' | 'at_cost';
  travelCostMinor: number | null;
  travelCostReference: string | null;
  registryRecipientSubAccountCode?: string;
  travelRecipientSubAccountCode?: string;
}

const policyValue = (directory: ApprovedGazetteerStateList): { gazetteerRevision: number; effectiveFrom: string; states: StateBandTestRow[] } => ({
  gazetteerRevision: directory.revision,
  effectiveFrom: '2026-12-01T00:00:00.000Z',
  states: directory.states.map(({ stateId }) => ({
    stateId,
    band: 1,
    registrySearchCostMinor: 25000,
    registrySearchReference: 'test registry reference',
    travelCostMode: 'none',
    travelCostMinor: null,
    travelCostReference: null,
  })),
});

describe('title verification state-band gazetteer validation', () => {
  it('blocks when the complete approved state list is unavailable', () => {
    expect(hasCompleteApprovedGazetteerStateList(null)).toBe(false);
    expect(validateTitleVerificationStateBands({}, null)).toContain(
      'The complete approved state list and its active revision are unavailable. Refresh after the state directory is ready.',
    );
  });

  it('requires valid current 24-character IDs and rejects stale revisions or IDs', () => {
    const directory = stateList();
    expect(hasCompleteApprovedGazetteerStateList({ ...directory, states: directory.states.map((state, index) => index === 0 ? { ...state, stateId: 'invalid-id' } : state) })).toBe(false);

    const staleRevisionValue = { ...policyValue(directory), gazetteerRevision: directory.revision - 1 };
    expect(validateTitleVerificationStateBands(staleRevisionValue, directory).join(' ')).toContain('state list has changed');

    const staleIdValue = policyValue(directory);
    staleIdValue.states[0].stateId = 'ffffffffffffffffffffffff';
    expect(validateTitleVerificationStateBands(staleIdValue, directory).join(' ')).toContain('not in the current approved state list');
  });

  it('accepts exactly 37 unique states from the active revision', () => {
    const directory = stateList();
    expect(directory.states).toHaveLength(37);
    expect(new Set(directory.states.map((state) => state.stateId)).size).toBe(37);
    expect(validateTitleVerificationStateBands(policyValue(directory), directory)).toEqual([]);

    const duplicateValue = policyValue(directory);
    duplicateValue.states[36].stateId = duplicateValue.states[0].stateId;
    expect(validateTitleVerificationStateBands(duplicateValue, directory).join(' ')).toContain('every state only once');
  });

  it('requires whole-naira travel amounts and enforces each travel mode', () => {
    const directory = stateList();
    const flatValue = policyValue(directory);
    flatValue.states[0].travelCostMode = 'flat';
    flatValue.states[0].travelCostMinor = 10001;
    flatValue.states[0].travelCostReference = 'approved trip quote';
    expect(validateTitleVerificationStateBands(flatValue, directory).join(' ')).toContain('flat travel cost must be a whole naira amount');

    flatValue.states[0].travelCostMinor = 10000;
    expect(validateTitleVerificationStateBands(flatValue, directory)).toEqual([]);

    const atCostValue = policyValue(directory);
    atCostValue.states[0].travelCostMode = 'at_cost';
    atCostValue.states[0].travelCostMinor = null;
    atCostValue.states[0].travelCostReference = 'approved quote required before payment';
    expect(validateTitleVerificationStateBands(atCostValue, directory)).toEqual([]);

    const noneWithValue = policyValue(directory);
    noneWithValue.states[0].travelCostMinor = 10000;
    expect(validateTitleVerificationStateBands(noneWithValue, directory).join(' ')).toContain('no travel cost only with an empty amount and reference');

    const atCostWithFixedAmount = policyValue(directory);
    atCostWithFixedAmount.states[0].travelCostMode = 'at_cost';
    atCostWithFixedAmount.states[0].travelCostMinor = 10000;
    atCostWithFixedAmount.states[0].travelCostReference = 'actual amount not known yet';
    expect(validateTitleVerificationStateBands(atCostWithFixedAmount, directory).join(' ')).toContain('at-cost travel must not include a fixed amount');
  });

  it('accepts only approved-format Monnify subaccount codes when a recipient is supplied', () => {
    const directory = stateList();
    const valid = policyValue(directory);
    valid.states[0].registryRecipientSubAccountCode = 'Sub_Account-4';
    expect(validateTitleVerificationStateBands(valid, directory)).toEqual([]);

    const invalid = policyValue(directory);
    invalid.states[0].travelRecipientSubAccountCode = 'bank account 123';
    expect(validateTitleVerificationStateBands(invalid, directory).join(' ')).toContain('valid travel Monnify subaccount code');
  });
});
