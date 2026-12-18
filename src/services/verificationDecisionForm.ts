import { verificationDecisionSources, type StaffElectronicCheck, type VerificationCaseCheck, type VerificationDecisionSource } from './verificationCaseService';

export { verificationDecisionSources };

export interface VerificationDecisionCheckDraft {
  source?: string;
  reference?: string;
  expiresAt?: string;
  applicability?: 'required' | 'not_applicable';
  jurisdictionStateId?: string;
  issuerName?: string;
}

export const isEvidenceDecisionCheck = (field: string): boolean => field.toLowerCase().startsWith('evidence.');

export const isScumlDecisionCheck = (field: string): boolean => /scuml/i.test(field);
export const isElectronicDecisionCheck = (field: string): boolean => /^electronic\.(bvn|nin)\./.test(field);

export const electronicReviewReference = (item: StaffElectronicCheck): string =>
  `REALTIQ electronic ${item.kind.toUpperCase()} check ${item.checkId}`;

export const electronicDecisionForField = (field: string, checks: StaffElectronicCheck[] | undefined) => {
  const matches = (Array.isArray(checks) ? checks : []).filter((item) => item?.acceptedDecision?.field === field);
  if (matches.length !== 1) return undefined;
  const item = matches[0];
  const decision = item.acceptedDecision;
  const format = decision?.referenceFormat;
  if (item.status !== 'verified' || typeof item.checkId !== 'string' || !item.checkId.trim() || !item.reviewerAttestationRequired || !decision ||
      decision.source !== 'approved_provider' || !format || format.type !== 'string' ||
      !Number.isSafeInteger(format.minLength) || !Number.isSafeInteger(format.maxLength) ||
      format.minLength < 1 || format.maxLength < format.minLength ||
      (item.actionRequired !== null && item.actionRequired !== 'reviewer_attestation_before_approval')) return undefined;
  return item;
};

export const buildCaseDecisionCheck = (field: string, draft: VerificationDecisionCheckDraft, electronicChecks?: StaffElectronicCheck[]) => {
  if (!isElectronicDecisionCheck(field) && !electronicChecks?.some((item) => item?.acceptedDecision?.field === field)) return buildVerificationDecisionCheck(field, draft);
  const decision = electronicDecisionForField(field, electronicChecks)?.acceptedDecision;
  if (!decision) return { error: 'The electronic check needs resolution or updated case information.' };
  const reference = draft.reference;
  const format = decision.referenceFormat;
  if (typeof reference !== 'string' || /[\u0000-\u001f]/.test(reference) ||
      !reference.trim() || reference.length < format.minLength || reference.length > Math.min(1000, format.maxLength)) {
    return { error: 'Enter a valid electronic review reference of up to 1,000 characters without control characters.' };
  }
  return { check: { field: decision.field, source: decision.source, reference: reference.trim() } as VerificationCaseCheck };
};

export const verificationSourcesForCheck = (field: string): readonly VerificationDecisionSource[] => {
  const normalized = field.toLowerCase();
  if (normalized.startsWith('electronic.bvn.') || normalized.startsWith('electronic.nin.')) return ['approved_provider'];
  const isRegistrationOrProfessionalEvidence = isEvidenceDecisionCheck(field)
    && (normalized.includes('registration') || normalized.includes('professional'));
  return isRegistrationOrProfessionalEvidence
    ? ['official_registry', 'approved_provider']
    : verificationDecisionSources;
};

export const buildVerificationDecisionCheck = (
  field: string,
  draft: VerificationDecisionCheckDraft,
  now = Date.now(),
): { check?: VerificationCaseCheck; error?: string } => {
  const allowedSources = verificationSourcesForCheck(field);
  if (!draft.source || !allowedSources.includes(draft.source as VerificationDecisionSource)) {
    return { error: `Choose a supported source for ${field}.` };
  }
  const reference = draft.reference?.trim();
  if (!reference) return { error: `Enter the private supporting reference for ${field}.` };

  const check: VerificationCaseCheck = {
    field,
    source: draft.source as VerificationDecisionSource,
    reference,
  };

  if (isEvidenceDecisionCheck(field) && draft.expiresAt?.trim()) {
    const expiry = new Date(draft.expiresAt);
    if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= now) {
      return { error: `Enter a future expiry date from the document for ${field}.` };
    }
    check.expiresAt = expiry.toISOString();
  }

  if (isScumlDecisionCheck(field)) {
    if (draft.applicability !== 'required' && draft.applicability !== 'not_applicable') {
      return { error: `Choose the SCUML applicability for ${field}.` };
    }
    check.applicability = draft.applicability;
  }
  if (draft.jurisdictionStateId?.trim()) check.jurisdictionStateId = draft.jurisdictionStateId.trim();
  if (draft.issuerName?.trim()) check.issuerName = draft.issuerName.trim();

  return { check };
};
