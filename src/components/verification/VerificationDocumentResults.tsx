import type { VerificationDocumentReview } from '../../services/verificationCaseService';
import { documentReviewLabel, verificationLabel } from '../../utils/verificationLifecycle';
import Button from '../ui/Button';

const dateLabel = (value?: string | null) => value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleString() : null;

export default function VerificationDocumentResults({ documents, onReplace }: {
  documents: VerificationDocumentReview[];
  onReplace?: (document: VerificationDocumentReview) => void;
}) {
  if (!documents.length) return null;
  return <section aria-label="Document review results" className="mt-5 space-y-3">
    <h3 className="font-bold text-primary">Document review results</h3>
    {documents.map((document) => <article key={document.evidenceId} className="rounded-xl border border-outline-variant/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="font-semibold text-primary">{verificationLabel(document.purpose)} · {verificationLabel(document.documentKind)}</p><p className="text-xs text-secondary">Version {document.version}</p></div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${document.status === 'passed' ? 'bg-emerald-50 text-emerald-800' : document.status === 'needs_update' ? 'bg-amber-50 text-amber-900' : 'bg-slate-100 text-slate-700'}`}>{documentReviewLabel(document.status)}</span>
      </div>
      {document.message ? <p className="mt-2 text-sm">{document.message}</p> : null}
      {!document.message && document.reasonCode ? <p className="mt-2 text-sm">{verificationLabel(document.reasonCode)}</p> : null}
      {dateLabel(document.checkedAt) ? <p className="mt-2 text-xs text-secondary">Checked {dateLabel(document.checkedAt)}</p> : null}
      {dateLabel(document.expiresAt) ? <p className="mt-1 text-xs text-secondary">Expires {dateLabel(document.expiresAt)}</p> : null}
      {document.expiryMessage ? <p className="mt-1 text-sm text-secondary">{document.expiryMessage}</p> : document.expiryPassed ? <p className="mt-1 text-sm text-amber-900">The recorded expiry date has passed.</p> : null}
      {document.status === 'needs_update' && onReplace ? <Button type="button" variant="secondary" className="mt-3" onClick={() => onReplace(document)}>Replace this document</Button> : null}
    </article>)}
  </section>;
}
