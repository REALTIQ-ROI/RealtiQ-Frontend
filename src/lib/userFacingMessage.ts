type MessageContext = { code?: string; fallback?: string };

const messageForCode: Record<string, string> = {
  CONFLICT_IDENTITY_EMAIL: 'This email is already linked to a REALTIQ account. Sign in with it, then add another profile if you need one.',
  FEATURE_POLICY_UNCONFIGURED: 'This feature is not available yet. Please try again later.',
};

const technicalMessage = /(?:<\/?(?:html|body|pre)\b|\b(?:MongoDB|Mongoose|ObjectId|UUID|DTO|TypeError|ReferenceError|SyntaxError|CastError|SQLSTATE|ECONNREFUSED|ENOTFOUND|webhook|backend|endpoint|schema|payload|API|JSON)\b|\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/|\/api\/|\bHTTP\s+\d{3}\b|\brequest failed with status code\b|\bcannot read properties of\b|\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){2,}\b)/i;

export const removeSupportReference = (value: string): string => value
  .replace(/\s*(?:[·•]\s*)?support reference:?\s*[A-Za-z0-9][A-Za-z0-9._/-]*/gi, '')
  .trim();

/** Keep useful guidance, but do not show implementation details or raw server errors to customers. */
export const userFacingMessage = (value: string, { code, fallback }: MessageContext = {}): string => {
  if (code && messageForCode[code]) return messageForCode[code];

  const message = removeSupportReference(value.trim());
  if (/^(?:Sign in to the existing identity and add a profile\.?|Email already registered for this user type\.?|Email already registered as proxy_inspector\.?)$/i.test(message)) {
    return messageForCode.CONFLICT_IDENTITY_EMAIL;
  }
  if (!message || technicalMessage.test(message)) return fallback ?? 'We could not complete this action. Please try again.';

  return message
    .replace(/\brequest ID\b/gi, 'reference')
    .replace(/\bpolicy revision\b/gi, 'policy change')
    .replace(/\bversion conflict\b/gi, 'details changed')
    .replace(/\bexpected version\b/gi, 'latest details');
};
