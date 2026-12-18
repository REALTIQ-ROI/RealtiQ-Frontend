import { documentFindingReasons, verificationDecisionSources, type VerificationDocumentReview } from '../../services/verificationCaseService';
import { verificationLabel, type FindingDraft } from '../../utils/verificationLifecycle';
import Button from '../ui/Button';

export default function DocumentFindingEditor({ documents, drafts, onChange, onPreview }: {
  documents: VerificationDocumentReview[];
  drafts: Record<string, FindingDraft>;
  onChange: (id: string, draft: FindingDraft) => void;
  onPreview: (document: VerificationDocumentReview) => void;
}) {
  return <div className="mt-3 space-y-4">
    <p className="text-sm text-secondary">Mark only documents you checked. Unchecked documents remain not reviewed.</p>
    {!documents.length ? <p className="text-sm text-secondary">No document review details were returned. Refresh the case before rejecting for a document issue.</p> : null}
    {documents.map((document) => {
      const draft = drafts[document.evidenceId] ?? { outcome: 'not_reviewed' as const };
      const update = (patch: Partial<FindingDraft>) => onChange(document.evidenceId, { ...draft, ...patch });
      return <fieldset key={document.evidenceId} className="rounded-xl border border-outline-variant/20 p-4">
        <legend className="px-1 text-sm font-bold">{verificationLabel(document.purpose)} · {verificationLabel(document.documentKind)} · v{document.version}</legend>
        <Button type="button" variant="secondary" onClick={() => onPreview(document)}>Open document</Button>
        <label className="mt-3 block text-sm font-semibold">Review outcome<select className="mt-1 block w-full rounded-lg border border-outline-variant/25 bg-white p-2 font-normal" value={draft.outcome} onChange={(event) => update({ outcome: event.target.value as FindingDraft['outcome'] })}>
          <option value="not_reviewed">Not reviewed</option><option value="passed">Passed</option><option value="needs_update">Needs update</option>
        </select></label>
        {draft.outcome !== 'not_reviewed' ? <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Review source<select className="mt-1 block w-full rounded-lg border border-outline-variant/25 bg-white p-2 font-normal" value={draft.source ?? ''} onChange={(event) => update({ source: event.target.value as FindingDraft['source'] })}><option value="">Choose a source</option>{verificationDecisionSources.map((source) => <option key={source} value={source}>{verificationLabel(source)}</option>)}</select></label>
          {draft.outcome === 'needs_update' ? <label className="text-sm font-semibold">Reason<select className="mt-1 block w-full rounded-lg border border-outline-variant/25 bg-white p-2 font-normal" value={draft.reasonCode ?? ''} onChange={(event) => update({ reasonCode: event.target.value as FindingDraft['reasonCode'] })}><option value="">Choose a reason</option>{documentFindingReasons.map((reason) => <option key={reason} value={reason}>{verificationLabel(reason)}</option>)}</select></label> : null}
          <label className="text-sm font-semibold sm:col-span-2">Private review note<textarea className="mt-1 block w-full rounded-lg border border-outline-variant/25 p-2 font-normal" maxLength={1000} value={draft.reference ?? ''} onChange={(event) => update({ reference: event.target.value })} /></label>
        </div> : null}
      </fieldset>;
    })}
  </div>;
}
