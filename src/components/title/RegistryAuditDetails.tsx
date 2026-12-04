import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import Button from '../ui/Button';
import LoadingState from '../ui/LoadingState';
import { titleVerificationService } from '../../services/titleVerificationService';
import type { PublicRegistryRecord, RegistryIntegrity } from '../../types';
import { formatDateTime } from '../../utils/titleVerification';

interface RegistryAuditDetailsProps {
  publicVerificationId?: string | null;
}

const copy = async (value?: string | null) => {
  if (!value) return;
  await navigator.clipboard.writeText(value);
  toast.success('Copied.');
};

const CheckPill = ({ label, value }: { label: string; value?: boolean }) => (
  <div className={`rounded-lg border p-3 text-sm ${value === true ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : value === false ? 'border-red-200 bg-red-50 text-red-900' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
    <p className="text-xs font-bold uppercase tracking-widest opacity-70">{label}</p>
    <p className="mt-1 font-bold">{value === true ? 'Confirmed' : value === false ? 'Needs review' : 'Could not check'}</p>
  </div>
);

const ValueRow = ({ label, value }: { label: string; value?: string | number | null }) => (
  <div className="rounded-lg bg-surface-container-low p-3">
    <div className="flex items-center justify-between gap-3">
      <dt className="text-[10px] font-bold uppercase tracking-widest text-secondary">{label}</dt>
      {typeof value === 'string' && value ? <button className="text-[10px] font-bold text-primary hover:underline" onClick={() => void copy(value)}>Copy</button> : null}
    </div>
    <dd className="mt-1 break-all font-mono text-xs">{value ?? 'Not recorded'}</dd>
  </div>
);

const RegistryAuditDetails = ({ publicVerificationId }: RegistryAuditDetailsProps) => {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [record, setRecord] = useState<PublicRegistryRecord | null>(null);
  const [integrity, setIntegrity] = useState<RegistryIntegrity | null>(null);

  const load = async () => {
    if (!publicVerificationId || loading || record) return;
    setLoading(true);
    try {
      const [recordResponse, integrityResponse] = await Promise.all([
        titleVerificationService.getPublicRegistryRecord(publicVerificationId),
        titleVerificationService.getRegistryIntegrity(publicVerificationId),
      ]);
      setRecord(recordResponse.record);
      setIntegrity(integrityResponse);
    } catch (raw) {
      toast.error(raw instanceof Error ? raw.message : 'Unable to load registry audit details.');
    } finally {
      setLoading(false);
    }
  };

  if (!publicVerificationId) return null;

  return (
    <section className="rounded-xl border border-outline-variant/20 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold">Public Record Details</h3>
          <p className="mt-1 text-xs text-secondary">Review when this record was approved and published, and whether its details still match.</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            const next = !expanded;
            setExpanded(next);
            if (next) void load();
          }}
        >
          {expanded ? 'Hide Details' : 'Show Details'}
        </Button>
      </div>

      {expanded ? (
        <div className="mt-4 space-y-4">
          {loading ? <LoadingState label="Loading record details…" /> : null}
          {record ? (
            <>
              <dl className="grid gap-3">
                <ValueRow label="Public reference" value={record.publicVerificationId} />
                <ValueRow label="Verification page" value={record.publicVerificationUrl} />
                <ValueRow label="Approved" value={formatDateTime(record.approvedAt)} />
                <ValueRow label="Published" value={formatDateTime(record.publishedAt)} />
                {record.externalAnchor?.status && record.externalAnchor.status !== 'not_configured' && record.externalAnchor.status !== 'not_requested' ? <ValueRow label="External record check" value={record.externalAnchor.status === 'anchored' ? 'Completed' : record.externalAnchor.status === 'anchoring' ? 'In progress' : record.externalAnchor.status === 'pending' ? 'Pending' : record.externalAnchor.status === 'failed' ? 'Could not complete' : 'Status unavailable'} /> : null}
                {record.externalAnchor?.transactionUrl ? <ValueRow label="External record link" value={record.externalAnchor.transactionUrl} /> : null}
              </dl>

              <div className="grid gap-3 sm:grid-cols-3">
                <CheckPill label="Record details" value={integrity?.recordHashValid} />
                <CheckPill label="Approval signature" value={integrity?.signatureValid} />
                <CheckPill label="Earlier record link" value={integrity?.previousRecordLinkValid} />
              </div>

              <div className="flex flex-wrap gap-3">
                <Link className="font-bold text-primary hover:underline" to={`/title-verification/${record.publicVerificationId}`}>Open verification page</Link>
                <Link className="font-bold text-primary hover:underline" to="/title-registry/snapshots">View daily record checks</Link>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};

export default RegistryAuditDetails;
