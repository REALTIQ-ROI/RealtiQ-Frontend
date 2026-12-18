import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ProfileTrustBadge from './ProfileTrustBadge';
import { normalizeProfileTrust } from '../../types/profileTrust';

describe('profile trust presentation', () => {
  it('renders only the returned tier, including new without a score', () => {
    const { rerender } = render(<ProfileTrustBadge trust={{ state: 'new', tier: 'new', score: null }} />);
    expect(screen.getByText('New to REALTIQ')).toBeInTheDocument();
    rerender(<ProfileTrustBadge trust={{ state: 'established', tier: 'platinum', score: 12 }} />);
    expect(screen.getByText('Platinum trust tier')).toBeInTheDocument();
  });
  it('never replaces missing or unavailable profile trust with a stale tier', () => {
    const { rerender, container } = render(<ProfileTrustBadge trust={{ state: 'unavailable', tier: null }} tier="gold" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ProfileTrustBadge trust={null} tier="gold" />);
    expect(container).toBeEmptyDOMElement();
    expect(normalizeProfileTrust({ state: 'established', tier: 'unknown', score: 99 })).toBeNull();
    rerender(<ProfileTrustBadge tier="silver" />);
    expect(screen.getByText('Silver trust tier')).toBeInTheDocument();
  });
  it('keeps staff and public buyer trust private', () => {
    const trust = { state: 'established' as const, tier: 'gold' };
    const { rerender, container } = render(<ProfileTrustBadge trust={trust} kind="staff" detail />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ProfileTrustBadge trust={trust} kind="buyer" detail />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ProfileTrustBadge trust={trust} kind="buyer" context="relationship" />);
    expect(screen.getByText('Gold trust tier')).toBeInTheDocument();
  });
  it('explains unavailable details only on the detail view', () => {
    const { rerender, container } = render(<ProfileTrustBadge />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ProfileTrustBadge detail />);
    expect(screen.getByText('Trust details currently unavailable')).toBeInTheDocument();
  });
});
