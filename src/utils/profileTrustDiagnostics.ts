import { type ProfileTrust } from '../types/profileTrust';
import { trustRoleKinds } from '../services/profileTrustScoringForm';

const signals: Record<string, string> = {
  identity: 'identity verification', transactions: 'transactions', ratings: 'ratings',
  responsiveness: 'response activity', disputes: 'disputes', titleQuality: 'title quality',
  handoverRecord: 'handover records', reportAcceptance: 'report acceptance',
  turnaround: 'turnaround', deals: 'deals', dealTurnaround: 'deal turnaround',
};

export function profileTrustReasons(trust?: ProfileTrust | null): string[] {
  if (!trust || trust.state !== 'unavailable') return [];
  const reasons = new Set<string>();
  switch (trust.unavailableCode) {
    case 'FEATURE_PROFILE_TRUST_POLICY_UNCONFIGURED': reasons.add('Profile trust scoring has not been configured yet.'); break;
    case 'FEATURE_TRUST_TIER_POLICY_UNCONFIGURED': reasons.add('Trust tier thresholds have not been configured yet.'); break;
    case 'FEATURE_PROFILE_TRUST_POLICY_REVISION_REQUIRED': reasons.add('An updated trust policy revision is required.'); break;
    case 'FEATURE_PROFILE_TRUST_DISPUTE_POLICY_UNCONFIGURED': reasons.add('The dispute policy used for trust scoring has not been configured yet.'); break;
    case 'FEATURE_PROFILE_TRUST_PROFILE_UNAVAILABLE': reasons.add('This profile is currently unavailable for trust scoring.'); break;
    case 'FEATURE_PROFILE_TRUST_VERIFICATION_REQUIRED': reasons.add('Current approved profile verification is required to calculate trust.'); break;
    case 'FEATURE_PROFILE_TRUST_SOURCE_DATA_UNAVAILABLE': reasons.add('Required source data is currently unavailable for trust scoring.'); break;
  }
  for (const signal of trust.unavailableSignals ?? []) {
    if (signal === 'profile_trust_scoring') reasons.add('Profile trust scoring has not been configured yet.');
    else if (signal === 'trust_tier_thresholds') reasons.add('Trust tier thresholds have not been configured yet.');
    else if (signal.startsWith('profile_trust_scoring.roles.') && trustRoleKinds.some((kind) => signal === 'profile_trust_scoring.roles.' + kind)) reasons.add('Scoring rules for this profile type are not configured.');
    else if (signal === 'identity') reasons.add('Identity verification data is required to calculate trust.');
    else if (Object.prototype.hasOwnProperty.call(signals, signal)) reasons.add('Trust scoring currently lacks source data for ' + signals[signal] + '.');
  }
  if (!reasons.size) reasons.add('The trust score cannot be calculated right now. Please try again later.');
  return [...reasons];
}
