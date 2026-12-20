import { describe, expect, it } from 'vitest';
import { blankTrustRole, createTrustScoringDraft, serializeTrustScoringDraft, trustRoleFields, trustRoleKinds, trustRoleSignals } from './profileTrustScoringForm';
import { profileTrustReasons } from '../utils/profileTrustDiagnostics';
import { getAdminPolicyMetadata } from './adminPolicyRegistry';

describe('profile trust scoring policy', () => {
  it('registers the scoring policy separately from thresholds', () => {
    expect(getAdminPolicyMetadata('profile_trust_scoring').department).toBe('trust_safety');
    expect(getAdminPolicyMetadata('trust_tier_thresholds').department).toBe('data_market_intelligence');
    expect(createTrustScoringDraft(null)).toEqual({ roles: [] });
    expect(blankTrustRole().weights).toEqual({});
    expect(serializeTrustScoringDraft({ roles: [] }).value).toBeNull();
  });
  it.each(trustRoleKinds)('round trips the exact %s signal map without defaults', (kind) => {
    const signals = trustRoleSignals[kind];
    const row = {
      kind, ...Object.fromEntries(trustRoleFields.map(({ key, min }) => [key, key === 'disputeDecayDays' ? null : min])),
      weights: Object.fromEntries(signals.map((key) => [key, key === 'identity' || key === 'transactions' ? 50 : 0])),
    };
    const result = serializeTrustScoringDraft(createTrustScoringDraft({ roles: [row] }));
    expect(result.errors).toEqual([]);
    expect(result.value).toEqual({ roles: [row] });
  });
  it('rejects duplicate roles, missing weights, invalid ranges and incorrect totals', () => {
    const row = { ...blankTrustRole(), kind: 'buyer', decayMode: 'none', weights: { identity: '1', transactions: '1' }, minimumCompleted: '0' };
    const result = serializeTrustScoringDraft({ roles: [row, row] });
    expect(result.value).toBeNull();
    expect(result.errors.join(' ')).toMatch(/unique/);
    expect(result.errors.join(' ')).toMatch(/total 100/);
    expect(result.errors.join(' ')).toMatch(/whole number/);
  });
});

describe('profile trust diagnostics', () => {
  it('distinguishes missing scoring, tiers, role rules and verification', () => {
    expect(profileTrustReasons({ state: 'unavailable', unavailableCode: 'FEATURE_PROFILE_TRUST_POLICY_UNCONFIGURED', unavailableSignals: ['profile_trust_scoring'] })).toEqual(['Profile trust scoring has not been configured yet.']);
    expect(profileTrustReasons({ state: 'unavailable', unavailableCode: 'FEATURE_TRUST_TIER_POLICY_UNCONFIGURED', unavailableSignals: ['trust_tier_thresholds'] })).toEqual(['Trust tier thresholds have not been configured yet.']);
    expect(profileTrustReasons({ state: 'unavailable', unavailableSignals: ['profile_trust_scoring.roles.owner', 'identity', 'transactions'] })).toEqual([
      'Scoring rules for this profile type are not configured.', 'Identity verification data is required to calculate trust.', 'Trust scoring currently lacks source data for transactions.',
    ]);
    expect(profileTrustReasons({ state: 'unavailable', unavailableCode: 'FEATURE_PROFILE_TRUST_VERIFICATION_REQUIRED' })[0]).toMatch(/approved profile verification/);
  });
  it('does not expose unknown signals or infer diagnostics for new profiles', () => {
    expect(profileTrustReasons({ state: 'unavailable', unavailableSignals: ['private-record-123'] }).join()).not.toContain('private-record');
    expect(profileTrustReasons({ state: 'new', score: 12 })).toEqual([]);
  });
});
