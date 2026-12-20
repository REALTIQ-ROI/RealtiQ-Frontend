import type { AccountProfileSummary } from '../services/profileService';

// This billing screen manages campaigns for the profile's own listings.
const listingCampaignKinds = new Set(['owner', 'agency', 'developer', 'sellers_agent']);

export const canManageListingCampaigns = (profile: Pick<AccountProfileSummary, 'kind' | 'permissions'> | null | undefined): boolean =>
  Boolean(profile && listingCampaignKinds.has(profile.kind) && Array.isArray(profile.permissions) && profile.permissions.includes('listing.boost'));
