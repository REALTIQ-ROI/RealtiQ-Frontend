export type ProfileTrustTier = 'new' | 'bronze' | 'silver' | 'gold' | 'platinum';

export interface ProfileTrust {
  state: 'unavailable' | 'new' | 'established';
  tier?: ProfileTrustTier | string | null;
  score?: number | null;
  components?: Record<string, number | null | { score: number | null; count?: number | null; available?: boolean }> | null;
  sourceCounts?: Record<string, number | null> | null;
  rating?: { average: number | null; qualifyingReviewCount: number | null } | null;
  policyRevisions?: { scoring: number | null; tiers: number | null } | null;
  evidenceFingerprint?: string | null;
  unavailableCode?: string | null;
  unavailableSignals?: string[] | null;
  adjustment?: { state: 'staff_adjusted'; decidedAt: string; reviewAt: string } | null;
}

export function normalizeProfileTrust(trust?: ProfileTrust | null, tierOnly?: string | null): ProfileTrustTier | null {
  const tier = trust === undefined ? tierOnly : trust?.tier;
  if (trust !== undefined && (!trust || trust.state === 'unavailable')) return null;
  if (trust?.state === 'new') return 'new';
  if (trust && trust.state !== 'established') return null;
  if (tier === 'new') return trust ? null : 'new';
  return tier === 'bronze' || tier === 'silver' || tier === 'gold' || tier === 'platinum' ? tier : null;
}
