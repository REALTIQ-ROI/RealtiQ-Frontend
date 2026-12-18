import { describe, expect, it } from 'vitest';
import { verificationSubmissionErrorMessage } from './verificationSubmissionErrors';

describe('verification submission errors', () => {
  it('explains missing approved settings without directing applicants to admin endpoints', () => {
    expect(verificationSubmissionErrorMessage('FEATURE_POLICY_UNCONFIGURED', 'Unavailable')).toMatch(/administrator approves the required settings/);
  });

  it('preserves other safe submission messages', () => {
    expect(verificationSubmissionErrorMessage('CONFLICT_ONBOARDING_VERSION', 'Review the latest draft.')).toBe('Review the latest draft.');
  });
});
