import type { TitleDocumentRecord } from '../../types';
import { documentTypeLabel } from '../../utils/titleVerification';

export function AttachedTitleDocuments({ documents }: { documents?: TitleDocumentRecord[] }) {
  if (!documents?.length) return null;
  return <section className="my-6 rounded-xl border border-outline-variant/20 bg-white p-5" aria-label="Attached title documents">
    <h2 className="font-bold">Attached title documents</h2>
    <ul className="mt-2 space-y-1 text-sm">{documents.map((document, index) =>
      <li key={document.publicReference ?? document._id ?? index}>{documentTypeLabel(document.documentType)}{document.publicReference ? ` · ${document.publicReference}` : ''}</li>)}</ul>
    <p className="mt-2 text-xs text-secondary">Attachment does not confirm legal approval. Review status and access are managed in the document vault.</p>
  </section>;
}
