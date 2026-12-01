import Card from '../ui/Card';
import { marketFields, type ROIAssumptions } from '../../services/roiService';
import { formatDate } from './roiFormatters';
import { assumptionLabels, formatAssumption, marketUnit } from './roiAssumptions';

interface ROIAssumptionsDisplayProps {
  assumptions: ROIAssumptions | null;
  loading?: boolean;
}

const ROIAssumptionsDisplay = ({ assumptions, loading = false }: ROIAssumptionsDisplayProps) => (
  <Card className="p-5 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-xs uppercase tracking-widest text-secondary font-bold">Current Assumptions</p>
        <h2 className="text-xl font-extrabold">ROI Defaults</h2>
      </div>
      <span className="text-xs text-secondary">Effective {formatDate(assumptions?.effectiveDate ?? undefined)}</span>
    </div>
    {loading ? <p role="status" className="text-sm text-secondary">Loading ROI assumptions...</p> : assumptions ? <>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {marketFields.map((field) => <div key={field} className="rounded-lg border border-outline-variant/10 bg-surface-container-lowest p-4">
          <p className="text-xs text-secondary uppercase tracking-wider">{assumptionLabels[field]}</p>
          <p className="text-lg font-black mt-1">{formatAssumption(assumptions[field], marketUnit(field))}</p>
        </div>)}
      </div>
      <section aria-label="Model parameters" className="border-t border-outline-variant/20 pt-4">
        <h3 className="font-bold text-sm">Model parameters</h3>
        <div className="flex flex-wrap gap-6 mt-2 text-sm">
          <p>Default Alpha: <strong>{formatAssumption(assumptions.defaultAlpha)}</strong></p>
          <p>Default Beta: <strong>{formatAssumption(assumptions.defaultBeta)}</strong></p>
        </div>
      </section>
    </> : <p className="text-sm text-secondary">No ROI assumptions are available yet.</p>}
  </Card>
);

export default ROIAssumptionsDisplay;
