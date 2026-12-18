import { describe, expect, it } from 'vitest';
import type { VerificationCase, VerificationDocumentReview } from '../services/verificationCaseService';
import { buildDocumentFindings, caseSubmissionMessage, documentReviewLabel, historyDetails, replaceDraftEvidenceReference } from './verificationLifecycle';

const document = (id: string, status: VerificationDocumentReview['status'] = 'not_reviewed'): VerificationDocumentReview => ({
  evidenceId: id, purpose: 'proof_of_address', documentKind: 'utility_bill', version: 1, status,
  reasonCode: null, message: null, checkedAt: null, expiresAt: '2027-01-01T00:00:00Z', expiryPassed: false, expiryMessage: null,
});

describe('verification lifecycle', () => {
  it('keeps an unchanged approved response approved', () => {
    expect(caseSubmissionMessage({ state: 'approved' } as VerificationCase)).toBe('Your current verification remains approved.');
    expect(caseSubmissionMessage({ state: 'submitted' } as VerificationCase)).toBe('Verification case submitted for review.');
  });

  it('sends only checked documents and derives rejection reasons from affected documents', () => {
    const result = buildDocumentFindings([document('a'), document('b'), document('c')], {
      a: { outcome: 'needs_update', reasonCode: 'DOCUMENT_UNREADABLE', source: 'original_document', reference: ' Blurred scan ' },
      b: { outcome: 'passed', source: 'approved_provider', reference: 'Confirmed' },
    });
    expect(result).toEqual({ reasonCodes: ['DOCUMENT_UNREADABLE'], findings: [
      { evidenceId: 'a', outcome: 'needs_update', reasonCode: 'DOCUMENT_UNREADABLE', source: 'original_document', reference: 'Blurred scan' },
      { evidenceId: 'b', outcome: 'passed', source: 'approved_provider', reference: 'Confirmed' },
    ] });
  });

  it('requires a reason, source and private note for document rejection', () => {
    expect(buildDocumentFindings([document('a')], {}).error).toBeTruthy();
    expect(buildDocumentFindings([document('a')], { a: { outcome: 'needs_update', source: 'original_document', reference: 'Unreadable' } }).error).toBeTruthy();
    expect(buildDocumentFindings([document('a')], { a: { outcome: 'needs_update', reasonCode: 'DOCUMENT_INVALID', source: 'original_document', reference: '  ' } }).error).toBeTruthy();
    expect(buildDocumentFindings([document('a'), document('a')], {}).error).toBeTruthy();
  });

  it('preserves distinct outcomes and server-supplied expiry data in history', () => {
    const result = historyDetails({ details: { message: 'Changes requested', documents: [
      { ...document('a'), outcome: 'needs_update', expiryPassed: true },
      { ...document('b'), outcome: 'passed' }, { ...document('c'), outcome: 'not_reviewed' },
    ], relatedCaseId: 'related' } });
    expect(result.documents.map((item) => documentReviewLabel(item.status))).toEqual(['Needs update', 'Passed', 'Not reviewed']);
    expect(result.documents[0]).toMatchObject({ expiryPassed: true, expiresAt: '2027-01-01T00:00:00Z' });
    expect(result.relatedCaseId).toBe('related');
  });

  it('replaces only matching draft evidence references without changing other values', () => {
    const values = { name: 'old', identity: [{ evidenceId: 'old' }, { evidenceId: 'other' }], notes: 'old' };
    expect(replaceDraftEvidenceReference(values, 'old', 'new')).toEqual({ name: 'old', identity: [{ evidenceId: 'new' }, { evidenceId: 'other' }], notes: 'old' });
    expect(values.identity[0].evidenceId).toBe('old');
  });
});
