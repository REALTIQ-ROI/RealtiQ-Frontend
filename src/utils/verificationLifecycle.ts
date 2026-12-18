import { documentFindingReasons, verificationDecisionSources, type DocumentFindingReason, type VerificationDocumentFinding, type VerificationDecisionSource, type VerificationDocumentReview, type VerificationCase } from '../services/verificationCaseService';

export function verificationErrorDetails(message: string, code?: string | null, requestId?: string | null): string {
  const safeCode = code && /^[A-Z][A-Z0-9_]{0,119}$/.test(code) ? code : null;
  const safeId = requestId && /^[a-zA-Z0-9_-]{1,200}$/.test(requestId) ? requestId : null;
  return [message, safeCode ? `Code: ${safeCode}` : null, safeId ? `Request: ${safeId}` : null].filter(Boolean).join(' · ');
}

export const verificationLabel = (value: string) => value.replaceAll('_', ' ').replace(/^\w/, (letter) => letter.toUpperCase());
export const documentReviewLabel = (status: VerificationDocumentReview['status']) => ({ passed: 'Passed', needs_update: 'Needs update', not_reviewed: 'Not reviewed' }[status] ?? 'Status unavailable');
export const caseSubmissionMessage = (item: VerificationCase) => item.state === 'approved'
  ? 'Your current verification remains approved.'
  : item.state === 'submitted' ? 'Verification case submitted for review.' : `Verification case status: ${verificationLabel(item.state)}.`;

export type FindingDraft = { outcome: 'not_reviewed' | 'passed' | 'needs_update'; reasonCode?: DocumentFindingReason; source?: VerificationDecisionSource; reference?: string };
export function buildDocumentFindings(documents: readonly VerificationDocumentReview[], drafts: Record<string, FindingDraft>): { findings: VerificationDocumentFinding[]; reasonCodes: string[]; error?: string } {
  const findings: VerificationDocumentFinding[] = [];
  const seen = new Set<string>();
  for (const document of documents) {
    if (seen.has(document.evidenceId)) return { findings: [], reasonCodes: [], error: 'The document list changed. Refresh the case.' };
    seen.add(document.evidenceId);
    const draft = drafts[document.evidenceId];
    if (!draft || draft.outcome === 'not_reviewed') continue;
    if (!draft.source || !verificationDecisionSources.includes(draft.source) || !draft.reference?.trim() || draft.reference.length > 1000 || /[\u0000-\u001f]/.test(draft.reference)) return { findings: [], reasonCodes: [], error: 'Choose a source and enter a private review note of up to 1,000 characters for each checked document.' };
    if (draft.outcome === 'needs_update' && (!draft.reasonCode || !documentFindingReasons.includes(draft.reasonCode))) return { findings: [], reasonCodes: [], error: 'Choose a reason for each document that needs an update.' };
    findings.push({ evidenceId: document.evidenceId, outcome: draft.outcome, source: draft.source, reference: draft.reference.trim(), ...(draft.outcome === 'needs_update' ? { reasonCode: draft.reasonCode } : {}) });
  }
  const reasonCodes = [...new Set(findings.flatMap((finding) => finding.reasonCode ? [finding.reasonCode] : []))];
  return { findings, reasonCodes, ...(!reasonCodes.length ? { error: 'Mark at least one document as needing an update before rejecting for a document reason.' } : {}) };
}

export function historyDetails(event: Record<string, unknown>): { message?: string; relatedCaseId?: string; documents: VerificationDocumentReview[] } {
  const details = event.details && typeof event.details === 'object' && !Array.isArray(event.details) ? event.details as Record<string, unknown> : {};
  const documents: VerificationDocumentReview[] = [];
  if (Array.isArray(details.documents)) for (const value of details.documents) {
    if (!value || typeof value !== 'object') continue;
    const item = value as Record<string, unknown>;
    const status = item.outcome ?? item.status;
    if (typeof item.evidenceId !== 'string' || !['passed', 'needs_update', 'not_reviewed'].includes(String(status))) continue;
    documents.push({ ...item, status } as unknown as VerificationDocumentReview);
  }
  return { ...(typeof details.message === 'string' ? { message: details.message } : {}),
    ...(typeof details.relatedCaseId === 'string' ? { relatedCaseId: details.relatedCaseId } : {}), documents };
}

/** Replace only an existing document reference, leaving other draft values intact. */
export function replaceDraftEvidenceReference(values: Record<string, unknown>, previousId: string, nextId: string): Record<string, unknown> {
  const replace = (value: unknown, key: string): unknown => {
    if (typeof value === 'string') return key !== 'previousEvidenceId' && /^(?:evidenceId|[a-zA-Z_]*EvidenceId)$/i.test(key) && value === previousId ? nextId : value;
    if (Array.isArray(value)) return value.map((item) => replace(item, key));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, replace(item, name)]));
    return value;
  };
  return replace(values, '') as Record<string, unknown>;
}
