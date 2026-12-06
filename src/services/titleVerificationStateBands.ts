export const TITLE_VERIFICATION_STATE_COUNT = 37;

export interface ApprovedGazetteerStateOption {
  stateId: string;
  name: string;
}

/** Internal validated shape for an authorized, complete state-directory response. */
export interface ApprovedGazetteerStateList {
  approved: boolean;
  revision: number;
  states: ApprovedGazetteerStateOption[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isGazetteerStateId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);

export const hasCompleteApprovedGazetteerStateList = (directory: ApprovedGazetteerStateList | null): directory is ApprovedGazetteerStateList => {
  if (!directory || directory.approved !== true || !Number.isSafeInteger(directory.revision) || directory.revision < 1 || !Array.isArray(directory.states) || directory.states.length !== TITLE_VERIFICATION_STATE_COUNT) return false;
  const ids = directory.states.map((state) => state?.stateId);
  const names = directory.states.map((state) => typeof state?.name === 'string' ? state.name.trim().toLocaleLowerCase() : '');
  if (!ids.every(isGazetteerStateId)) return false;
  return new Set(ids.map((id) => id.toLowerCase())).size === TITLE_VERIFICATION_STATE_COUNT
    && names.every(Boolean)
    && new Set(names).size === TITLE_VERIFICATION_STATE_COUNT;
};

const validNairaMinorAmount = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value % 100 === 0;

const validReference = (value: unknown) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 300;

const validSubaccountCode = (value: unknown) =>
  value === undefined || value === null || value === ''
  || (typeof value === 'string' && value.length <= 120 && /^[A-Za-z0-9_-]{1,120}$/.test(value));

/**
 * Checks state-band values against the exact current approved state list.
 * This deliberately fails closed when the authorized complete list is absent.
 */
export const validateTitleVerificationStateBands = (value: unknown, directory: ApprovedGazetteerStateList | null): string[] => {
  const errors: string[] = [];
  if (!hasCompleteApprovedGazetteerStateList(directory)) {
    errors.push('The complete approved state list and its active revision are unavailable. Refresh after the state directory is ready.');
    return errors;
  }
  if (!isRecord(value)) return ['Enter the state-band settings before saving.'];
  if (value.gazetteerRevision !== directory.revision) errors.push('The approved state list has changed. Refresh it before saving this setting.');
  const rows = Array.isArray(value.states) ? value.states.filter(isRecord) : [];
  if (rows.length !== TITLE_VERIFICATION_STATE_COUNT || !Array.isArray(value.states) || rows.length !== value.states.length) {
    errors.push('Include one entry for each of the 36 states and the FCT.');
  }

  const ids = rows.map((row) => row.stateId);
  const validIds = ids.filter(isGazetteerStateId);
  if (validIds.length !== ids.length) errors.push('Choose each state by name from the approved state list.');
  if (validIds.length === ids.length && new Set(validIds.map((id) => id.toLowerCase())).size !== validIds.length) errors.push('Choose every state only once.');
  const approvedIds = new Set(directory.states.map((state) => state.stateId.toLowerCase()));
  if (validIds.some((id) => !approvedIds.has(id.toLowerCase()))) {
    errors.push('One or more selected states are not in the current approved state list. Choose them again.');
  }
  if (validIds.length === TITLE_VERIFICATION_STATE_COUNT
    && new Set(validIds.map((id) => id.toLowerCase())).size === TITLE_VERIFICATION_STATE_COUNT
    && (validIds.length !== approvedIds.size || validIds.some((id) => !approvedIds.has(id.toLowerCase())))) {
    errors.push('The selected states do not match the current approved state list.');
  }

  rows.forEach((row, index) => {
    if (!Number.isInteger(row.band) || typeof row.band !== 'number' || row.band < 1 || row.band > 3) errors.push(`Entry ${index + 1}: choose band 1, 2, or 3.`);
    if (!validNairaMinorAmount(row.registrySearchCostMinor)) errors.push(`Entry ${index + 1}: registry cost must be a whole naira amount.`);
    if (!validReference(row.registrySearchReference)) errors.push(`Entry ${index + 1}: enter a registry reference of up to 300 characters.`);
    if (!validSubaccountCode(row.registryRecipientSubAccountCode)) errors.push(`Entry ${index + 1}: use a valid registry Monnify subaccount code (letters, numbers, hyphens, or underscores; up to 120 characters).`);
    if (!validSubaccountCode(row.travelRecipientSubAccountCode)) errors.push(`Entry ${index + 1}: use a valid travel Monnify subaccount code (letters, numbers, hyphens, or underscores; up to 120 characters).`);
    const travelReference = row.travelCostReference;
    if (row.travelCostMode === 'none') {
      if (row.travelCostMinor !== null || travelReference !== null) errors.push(`Entry ${index + 1}: choose no travel cost only with an empty amount and reference.`);
    } else if (row.travelCostMode === 'flat') {
      if (!validNairaMinorAmount(row.travelCostMinor)) errors.push(`Entry ${index + 1}: flat travel cost must be a whole naira amount.`);
      if (!validReference(travelReference)) errors.push(`Entry ${index + 1}: flat travel needs a reference of up to 300 characters.`);
    } else if (row.travelCostMode === 'at_cost') {
      if (row.travelCostMinor !== null) errors.push(`Entry ${index + 1}: at-cost travel must not include a fixed amount.`);
      if (!validReference(travelReference)) errors.push(`Entry ${index + 1}: at-cost travel needs a reference of up to 300 characters.`);
    } else {
      errors.push(`Entry ${index + 1}: choose a travel cost option.`);
    }
  });

  return [...new Set(errors)];
};
