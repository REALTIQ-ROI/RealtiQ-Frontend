import { ApiRequestError } from '../lib/axios';

const makeMessageClearer = (message: string): string => message
  .replace(/\bwebhooks?\b/gi, 'payment update')
  .replace(/\bJSON\s+(?:body|payload)\b/gi, 'information you sent')
  .replace(/\bHTTP\s+\d{3}\b/gi, 'service')
  .replace(/\b(?:MongoDB|ObjectId|UUID|DTO)\b/gi, 'reference')
  .replace(/\brequest ID\b/gi, 'support reference')
  .replace(/\bbackend\b/gi, 'service')
  .replace(/\bAPI\b/gi, 'service')
  .replace(/\bJSON\b/gi, 'information')
  .replace(/\bHTTP\b/gi, 'service')
  .replace(/\bendpoint\b/gi, 'service')
  .replace(/\bserver\b/gi, 'service')
  .replace(/\brequest body\b/gi, 'information you sent')
  .replace(/\brequest payload\b/gi, 'information you sent')
  .replace(/\bpayload\b/gi, 'details')
  .replace(/\bmetadata\b/gi, 'details')
  .replace(/\bschema\b/gi, 'field rules')
  .replace(/\bcanonical\b/gi, 'current')
  .replace(/\bpolicy revision\b/gi, 'policy change')
  .replace(/\brevision conflict\b/gi, 'settings changed')
  .replace(/\brevision\b/gi, 'change')
  .replace(/\bcursor\b/gi, 'page details')
  .replace(/\bdurable\b/gi, 'saved')
  .replace(/\bmultipart\b/gi, 'file upload')
  .replace(/\bSDK\b/gi, 'video service')
  .replace(/\bprovider\b/gi, 'service')
  .replace(/\bpermissions?\b/gi, 'access')
  .replace(/\bauthorization\b/gi, 'access check')
  .replace(/\bprecondition\b/gi, 'required information')
  .replace(/\bidempotency key\b/gi, 'reference for this action')
  .replace(/\bunconfigured\b/gi, 'not set up')
  .replace(/\bconfigured\b/gi, 'set up')
  .replace(/\bconfiguration\b/gi, 'setup')
  .replace(/\breconciliation\b/gi, 'status check')
  .replace(/\breconciled\b/gi, 'checked')
  .replace(/\breconcile\b/gi, 'check the status of')
  .replace(/\bversion conflict\b/gi, 'details changed')
  .replace(/\bexpected version\b/gi, 'latest details');

export const plainLanguageText = makeMessageClearer;

/** Plain-language error text, with an optional support reference. */
export const apiErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof ApiRequestError) {
    return `${plainLanguageText(error.message)}${error.requestId ? ` · Support reference: ${error.requestId}` : ''}`;
  }
  return error instanceof Error ? plainLanguageText(error.message) : plainLanguageText(fallback);
};
