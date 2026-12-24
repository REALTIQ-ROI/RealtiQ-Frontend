import type { User } from '../types';
import { isApprovedVerificationStatus } from './userVerification';

type OwnerVerificationProfile = {
  kind?: string;
  verification?: { status?: string | null } | null;
} | null;

export const isVerifiedOwner = (
  user: Pick<User, 'role' | 'ownerVerified' | 'kyc'> | null | undefined,
  profile?: OwnerVerificationProfile,
): boolean => user?.role === 'owner' && (
  user.ownerVerified === true ||
  isApprovedVerificationStatus(user.kyc?.status) ||
  (profile?.kind === 'owner' && isApprovedVerificationStatus(profile.verification?.status))
);
