import type { ROIMarketObservation } from '../../services/roiService';
import { formatAssumption, safeSourceUrl } from './roiAssumptions';

const MarketObservation = ({ observation }: { observation: ROIMarketObservation | undefined }) => {
  if (!observation) return <p className="text-sm text-secondary">Market observation unavailable.</p>;
  const sourceUrl = safeSourceUrl(observation.sourceUrl);
  const statusLabel = { available: 'Available', stale: 'Stale — last known value', unavailable: 'Unavailable' }[observation.status];
  return (
    <div className="space-y-2 text-sm min-w-0 break-words">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{observation.label}</h3>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${observation.status === 'available' ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-900'}`}>{statusLabel}</span>
      </div>
      <p className="text-lg font-bold">
        {observation.status === 'stale' ? 'Last known value: ' : 'Current source value: '}
        {observation.status === 'unavailable' ? 'Unavailable' : formatAssumption(observation.value, observation.unit)}
      </p>
      <p>Provider: {observation.provider?.replaceAll('_', ' ') || 'Not supplied'}</p>
      {sourceUrl ? <a className="text-primary underline" href={sourceUrl} target="_blank" rel="noopener noreferrer">View source</a> : <p>Source link not available.</p>}
      {observation.series && <p>Series: {observation.series}</p>}
      <p>Reporting period: {observation.effectiveAt ? <time dateTime={observation.effectiveAt}>{observation.effectiveAt}</time> : 'Source did not provide a reporting period.'}</p>
      <p>Fetched: {observation.fetchedAt ? <time dateTime={observation.fetchedAt}>{observation.fetchedAt}</time> : 'No successful fetch reported.'}</p>
      {observation.attemptedAt && <p>Last attempted: <time dateTime={observation.attemptedAt}>{observation.attemptedAt}</time></p>}
      {observation.sourceNote && <p className="text-secondary">{observation.sourceNote}</p>}
      {observation.status === 'stale' && <p className="text-amber-900">This observation is stale and is not offered as a current default.</p>}
      {observation.reasonCode && /^[A-Z0-9_]+$/.test(observation.reasonCode) && <p className="text-xs text-secondary">Reason: {observation.reasonCode}</p>}
    </div>
  );
};

export default MarketObservation;
