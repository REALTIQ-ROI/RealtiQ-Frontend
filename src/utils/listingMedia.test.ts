import { describe, expect, it } from 'vitest';
import type { MediaItem } from '../types';
import { listingMediaIssueMessages, listingMediaReferences } from './listingMedia';

const photo: MediaItem = {
  url: 'https://example.test/private-delivery',
  public_id: 'provider-id',
  type: 'image',
  resourceType: 'image',
  assetId: 'asset-1',
  versionId: 'version-1',
  uploadSection: null,
  caption: 'Front',
  altText: 'Entrance',
};

describe('listing media references', () => {
  it('sends only association fields and omits null sections', () => {
    expect(listingMediaReferences([photo])).toEqual([{
      assetId: 'asset-1', versionId: 'version-1', isCover: true, caption: 'Front', altText: 'Entrance',
    }]);
  });

  it('preserves string sections and the current ordered selection after removal or replacement', () => {
    const replacement = { ...photo, assetId: 'asset-2', versionId: 'version-2', uploadSection: 'Photos', isCover: true };
    expect(listingMediaReferences([replacement])).toEqual([{
      assetId: 'asset-2', versionId: 'version-2', uploadSection: 'Photos', isCover: true, caption: 'Front', altText: 'Entrance',
    }]);
  });

  it('rejects missing or duplicate identifiers instead of sending legacy objects', () => {
    expect(() => listingMediaReferences([{ ...photo, versionId: undefined }])).toThrow('uploaded again');
    expect(() => listingMediaReferences([photo, photo])).toThrow('duplicate');
    expect(listingMediaReferences([])).toEqual([]);
  });

  it('maps indexed server issues to the matching preview', () => {
    expect(listingMediaIssueMessages([
      { field: 'media[1].versionId', code: 'MEDIA_REFERENCE_TYPE_INVALID' },
      { field: 'media.3.uploadSection', code: 'OTHER' },
      { field: 'title', code: 'INVALID' },
    ])).toEqual({
      1: expect.stringContaining('invalid media reference'),
      3: expect.stringContaining('could not be used'),
    });
  });
});
