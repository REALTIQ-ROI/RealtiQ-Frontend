import { ApiRequestError } from '../lib/axios';
import type { MediaItem } from '../types';

type MediaMutation = { field: string; operation: 'set' | 'unset' | 'set_null' | 'reset_to_inherit'; value?: unknown };

/** Protected projections belong to the protected-media editor, never the public uploader. */
export const publicListingMedia = <T extends { protectedMediaItem?: string }>(items: readonly T[] = []): T[] =>
  items.filter(item => !item.protectedMediaItem);

/** Canonical media must be removed from its source field or the server will restore it. */
export function listingMediaEdit(
  original: readonly MediaItem[], current: readonly MediaItem[], fields: Record<string, unknown> = {},
  existingMutations: readonly MediaMutation[] = [],
) {
  const mutations: MediaMutation[] = [...existingMutations];
  const removed = original.filter(item => item.canonicalField && !item.protectedMediaItem &&
    !current.some(candidate => sameMedia(item, candidate)));
  for (const field of new Set(removed.map(item => item.canonicalField!))) {
    if (mutations.some(item => item.field === field)) continue;
    const value = fields[field];
    const removedIds = new Set(removed.filter(item => item.canonicalField === field).map(item => item.assetId));
    const id = (ref: unknown) => typeof ref === 'string' ? ref :
      ref && typeof ref === 'object' && 'assetId' in ref ? String(ref.assetId) : undefined;
    if (Array.isArray(value)) mutations.push({ field, operation: 'set', value: value.filter(ref => !removedIds.has(id(ref))) });
    else if (value !== undefined && removedIds.has(id(value))) mutations.push({ field, operation: 'unset' });
    else throw new Error('Refresh the listing before removing this media.');
  }
  const legacy = current.filter(item => !item.canonicalField && !item.protectedMediaItem);
  // A legacy media replacement also replaces the materialized canonical projection.
  // Reapply a saved canonical field to have the server rebuild that projection.
  if (original.some(item => item.canonicalField) && !mutations.length) {
    const field = original.find(item => item.canonicalField && fields[item.canonicalField] !== undefined)?.canonicalField;
    if (field) mutations.push({ field, operation: 'set', value: fields[field] });
  }
  return { legacy, mutations };
}
import { apiErrorMessage } from './apiErrorMessage';

export const sameMedia = (a: MediaItem, b: MediaItem): boolean =>
  a.assetId && b.assetId ? a.assetId === b.assetId : Boolean(a.url && a.url === b.url);

export function mediaRemovalFailure(error: unknown): { message: string; uncertain: boolean } {
  const apiError = error instanceof ApiRequestError ? error : undefined;
  const messages: Record<string, string> = {
    AUTH_REQUIRED: 'Sign in again to manage this media.',
    AUTH_PROFILE_REQUIRED: 'Select the seller profile that uploaded this media.',
    PERMISSION_PROFILE_REQUIRED: 'Select the seller profile that uploaded this media.',
    PERMISSION_SELLER_PROFILE_REQUIRED: 'This profile cannot manage listing media.',
    LISTING_MEDIA_REFERENCE_INVALID: 'This media reference is invalid. Refresh the draft or upload it again.',
    LISTING_MEDIA_ASSET_NOT_FOUND: 'This upload is unavailable in the selected profile. Refresh the draft.',
    CONFLICT_MEDIA_ASSET_IN_USE: 'This media is used by saved content. Remove it from that content first.',
    CONFLICT_MEDIA_ASSET_CLEANUP: 'This media is being removed. Refresh the draft before attaching it.',
    FEATURE_LISTING_MEDIA_TRANSACTION_REQUIRED: 'Removal is temporarily unavailable. Try again shortly.',
  };
  const message = (apiError?.code && messages[apiError.code]) ||
    apiErrorMessage(error, 'Media removal could not be confirmed. Please try again.');
  return {
    message: message + (apiError?.code === 'FEATURE_LISTING_MEDIA_TRANSACTION_REQUIRED' && apiError.requestId ? ` Reference: ${apiError.requestId}` : ''),
    uncertain: !apiError?.status || apiError.code === 'CONFLICT_MEDIA_ASSET_CLEANUP' ||
      apiError.status >= 500 && apiError.code !== 'FEATURE_LISTING_MEDIA_TRANSACTION_REQUIRED',
  };
}

export function assertMediaProfile(items: readonly MediaItem[], profileId: string | null | undefined, requireProvenance = false): void {
  if (items.some(item => (requireProvenance && !item.uploadProfileId) || (item.uploadProfileId && item.uploadProfileId !== profileId))) {
    throw new Error('The selected profile changed. Upload the media again under the current profile.');
  }
}

export function removeCanonicalMediaReference(values: unknown[], index: number, requireCover: boolean): unknown[] {
  const remaining = values.filter((_, position) => position !== index);
  const hasCover = remaining.some(item => item && typeof item === 'object' && 'cover' in item && item.cover === true);
  if (requireCover && remaining.length && !hasCover && remaining[0] && typeof remaining[0] === 'object') {
    remaining[0] = { ...remaining[0], cover: true };
  }
  return remaining;
}
