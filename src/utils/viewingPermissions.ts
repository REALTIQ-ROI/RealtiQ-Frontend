import type { AccountProfileSummary } from '../services/profileService';

const sellerViewingKinds = new Set(['owner', 'developer', 'agency', 'sellers_agent']);

export const canManageSellerViewings = (profile: Pick<AccountProfileSummary, 'kind' | 'permissions'> | null | undefined) =>
  Boolean(profile && sellerViewingKinds.has(profile.kind) && Array.isArray(profile.permissions) && profile.permissions.includes('viewing.manage'));
