import type { User } from '../types';

export const isApprovedVerificationStatus = (status?: string | null): boolean => {
  const normalized = status?.trim().toLowerCase();
  return normalized === 'approved' || normalized === 'verified';
};

/** Resolves active verification fields while supporting legacy API responses. */
export const isUserVerified = (user?: User | null): boolean => {
  if (!user) return false;
  if (user.role === 'owner') {
    return user.ownerVerified === true || isApprovedVerificationStatus(user.kyc?.status);
  }
  return user.emailVerified === true || user.isVerified === true || isApprovedVerificationStatus(user.kyc?.status);
};
