import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import VerificationPolicy from './VerificationPolicy';

vi.mock('../../components/layout/PublicLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const renderPolicy = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/verification-policy/:slug" element={<VerificationPolicy />} /></Routes>
  </MemoryRouter>,
);

describe('public listing verification policy route', () => {
  it('renders the versioned listing-v1 criteria without loading policy data from an API', () => {
    renderPolicy('/verification-policy/listing-v1');

    expect(screen.getByRole('heading', { name: 'Listing Verification Policy' })).toBeInTheDocument();
    expect(screen.getByText(/at least 5 dated on-site photos/i)).toBeInTheDocument();
    expect(screen.getByText('At least 3 renders.')).toBeInTheDocument();
    expect(screen.getByText('At least 2 dated on-site progress photos.')).toBeInTheDocument();
    expect(screen.getByText(/not a guarantee of title, ownership, property condition, value, or future performance/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse properties' })).toHaveAttribute('href', '/properties');
  });

  it('shows a not-found state for unsupported policy slugs without reusing listing-v1 criteria', () => {
    renderPolicy('/verification-policy/future-policy');

    expect(screen.getByRole('heading', { name: 'Policy not found' })).toBeInTheDocument();
    expect(screen.queryByText(/at least 5 dated on-site photos/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return home' })).toHaveAttribute('href', '/');
  });
});
