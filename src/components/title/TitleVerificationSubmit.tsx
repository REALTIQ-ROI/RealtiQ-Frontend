import { useState } from 'react';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { titleVerificationService } from '../../services/titleVerificationService';
import type { TitleDocumentType } from '../../types';
import StepUpDialog from '../auth/StepUpDialog';

export function TitleVerificationSubmit({ propertyId, documentId, documentType, onSubmitted }: {
  propertyId: string; documentId: string; documentType: TitleDocumentType; onSubmitted: () => void;
}) {
  const step = useBoundStepUp<Awaited<ReturnType<typeof titleVerificationService.submitTitleVerification>>>();
  const [uncertain, setUncertain] = useState(false);
  const begin = () => {
    if (uncertain) return;
    const body = { propertyId, documentId, documentType };
    void step.begin({ method: 'POST', path: '/api/title-verifications', body, label: 'Submit saved title document for legal review',
      execute: async (challenge, exact) => {
        try {
          const result = await titleVerificationService.submitTitleVerification(exact, challenge);
          onSubmitted(); return result;
        } catch (error) {
          // A lost response may have submitted the document. Refresh the vault before any new attempt.
          const { ApiRequestError } = await import('../../lib/axios');
          if (!(error instanceof ApiRequestError) || !error.status || error.status >= 500) {
            setUncertain(true); onSubmitted();
          }
          throw error;
        }
      } });
  };
  return <>
    <button type="button" disabled={uncertain || step.busy || Boolean(step.challenge)} onClick={begin}
      className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary">Submit for legal review</button>
    {uncertain ? <p role="status">The submission outcome is unknown. Refresh the vault and check the review status before trying again.</p> : null}
    {step.error && !step.challenge ? <p role="alert">{step.error}</p> : null}
    <StepUpDialog challenge={step.challenge} busy={step.busy} error={step.error} onCancel={step.cancel} onSubmit={async code => (await step.complete(code)).ok} />
  </>;
}
