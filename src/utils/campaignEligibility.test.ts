import { describe, expect, it } from 'vitest';
import { canManageListingCampaigns } from './campaignEligibility';

describe('listing campaign eligibility', () => {
  it.each(['owner', 'agency', 'developer', 'sellers_agent'])('allows %s with boost permission', (kind) => {
    expect(canManageListingCampaigns({ kind, permissions: ['listing.boost'] })).toBe(true);
    expect(canManageListingCampaigns({ kind, permissions: [] })).toBe(false);
  });

  it.each(['buyer', 'buyers_agent', 'legal_partner', 'engineering_survey_partner', 'inspection_partner', 'valuation_partner', 'staff'])('excludes %s even with boost permission', (kind) => {
    expect(canManageListingCampaigns({ kind, permissions: ['listing.boost'] })).toBe(false);
  });

  it('fails closed without a profile or permission list', () => {
    expect(canManageListingCampaigns(null)).toBe(false);
    expect(canManageListingCampaigns({ kind: 'owner', permissions: null })).toBe(false);
  });
});
