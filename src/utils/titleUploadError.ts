import { ApiRequestError, retryAfterDelayMs } from '../lib/axios';

export function titleUploadError(error: unknown): string {
  if (!(error instanceof ApiRequestError)) return 'The private document action could not be confirmed. Refresh its status before trying again.';
  const messages: Record<string, string> = {
    AUTH_FACTOR_REQUIRED: 'Set up your authenticator in account security before uploading.',
    AUTH_STEP_UP_REQUIRED: 'Confirm this action again with your authenticator.',
    AUTH_CHALLENGE_INVALID: 'Your confirmation expired. Start the action again.',
    AUTH_CHALLENGE_REVOKED: 'Your confirmation is no longer valid. Start again.',
    AUTH_FACTOR_CODE_INVALID: 'The authenticator code was not accepted. Enter the current code and try again.',
    AUTH_PROFILE_FORBIDDEN: 'Select a workspace authorized to manage this property.',
    AUTH_KYC_REQUIRED: 'Complete the required account and profile verification first.',
    DOCUMENT_SIZE_INVALID: 'The file exceeds the current upload limit.',
    DOCUMENT_CONTENT_INVALID: 'Choose a valid PDF, JPEG, PNG or WebP file.',
    INPUT_DOCUMENT_MULTIPART_INVALID: 'Choose one supported file and try again.',
    INPUT_DOCUMENT_REQUIRED: 'Choose a title document to upload.',
    INPUT_TITLE_TYPE_INVALID: 'Choose a current title document type.',
    CONFLICT_DOCUMENT_ASSET_UNAVAILABLE: 'This staged file is unavailable. Refresh staged uploads.',
    CONFLICT_DOCUMENT_ASSET_REUSED: 'This staged file has already been attached.',
    CONFLICT_TITLE_DOCUMENT_TYPE_DUPLICATE: 'Only one staged document of each type can be attached.',
    TITLE_SUBMISSION_CONFLICT: 'A current document of this type already exists. Check the property document vault.',
    INPUT_TITLE_DOCUMENTS_INVALID: 'Review the staged title document details.',
    INPUT_DOCUMENT_ASSET_INVALID: 'Choose a valid staged document again.',
    INPUT_DOCUMENT_ASSET_REQUIRED: 'Choose a staged document before saving.',
    PERMISSION_PROFILE_REQUIRED: 'Select an authorized seller workspace.',
    PERMISSION_SELLER_PROFILE_REQUIRED: 'Select an authorized seller workspace.',
    FEATURE_PRIVATE_STORAGE_UNAVAILABLE: 'Private document storage is temporarily unavailable.',
    FEATURE_DOCUMENT_STORAGE_UNCONFIGURED: 'Private document storage is temporarily unavailable.',
    DOCUMENT_STORAGE_UNSAFE: 'Private document storage is temporarily unavailable.',
    DOCUMENT_UPLOAD_ROUTE_DEPRECATED: 'Refresh the property and try the current upload workflow.',
  };
  let message = messages[error.code ?? ''] ?? error.message ?? 'The document action could not be completed.';
  if (error.status === 429) {
    const delay = retryAfterDelayMs(error.retryAfter);
    message = delay ? 'Too many attempts. Try again after ' + Math.ceil(delay / 1000) + ' seconds.' : 'Too many attempts. Please wait before trying again.';
  }
  return message + (error.requestId ? ' Support reference: ' + error.requestId : '');
}
