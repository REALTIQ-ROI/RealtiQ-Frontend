export const verificationSubmissionErrorMessage = (code?: string, message?: string | null): string => {
  if (code === 'FEATURE_POLICY_UNCONFIGURED') {
    return 'Verification cannot be submitted until an administrator approves the required settings. Please contact support for help.';
  }
  if (code === 'FEATURE_IDENTITY_DOCUMENTS_UNCONFIGURED') {
    return 'International identity checks are unavailable because the accepted document list has not been added yet. Please contact support.';
  }
  return message ?? 'The verification submission could not be confirmed. Review the latest case and draft status before retrying.';
};
