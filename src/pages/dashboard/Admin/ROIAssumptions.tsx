import { useCallback, useEffect, useState } from 'react';
import AdminLayout from '../../../components/layout/AdminLayout';
import Card from '../../../components/ui/Card';
import Button from '../../../components/ui/Button';
import LoadingState from '../../../components/ui/LoadingState';
import AssumptionForm from '../../../components/roi/AssumptionForm';
import { roiErrorMessage, roiFieldErrors } from '../../../components/roi/roiAssumptions';
import { roiService, type ROIAssumptionsResponse, type SaveROIAssumptionsPayload } from '../../../services/roiService';

const AdminROIAssumptions = () => {
  const [data, setData] = useState<ROIAssumptionsResponse | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    setSaved(false);
    try {
      const next = await roiService.getAssumptions(signal);
      if (signal?.aborted) return;
      setData(next);
      setRevision((value) => value + 1);
      setFieldErrors({});
    } catch (loadError) {
      if (!signal?.aborted) setError(roiErrorMessage(loadError));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleSubmit = async (payload: SaveROIAssumptionsPayload) => {
    setSaving(true);
    setSaved(false);
    setError(null);
    setFieldErrors({});
    try {
      const next = await roiService.createAssumptions(payload);
      setData(next);
      setRevision((value) => value + 1);
      setSaved(true);
    } catch (saveError) {
      setError(roiErrorMessage(saveError));
      setFieldErrors(roiFieldErrors(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout>
      <section className="p-4 sm:p-8 space-y-6 max-w-7xl mx-auto">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-secondary font-bold">Admin Controls</p>
            <h1 className="text-3xl font-extrabold">ROI Assumptions</h1>
            <p className="text-sm text-secondary mt-1">Compare active assumptions with reported market observations before saving a new set.</p>
          </div>
          <Button variant="secondary" disabled={loading || saving} onClick={() => void load()}>{loading && data ? 'Refreshing...' : 'Refresh data'}</Button>
        </div>
        {loading && !data && <LoadingState label="Loading ROI assumptions..." />}
        {error && <div role="alert" className="rounded-lg bg-red-50 text-error p-4 text-sm">{error}</div>}
        {saved && <p role="status" className="rounded-lg bg-green-50 text-green-800 p-4">ROI assumptions saved. The server-confirmed values are now shown.</p>}
        {data && <>
          <div className="rounded-xl bg-surface-container-low p-4 space-y-2 text-sm" aria-live="polite">
            <p>{loading ? 'Refreshing; showing the previous response. ' : ''}Market data response refreshed: {data.marketDataRefreshedAt ? <time dateTime={data.marketDataRefreshedAt}>{data.marketDataRefreshedAt}</time> : 'Not supplied'}</p>
            <p>Active assumptions effective: {data.assumptions.effectiveDate ?? 'Not supplied'}</p>
            <p>Market observations are comparisons. An edited value becomes active only after a successful save.</p>
          </div>
          <Card className="p-4 sm:p-6"><AssumptionForm key={revision} data={data} saving={saving} refreshing={loading} serverErrors={fieldErrors} onSubmit={handleSubmit} /></Card>
        </>}
        {!loading && !data && <p className="text-sm text-secondary">No assumptions response is available. Refresh data to try again.</p>}
      </section>
    </AdminLayout>
  );
};

export default AdminROIAssumptions;
