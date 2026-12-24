import { Link } from 'react-router-dom';
import type {
  PropertyTitleVerificationStatus,
  PropertyTitleVerificationSummary,
  TitleVerificationStatus,
} from '../../types';
import { externalAnchorLabel, titleStatusClasses, titleStatusLabel } from '../../utils/titleVerification';

interface TitleDocumentVerificationItem {
  verificationStatus?: TitleVerificationStatus | PropertyTitleVerificationStatus | 'not_submitted';
  verified?: boolean;
}

interface TitleVerificationBadgeProps {
  summary?: PropertyTitleVerificationSummary | null;
  context?: 'public' | 'owner' | 'admin';
  documents?: TitleDocumentVerificationItem[];
  attachedDocumentCount?: number;
  fallbackStatus?: PropertyTitleVerificationStatus | 'not_uploaded' | 'not_submitted';
}

const TitleVerificationBadge = ({
  summary,
  context = 'public',
  documents,
  attachedDocumentCount = 0,
  fallbackStatus,
}: TitleVerificationBadgeProps) => {
  const summaryStatus = summary?.status ?? (fallbackStatus === 'not_uploaded' ? 'not_submitted' : fallbackStatus);
  const documentCount = documents?.length ?? 0;
  const documentStatuses = [...new Set(documents?.map(document => document.verificationStatus).filter(Boolean))];
  const singleDocumentStatus = documentStatuses.length === 1 && documents?.every(document => document.verificationStatus)
    ? documentStatuses[0] : undefined;
  const status = context !== 'public' && singleDocumentStatus && singleDocumentStatus !== 'not_submitted'
    ? singleDocumentStatus : summaryStatus;
  const hasAttachedDocument = context !== 'public' && Math.max(attachedDocumentCount, documentCount) > 0;
  const verifiedDocumentCount =
    documents?.filter((document) =>
      document.verificationStatus === 'approved' ||
      document.verificationStatus === 'published' ||
      (!document.verificationStatus && document.verified === true),
    ).length ?? 0;
  const hasDocumentAggregate = Boolean(documents?.some(document => document.verificationStatus || typeof document.verified === 'boolean'));
  const allDocumentsVerified =
    hasDocumentAggregate && verifiedDocumentCount === documentCount;
  const isVerified = status === 'approved' || status === 'published';
  const displayStatus = context === 'public' && !isVerified ? 'not_submitted' : status;
  const label = context !== 'public' && hasAttachedDocument && (!documentStatuses.length || documentStatuses.every(value => value === 'not_submitted'))
    && (!status || status === 'not_submitted')
    ? 'Title Document Attached'
    : context !== 'public' && hasAttachedDocument && singleDocumentStatus && singleDocumentStatus !== 'not_submitted'
    ? titleStatusLabel(singleDocumentStatus)
    : hasDocumentAggregate
    ? verifiedDocumentCount === 0
      ? documentCount === 1
        ? 'Title Document Not Verified'
        : `0 of ${documentCount} Title Documents Verified`
      : documentCount === 1
        ? 'Title Document Verified'
        : `${verifiedDocumentCount} of ${documentCount} Title Documents Verified`
    : context === 'public'
      ? isVerified ? (status === 'published' && summary?.badgeLabel ? titleStatusLabel(status) : 'Title Document Verified') : status ? 'Title Document Not Verified' : 'Title status unavailable'
      : hasAttachedDocument && (!status || status === 'not_submitted')
        ? 'Title Document Attached'
        : summary?.badgeLabel || (status ? titleStatusLabel(status) : 'Title status unavailable');
  const badgeStatus = hasDocumentAggregate && verifiedDocumentCount > 0
    ? allDocumentsVerified ? 'published' : 'approved'
    : displayStatus;
  const content = (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-black uppercase tracking-wide ${titleStatusClasses(badgeStatus)}`}>
      <span aria-hidden="true" className="material-symbols-outlined text-sm">
        {verifiedDocumentCount > 0 ? 'check_circle' : 'verified'}
      </span>
      {label}
    </span>
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === 'published' && summary?.status === 'published' &&
      summary?.publicVerificationId &&
      (!hasDocumentAggregate || documentCount === 1) ? (
        <Link to={`/title-verification/${summary.publicVerificationId}`} className="hover:opacity-85">
          {content}
        </Link>
      ) : (
        content
      )}
      {summary?.externalAnchorStatus === 'anchored' &&
      (!hasDocumentAggregate || documentCount === 1) ? (
        <span className="rounded-full bg-sky-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-sky-800">
          {externalAnchorLabel(summary.externalAnchorStatus)}
        </span>
      ) : null}
    </div>
  );
};

export default TitleVerificationBadge;
