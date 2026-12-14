import type { DataProtectionExecution, StaffDataProtectionDecision, StaffDataProtectionRequest } from '../services/dataProtectionService';

export const applicantCanWithdraw = (state: string): boolean =>
  !['queued', 'processing', 'completed', 'rejected', 'withdrawn'].includes(state);

export const applicantCanDownload = (requestType: string, execution: DataProtectionExecution | null): boolean =>
  requestType === 'access' && execution?.export?.state === 'ready';

export const staffPrivacyActions = (
  request: StaffDataProtectionRequest | null,
  execution: DataProtectionExecution | null,
  assigned: boolean,
  canDecide: boolean,
): StaffDataProtectionDecision['action'][] => {
  if (!request || !canDecide) return [];
  if (request.state === 'submitted' && !request.assignment) return ['claim'];
  if (['failed', 'partially_blocked', 'waiting_for_policy'].includes(request.state)) return ['claim'];
  if (request.state !== 'under_review' || !assigned || !execution) return [];
  const actions: StaffDataProtectionDecision['action'][] = [];
  if (!execution.job) actions.push('approve');
  if (execution.job && ['failed', 'partially_blocked', 'waiting_for_policy'].includes(execution.job.state)) actions.push('retry');
  actions.push('reject');
  if (request.requestType === 'deletion') actions.push('policy_hold');
  return actions;
};

export const privacySetupBlocked = (execution: DataProtectionExecution | null): boolean => {
  const codes = [execution?.job?.lastErrorCode, execution?.export?.errorCode, ...(execution?.job?.resultCodes ?? [])];
  return codes.some((code) => typeof code === 'string' && /^(FEATURE_|DOCUMENT_STORAGE_|PRIVATE_STORAGE_)/.test(code));
};
