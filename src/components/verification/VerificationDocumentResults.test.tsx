import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { VerificationDocumentReview } from '../../services/verificationCaseService';
import VerificationDocumentResults from './VerificationDocumentResults';

describe('document review results', () => {
  it('shows individual outcomes and offers replacement only for the flagged document', () => {
    const base: VerificationDocumentReview = { evidenceId: 'a', purpose: 'proof_of_address', documentKind: 'utility_bill', version: 2, status: 'needs_update', reasonCode: 'DOCUMENT_UNREADABLE', message: 'The scan was blurred.', checkedAt: null, expiresAt: '2027-01-01T00:00:00Z', expiryPassed: true, expiryMessage: 'Expiry date passed.' };
    const replace = vi.fn();
    render(<VerificationDocumentResults documents={[base, { ...base, evidenceId: 'b', status: 'passed', message: null }, { ...base, evidenceId: 'c', status: 'not_reviewed', message: null }]} onReplace={replace} />);
    expect(screen.getByText('Needs update')).toBeInTheDocument();
    expect(screen.getByText('Passed')).toBeInTheDocument();
    expect(screen.getByText('Not reviewed')).toBeInTheDocument();
    expect(screen.getAllByText('Expiry date passed.')).toHaveLength(3);
    const buttons = screen.getAllByRole('button', { name: 'Replace this document' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(replace).toHaveBeenCalledWith(base);
    expect(within(buttons[0].closest('article')!).getByText('The scan was blurred.')).toBeInTheDocument();
  });
});
