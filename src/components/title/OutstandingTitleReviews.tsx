import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { hasAdminCapability } from '../../services/adminAccessService';
import { titleVerificationService } from '../../services/titleVerificationService';
import type { Property, TitleVerification } from '../../types';
import { documentTypeLabel, titleStatusLabel } from '../../utils/titleVerification';

export function usePropertyTitleReviews(propertyId: string) {
  const { adminAccess, activeProfile, token } = useAuth();
  const canRead = hasAdminCapability(adminAccess, 'title_verification.read');
  const scope = JSON.stringify([propertyId, activeProfile?.id, adminAccess?.profileId]);
  const [result, setResult] = useState<{ scope: string; rows: TitleVerification[] | null } | null>(null);
  useEffect(() => {
    let current = true;
    if (!canRead || !token || !propertyId) return () => { current = false; };
    const load = async () => {
      try {
        const rows: TitleVerification[] = [];
        let page = 1;
        let pages = 1;
        do {
          const response = await titleVerificationService.listTitleVerifications({ propertyId, page, limit: 100 });
          if (!current) return;
          rows.push(...response.verifications);
          pages = response.pagination?.pages ?? 1;
        } while (++page <= pages);
        if (current) setResult({ scope, rows });
      } catch {
        if (current) setResult({ scope, rows: null });
      }
    };
    void load();
    return () => { current = false; };
  }, [canRead, token, propertyId, scope]);
  return { rows: canRead && token && result?.scope === scope ? result.rows : null, canRead };
}

export function TitleReviewNotice({ propertyId, rows, canRead, property }: {
  propertyId: string; rows: TitleVerification[] | null; canRead: boolean; property: Property;
}) {
  const pending = rows?.filter(row => row.status === 'pending' || row.status === 'under_review');
  // Safe property summaries may supply pending references when Legal inventory
  // is unavailable. A published summary alone never creates a pending notice.
  const references = pending === undefined && !canRead ? (property.titleDocumentReferences ?? []).filter(
    row => row.verificationStatus === 'pending' || row.verificationStatus === 'under_review',
  ) : [];
  if (!pending?.length && !references.length) return null;
  const queue = `/dashboard/admin/title-verifications?propertyId=${encodeURIComponent(propertyId)}`;
  return <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" role="status">
    <h3 className="font-bold">Title documents awaiting legal review</h3>
    <p className="mt-1">Legal verification is separate. You can approve or reject this listing independently.</p>
    <ul className="mt-3 space-y-2">
      {pending?.map(row => <li key={row.verificationId} className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{documentTypeLabel(row.documentType)}</span> · {titleStatusLabel(row.status)}
        {canRead ? <Link className="font-bold underline" to={`${queue}&verificationId=${encodeURIComponent(row.verificationId)}`}>Review</Link> : null}
      </li>)}
      {references.map((row, index) => <li key={row.publicReference || index}>
        {documentTypeLabel(row.documentType)} · {titleStatusLabel(row.verificationStatus)}
      </li>)}
    </ul>
    {canRead && references.length ? <Link className="mt-2 inline-block font-bold underline" to={queue}>Open title review queue</Link> : null}
  </section>;
}

export default function OutstandingTitleReviews({ property }: { property: Property }) {
  const propertyId = property._id || property.id || property.publicReference || '';
  const { rows, canRead } = usePropertyTitleReviews(propertyId);
  return <TitleReviewNotice propertyId={propertyId} property={property} rows={rows} canRead={canRead} />;
}
