import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import StructuredFactsFields from './StructuredFactsFields';

describe('structured property facts', () => {
  it('keeps distinct optional facts and removes duplicate listing inputs', () => {
    render(<StructuredFactsFields value={{ parkingSpaces: 3, furnishing: 'furnished' }} onChange={vi.fn()} hideFloors />);
    expect(screen.getByText('Year built')).toBeInTheDocument();
    expect(screen.queryByText(/parking spaces/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/furnishing/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/architectural style/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/building area|land area|building floors/i)).not.toBeInTheDocument();
  });
});
