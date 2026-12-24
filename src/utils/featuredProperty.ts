import { toast } from 'sonner';
import { propertyService } from '../services/propertyService';

export const featuredPropertyAction = (property: { _id: string; featured?: boolean; title: string }) => {
  const id = property._id;
  if (!id) throw new Error('The property ID is unavailable. Refresh the property list.');
  const body = { featured: !property.featured };
  return {
    method: 'PATCH' as const,
    path: `/api/properties/${encodeURIComponent(id)}/featured`,
    body,
    label: `${body.featured ? 'Feature' : 'Unfeature'} ${property.title}`,
    execute: (challengeId: string, exactBody: typeof body) => propertyService.toggleFeatured(id, exactBody.featured, challengeId),
  };
};

export const handleFeaturedChangeFailure = async (
  result: { code?: string; error?: string },
  refreshProperties: () => Promise<void>,
  cancel: () => void,
  reset: () => void,
) => {
  // These errors leave the authenticator challenge open for another code.
  if (['AUTH_FACTOR_CODE_INVALID', 'AUTH_FACTOR_RATE_LIMITED', 'AUTH_CHALLENGE_RATE_LIMITED'].includes(result.code ?? '') ||
    (!result.code && result.error === 'Enter the six-digit authenticator code.')) return;

  cancel();
  reset();
  if (result.code === 'INPUT_LISTING_ID_INVALID') {
    await refreshProperties();
    toast.error('The property record was refreshed. Please try the featured change again.');
  } else if (result.code === 'INPUT_LISTING_FEATURED_INVALID') {
    toast.error('The featured value was not accepted. Please try the change again.');
  } else {
    // A protected request may have completed even if its response was lost.
    await refreshProperties();
    toast.error(result.error || 'The featured change could not be confirmed. Check the refreshed listing.');
  }
};
