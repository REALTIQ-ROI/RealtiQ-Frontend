import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import ListingVerificationPolicyLink from './ListingVerificationPolicyLink';

describe('ListingVerificationPolicyLink', () => {
  it('links the property policy path to its matching public page', () => {
    render(<MemoryRouter><ListingVerificationPolicyLink policyReference="listing-v1" policyPath="/verification-policy/listing-v1" /></MemoryRouter>);

    expect(screen.getByRole('link', { name: 'Listing Verification Policy · listing-v1' })).toHaveAttribute('href', '/verification-policy/listing-v1');
  });

  it('does not turn a non-policy or external path into a link', () => {
    const { rerender } = render(<MemoryRouter><ListingVerificationPolicyLink policyPath="https://example.com/policy" /></MemoryRouter>);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    rerender(<MemoryRouter><ListingVerificationPolicyLink policyPath="/verification-policy/future-policy" /></MemoryRouter>);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/verification-policy/future-policy');
  });
});
