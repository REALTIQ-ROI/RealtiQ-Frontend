import type { MediaItem } from '../types';
import type { ListingMediaReference } from '../services/propertyService';

const hasIdentifier = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

/** Serialize only the association fields accepted by property creation. */
export function listingMediaReferences(items: readonly MediaItem[]): ListingMediaReference[] {
  const cover = items.findIndex(item => item.isCover);
  const seen = new Set<string>();
  return items.map((item, index) => {
    if (!hasIdentifier(item.assetId) || !hasIdentifier(item.versionId)) {
      throw new Error(`Media ${index + 1} needs to be uploaded again before saving.`);
    }
    const key = JSON.stringify([item.assetId, item.versionId]);
    if (seen.has(key)) throw new Error(`Media ${index + 1} is a duplicate. Remove it before saving.`);
    seen.add(key);
    return {
      assetId: item.assetId,
      versionId: item.versionId,
      isCover: index === (cover < 0 ? 0 : cover),
      ...(typeof item.uploadSection === 'string' && item.uploadSection.trim() ? { uploadSection: item.uploadSection } : {}),
      ...(typeof item.caption === 'string' ? { caption: item.caption } : {}),
      ...(typeof item.altText === 'string' ? { altText: item.altText } : {}),
    };
  });
}

export function listingMediaIssueMessages(issues: Array<{ field: string; code?: string }> = []): Record<number, string> {
  const result: Record<number, string> = {};
  for (const issue of issues) {
    const match = /^(?:body\.)?media(?:\[(\d+)\]|\.(\d+))(?:\.|$)/.exec(issue.field);
    if (!match) continue;
    const index = Number(match[1] ?? match[2]);
    const message = issue.code === 'MEDIA_REFERENCE_TYPE_INVALID'
      ? 'This upload has an invalid media reference. Remove it and upload the file again.'
      : 'This media reference could not be used. Remove it and upload the file again.';
    result[index] = message;
  }
  return result;
}
