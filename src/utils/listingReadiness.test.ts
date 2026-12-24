import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '../lib/axios';
import { isTransactionFeePayer, listingBlockers, listingBlockerErrors, listingControl } from './listingReadiness';

describe('listing publication readiness', () => {
  it('accepts only explicit fee payer choices', () => {
    expect(['buyer', 'seller', 'split'].every(isTransactionFeePayer)).toBe(true);
    expect(['', null, undefined, 'both'].some(isTransactionFeePayer)).toBe(false);
  });
  it('maps both validation envelopes without exposing private values', () => {
    const error = new ApiRequestError('Not ready', {
      invalidFieldIssues: [{ field: 'canonicalFields.fullBathrooms', code: 'LISTING_RESIDENTIAL_ROOM_REQUIRED' }],
      details: { blockers: [
        { field: 'transactionFeePayer', code: 'LISTING_PUBLICATION_FIELD_REQUIRED' },
        { field: 'reservePrice', code: 'LISTING_RESERVE_EXCEEDS_ASKING', value: 123456 },
      ] },
    });
    const mapped = listingBlockerErrors(listingBlockers(error));
    expect(Object.keys(mapped)).toEqual(['bathrooms', 'transactionFeePayer', 'reservePrice']);
    expect(JSON.stringify(mapped)).not.toContain('123456');
    expect(listingControl('canonicalFields.askingPrice')).toBe('price');
    expect(listingBlockerErrors([{ field: 'availability' }]).availability).toMatch(/lifecycle/);
  });
});
