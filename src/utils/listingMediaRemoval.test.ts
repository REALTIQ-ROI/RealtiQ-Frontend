import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '../lib/axios';
import { assertMediaProfile, listingMediaEdit, mediaRemovalFailure, removeCanonicalMediaReference } from './listingMediaRemoval';
import { projectMediaWriteReferences } from './projectMedia';
import { buildProjectEditPatch } from './projectEditPatch';
import { propertyEditPatch } from './propertyEditPatch';
import type { MediaItem, ProjectDetail, Property } from '../types';

const media: MediaItem = { url: 'https://storage.test/private', public_id: 'provider-id', type: 'image', assetId: 'asset-1', versionId: 'version-1', uploadProfileId: 'profile-1' };

describe('listing media lifecycle', () => {
  it('rejects a draft from another profile', () => {
    expect(() => assertMediaProfile([media], 'profile-2')).toThrow('selected profile changed');
    expect(() => assertMediaProfile([media], null)).toThrow();
    expect(() => assertMediaProfile([media], 'profile-1')).not.toThrow();
  });

  it('keeps conflict and transaction errors distinct', () => {
    expect(mediaRemovalFailure(new ApiRequestError('', { status: 409, code: 'CONFLICT_MEDIA_ASSET_IN_USE' }))).toMatchObject({ uncertain: false, message: expect.stringContaining('saved content') });
    expect(mediaRemovalFailure(new ApiRequestError('', { status: 503, code: 'FEATURE_LISTING_MEDIA_TRANSACTION_REQUIRED', requestId: 'support-1' }))).toMatchObject({ message: expect.stringContaining('support-1') });
    expect(mediaRemovalFailure(new Error('Timeout')).uncertain).toBe(true);
  });

  it('sends project references without delivery or storage identifiers', () => {
    expect(projectMediaWriteReferences([{ ...media, type: 'image', uploadSection: undefined }])).toEqual([{ assetId: 'asset-1', versionId: 'version-1', isCover: true }]);
  });

  it('stages removal in property and project updates without a deletion request', () => {
    const property = { media: [media], version: 4 } as unknown as Property;
    expect(propertyEditPatch(property, { media: [] })).toMatchObject({ media: [] });
    const project = { media: [media] } as unknown as ProjectDetail;
    expect(buildProjectEditPatch(project, { media: [] } as never, 7)).toMatchObject({ expectedVersion: 7, media: [] });
  });

  it('removes only the chosen unit type reference and preserves a cover', () => {
    const refs = [{ assetId: 'a', cover: true }, { assetId: 'b', cover: false }];
    expect(removeCanonicalMediaReference(refs, 0, true)).toEqual([{ assetId: 'b', cover: true }]);
    expect(refs).toHaveLength(2);
  });

  it('removes canonical media at its source while retaining protected references', () => {
    const photo = { ...media, canonicalField: 'propertyPhotos' };
    const preview = { ...media, assetId: undefined, protectedMediaItem: 'private-1', canonicalField: 'protectedPreview' };
    const fields = { propertyPhotos: [{ assetId: 'asset-1' }, { assetId: 'asset-2' }], protectedPreview: [{ assetId: 'private-1' }] };
    const result = listingMediaEdit([photo, preview], [], fields);
    expect(result.legacy).toEqual([]);
    expect(result.mutations).toEqual([{ field: 'propertyPhotos', operation: 'set', value: [{ assetId: 'asset-2' }] }]);
    expect(fields.protectedPreview).toEqual([{ assetId: 'private-1' }]);
  });
});
