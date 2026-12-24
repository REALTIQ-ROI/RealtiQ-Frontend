import { describe, expect, it } from 'vitest';
import { formatCanonicalPropertyAddress } from './propertyAddress';

describe('canonical property addresses', () => {
  it('formats regular addresses and skips empty components', () => {
    expect(formatCanonicalPropertyAddress({ gatedEstate: false, streetAddress: ' Example Road ', houseNumber: ' 12 ', unitOrFlatNumber: ' Flat 3 ' })).toBe('Example Road, 12, Flat 3');
    expect(formatCanonicalPropertyAddress({ streetAddress: 'Road', houseNumber: ' ', unitOrFlatNumber: 'Flat 3' })).toBe('Road, Flat 3');
  });
  it('uses only estate components for gated addresses', () => {
    expect(formatCanonicalPropertyAddress({ gatedEstate: true, streetAddress: 'Ignored', unitOrFlatNumber: 'Ignored', estateAccessStreet: 'Access Road', estateInternalStreet: 'Garden Street', estateHouseUnitNumber: 'House 12' })).toBe('Access Road, Garden Street, House 12');
  });
  it('leaves legacy fallback available when canonical components are empty', () => {
    expect(formatCanonicalPropertyAddress({ gatedEstate: false, streetAddress: ' ' })).toBe('');
  });
});
