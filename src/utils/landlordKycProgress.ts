import type { VerificationCase } from '../services/verificationCaseService';

export type LandlordKycStepState = 'complete' | 'current' | 'waiting' | 'needs_action' | 'upcoming';

export interface LandlordKycStep {
  id: 'profile' | 'evidence' | 'submission' | 'review';
  label: string;
  state: LandlordKycStepState;
  detail: string;
}

export interface LandlordKycProgress {
  approved: boolean;
  percent: number;
  completedSteps: number;
  summary: string;
  nextAction: string;
  steps: LandlordKycStep[];
}

interface LandlordKycProgressInput {
  verificationStatus?: string | null;
  cases: readonly Pick<VerificationCase, 'id' | 'state' | 'submittedAt'>[];
  availableEvidenceCount: number;
  hasOnboardingDraft: boolean;
  intakeMissingCount?: number;
  intakeMissingFields?: string[];
}

const submittedCaseStates = new Set(['submitted', 'under_review', 'approved', 'rejected', 'withdrawn', 'superseded', 'expired']);
type ProgressCase = LandlordKycProgressInput['cases'][number];

const latestSubmittedCase = (cases: readonly ProgressCase[]): ProgressCase | undefined => cases.reduce<ProgressCase | undefined>((latest, candidate) => {
  if (!latest) return candidate;
  const latestTime = latest.submittedAt ? Date.parse(latest.submittedAt) : Number.NaN;
  const candidateTime = candidate.submittedAt ? Date.parse(candidate.submittedAt) : Number.NaN;
  return Number.isFinite(candidateTime) && (!Number.isFinite(latestTime) || candidateTime > latestTime) ? candidate : latest;
}, undefined);

export const buildLandlordKycProgress = ({
  verificationStatus,
  cases,
  availableEvidenceCount,
  hasOnboardingDraft,
  intakeMissingCount = 0,
  intakeMissingFields = [],
}: LandlordKycProgressInput): LandlordKycProgress => {
  const latestCase = latestSubmittedCase(cases);
  const caseState = latestCase?.state?.toLowerCase() ?? '';
  const currentProfileStatus = verificationStatus?.trim().toLowerCase();
  // An explicit current profile decision is authoritative. A stale approved case
  // must not override a current profile status such as not_submitted or rejected.
  const approved = currentProfileStatus
    ? currentProfileStatus === 'approved'
    : caseState === 'approved';
  const caseSubmitted = Boolean(latestCase && submittedCaseStates.has(caseState));
  const profileStepComplete = (hasOnboardingDraft && intakeMissingCount === 0) || caseSubmitted || approved;
  const missingProfileDetails = intakeMissingFields.length
    ? intakeMissingFields.join(', ')
    : `${intakeMissingCount} required profile detail${intakeMissingCount === 1 ? '' : 's'}`;
  const evidenceStepComplete = caseSubmitted || approved || (profileStepComplete && availableEvidenceCount > 0);
  const submissionStepComplete = caseSubmitted || approved;

  const steps: LandlordKycStep[] = [
    {
      id: 'profile',
      label: 'Review profile details',
      state: profileStepComplete ? 'complete' : 'current',
      detail: caseSubmitted
        ? 'Your profile details have been saved for KYC review.'
        : hasOnboardingDraft && intakeMissingCount === 0
          ? 'Your required profile details are complete.'
          : hasOnboardingDraft
            ? `Complete ${missingProfileDetails} before adding evidence.`
          : 'Load and review the current profile setup draft before moving to evidence.',
    },
    {
      id: 'evidence',
      label: 'Add private evidence',
      state: evidenceStepComplete ? 'complete' : profileStepComplete ? 'current' : 'upcoming',
      detail: caseSubmitted
        ? 'The submitted case contains the evidence accepted for review.'
        : profileStepComplete
          ? availableEvidenceCount > 0
            ? `${availableEvidenceCount} available file${availableEvidenceCount === 1 ? '' : 's'} loaded. Your identity route determines which documents you need to submit.`
            : 'Upload the private evidence required for your profile and identity route.'
          : `${availableEvidenceCount} available file${availableEvidenceCount === 1 ? '' : 's'} exist, but this step follows profile review.`,
    },
    {
      id: 'submission',
      label: 'Submit KYC for review',
      state: submissionStepComplete ? 'complete' : evidenceStepComplete ? 'current' : 'upcoming',
      detail: caseSubmitted
        ? `Your case was submitted. Current status: ${latestCase?.state.replaceAll('_', ' ')}.`
        : evidenceStepComplete
          ? 'Choose your identity route and add the required documents, then submit for review.'
          : 'This step opens after profile review and private evidence are complete.',
    },
    {
      id: 'review',
      label: 'Reviewer decision',
      state: approved ? 'complete' : caseState === 'submitted' || caseState === 'under_review'
        ? 'waiting'
        : caseState === 'rejected' || caseState === 'withdrawn' || caseState === 'superseded' || caseState === 'expired'
          ? 'needs_action'
          : 'upcoming',
      detail: approved
        ? 'Your KYC approval is confirmed.'
        : caseState === 'submitted' || caseState === 'under_review'
          ? 'Your case is waiting for an authorized reviewer.'
          : caseState === 'rejected'
            ? 'Review the reason for the decision before taking the next step.'
            : caseState === 'withdrawn' || caseState === 'superseded' || caseState === 'expired'
              ? `Your latest case is ${caseState}. Review its history before submitting again, if allowed.`
              : 'A reviewer decision appears here after a case is submitted.',
    },
  ];

  const completedSteps = approved
    ? steps.length
    : Number(profileStepComplete) + Number(evidenceStepComplete) + Number(submissionStepComplete);
  let summary: string;
  let nextAction: string;

  if (approved) {
    summary = 'Your KYC has been approved. This status comes from the current profile or case response.';
    nextAction = 'No further KYC action is needed unless your verification status changes.';
  } else if (caseState === 'submitted' || caseState === 'under_review') {
    summary = `Your KYC case is ${caseState.replaceAll('_', ' ')}. The reviewer decision is not complete yet.`;
    nextAction = 'Wait for the authorized review, or open the case details and history to see the latest status.';
  } else if (caseState === 'rejected') {
    summary = 'The latest KYC case was rejected. KYC is not approved.';
    nextAction = 'Open the case details and history, review the reasons for the decision, and correct the required items before taking another step.';
  } else if (caseSubmitted) {
    summary = `The latest KYC case is ${latestCase?.state.replaceAll('_', ' ')}. KYC is not confirmed as approved.`;
    nextAction = 'Open the case details and history to see the latest status and next step.';
  } else if (latestCase) {
    summary = `Your latest KYC case has an unfamiliar status: ${latestCase.state.replaceAll('_', ' ')}. KYC approval is not confirmed.`;
    nextAction = 'Refresh the case list, then review the latest status and history before taking another action.';
  } else if (!hasOnboardingDraft) {
    summary = 'Your profile details could not be loaded, so KYC readiness cannot be checked yet.';
    nextAction = 'Refresh this page to load your profile details before submitting KYC.';
  } else if (intakeMissingCount > 0) {
    summary = `The profile draft still needs: ${missingProfileDetails}.`;
    nextAction = `Complete and save ${missingProfileDetails} in the Profile draft below before moving to evidence.`;
  } else {
    summary = availableEvidenceCount > 0
      ? `KYC has not been submitted. Profile review is complete and ${availableEvidenceCount} available evidence file${availableEvidenceCount === 1 ? ' is' : 's are'} ready to review.`
      : 'KYC has not been submitted. Profile review is complete; add private evidence to continue.';
    nextAction = evidenceStepComplete
      ? 'Choose your identity route, add the required documents, and submit your case for review.'
      : 'Add the private evidence required for your profile and identity route before submitting the case.';
  }

  return {
    approved,
    percent: Math.round((completedSteps / steps.length) * 100),
    completedSteps,
    summary,
    nextAction,
    steps,
  };
};
