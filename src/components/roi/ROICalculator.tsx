import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { ApiRequestError } from '../../lib/axios';
import { roiErrorMessage, roiFieldErrors } from './roiAssumptions';
import Button from '../ui/Button';
import Card from '../ui/Card';
import Input from '../ui/Input';
import ModalPortal from '../ui/ModalPortal';
import BenchmarkCard from './BenchmarkCard';
import ROIAssumptionsDisplay from './ROIAssumptionsDisplay';
import ROIResultsCard from './ROIResultsCard';
import {
  roiService,
  type MarketBenchmark,
  type ROIAssumptions,
  type ROICalculationInputs,
  type ROICalculationResults,
} from '../../services/roiService';
import { propertyRouteReference, type Property } from '../../types';
import { formatNaira } from './roiFormatters';

interface ROICalculatorProps {
  property?: Property | null;
  onScenarioSaved?: () => void;
}

type ROIFormErrors = Partial<Record<keyof ROICalculationInputs, string>>;

const currentMonth = new Date().toISOString().slice(0, 7);
const futureMonth = new Date(new Date().setFullYear(new Date().getFullYear() + 3)).toISOString().slice(0, 7);

const defaultInputs: ROICalculationInputs = {
  cost: 0,
  startDate: currentMonth,
  endDate: futureMonth,
  targetUsd: 0,
};

const numericFields: Array<keyof ROICalculationInputs> = [
  'cost',
  'inflation',
  'mmf',
  'mpr',
  'usdNgn',
  'entryUsdNgn',
  'usInflation',
  'usTreasury',
  'alpha',
  'beta',
  'targetUsd',
];

const fieldLabels: Record<keyof ROICalculationInputs, string> = {
  cost: 'Property Cost',
  startDate: 'Start Month',
  endDate: 'End Month',
  inflation: 'Inflation',
  mmf: 'Zenith Money Market Fund yield',
  mpr: 'MPR',
  usdNgn: 'Current USD/NGN',
  entryUsdNgn: 'Entry USD/NGN',
  usInflation: 'US Inflation',
  usTreasury: 'US Treasury',
  alpha: 'Alpha',
  beta: 'Beta',
  targetUsd: 'Target USD',
};

const overridePlaceholders: Partial<Record<keyof ROICalculationInputs, string>> = {
  inflation: 'Use saved inflation',
  mmf: 'Use saved fund yield',
  mpr: 'Use saved policy rate',
  usdNgn: 'Use current exchange rate',
  entryUsdNgn: 'Use current exchange rate',
  usInflation: 'Use saved U.S. inflation',
  usTreasury: 'Use saved Treasury yield',
  alpha: 'Use default Alpha',
  beta: 'Use default Beta',
};

const buildInputs = (property?: Property | null): ROICalculationInputs => ({
  ...defaultInputs,
  cost: property?.price ?? defaultInputs.cost,
});

const buildCoreInputText = (property?: Property | null) => ({
  cost: property?.price == null ? '' : String(property.price),
  targetUsd: '',
});

const ROICalculator = ({ property, onScenarioSaved }: ROICalculatorProps) => {
  const [assumptions, setAssumptions] = useState<ROIAssumptions | null>(null);
  const [inputs, setInputs] = useState<ROICalculationInputs>(() => buildInputs(property));
  const [coreInputText, setCoreInputText] = useState(() => buildCoreInputText(property));
  const [results, setResults] = useState<ROICalculationResults | null>(null);
  const [benchmark, setBenchmark] = useState<MarketBenchmark | null>(null);
  const [errors, setErrors] = useState<ROIFormErrors>({});
  const [loadingAssumptions, setLoadingAssumptions] = useState(true);
  const [calculating, setCalculating] = useState(false);
  const [loadingBenchmark, setLoadingBenchmark] = useState(false);
  const [saving, setSaving] = useState(false);
  const [assumptionOverridesOpen, setAssumptionOverridesOpen] = useState(false);
  const [requestError, setRequestError] = useState<unknown>(null);
  const targetEdited = useRef(false);

  useEffect(() => {
    if (!assumptionOverridesOpen) return;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAssumptionOverridesOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [assumptionOverridesOpen]);

  useEffect(() => {
    let active = true;
    const loadAssumptions = async () => {
      setLoadingAssumptions(true);
      try {
        const nextAssumptions = await roiService.getAssumptions();
        if (!active) return;
        setAssumptions(nextAssumptions.assumptions);
        const rate = nextAssumptions.assumptions.usdNgn;
        if (!targetEdited.current && property?.price && rate != null && Number.isFinite(rate) && rate > 0) {
          const targetUsd = Math.round(property.price / rate);
          setInputs((current) => ({ ...current, targetUsd }));
          setCoreInputText((current) => ({ ...current, targetUsd: String(targetUsd) }));
        }
      } catch (error) {
        if (!active) return;
        setRequestError(error);
        toast.error(error instanceof Error ? error.message : 'Unable to load ROI assumptions.');
      } finally {
        if (active) setLoadingAssumptions(false);
      }
    };
    void loadAssumptions();
    return () => {
      active = false;
    };
  }, [property]);

  const hasResults = useMemo(() => results !== null, [results]);

  const updateNumber = (field: keyof ROICalculationInputs, value: string) => {
    if (field === 'targetUsd') targetEdited.current = true;
    if (field === 'cost' || field === 'targetUsd') {
      setCoreInputText((current) => ({ ...current, [field]: value }));
    }
    setInputs((current) => ({ ...current, [field]: value.trim() === '' && !['cost', 'targetUsd'].includes(field) ? undefined : Number(value) }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setResults(null);
  };

  const updateDate = (field: keyof ROICalculationInputs, value: string) => {
    setInputs((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setResults(null);
  };

  const validate = () => {
    const nextErrors: ROIFormErrors = {};
    numericFields.forEach((field) => {
      if (inputs[field] === undefined) return;
      const value = Number(inputs[field]);
      if (!Number.isFinite(value)) nextErrors[field] = `${fieldLabels[field]} must be a number.`;
      if (['cost', 'usdNgn', 'entryUsdNgn'].includes(field) && value <= 0) {
        nextErrors[field] = `${fieldLabels[field]} must be greater than zero.`;
      }
      if (field === 'targetUsd' && value < 0) {
        nextErrors[field] = 'Target USD cannot be negative.';
      }
    });
    if (!inputs.startDate) nextErrors.startDate = 'Start month is required.';
    if (!inputs.endDate) nextErrors.endDate = 'End month is required.';
    if (inputs.startDate && inputs.endDate && inputs.endDate <= inputs.startDate) {
      nextErrors.endDate = 'End month must be after start month.';
    }
    const [startYear, startMonth] = inputs.startDate.split('-').map(Number);
    const [endYear, endMonth] = inputs.endDate.split('-').map(Number);
    if ((endYear - startYear) * 12 + endMonth - startMonth > 60) nextErrors.endDate = 'The calculation horizon cannot exceed 60 months.';
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleCalculate = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!validate()) return;
    setCalculating(true);
    setRequestError(null);
    setResults(null);
    try {
      const nextResults = await roiService.calculate(inputs);
      setResults(nextResults);
      toast.success('ROI calculation complete.');
    } catch (error) {
      setRequestError(error);
      setErrors(roiFieldErrors(error));
      toast.error(error instanceof Error ? error.message : 'Unable to calculate ROI.');
    } finally {
      setCalculating(false);
    }
  };

  const handleBenchmark = async () => {
    setLoadingBenchmark(true);
    try {
      const nextBenchmark = await roiService.getMarketBenchmark({
        location: property?.location,
        propertyType: property?.propertyType,
      });
      setBenchmark(nextBenchmark);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to load market benchmark.');
    } finally {
      setLoadingBenchmark(false);
    }
  };

  const handleSaveScenario = async () => {
    const propertyReference = propertyRouteReference(property);
    if (!propertyReference) {
      toast.error('Open a property ROI calculator to save this scenario.');
      return;
    }
    if (!validate()) return;

    setSaving(true);
    setRequestError(null);
    try {
      await roiService.savePropertyScenario(propertyReference, {
        source: 'property_detail',
        inputs,
      });
      toast.success('ROI scenario saved.');
      onScenarioSaved?.();
    } catch (error) {
      setRequestError(error);
      setErrors(roiFieldErrors(error));
      toast.error(error instanceof Error ? error.message : 'Unable to save ROI scenario.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <ROIAssumptionsDisplay assumptions={assumptions} loading={loadingAssumptions} />
      {requestError != null && <div role="alert" className="rounded-xl bg-red-50 text-error p-4 space-y-2">
        <p>{roiErrorMessage(requestError)}</p>
        {requestError instanceof ApiRequestError && requestError.code === 'FEATURE_ROI_MARKET_DATA_UNAVAILABLE' && <p>Provide the missing values below or ask an authorized admin to <Link className="underline font-bold" to="/dashboard/admin/roi-assumptions">review ROI assumptions</Link>.</p>}
      </div>}

      <div className="grid grid-cols-1 xl:grid-cols-[1.15fr_0.85fr] gap-6">
        <Card className="overflow-hidden">
          <div className="bg-primary text-on-primary p-6 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.22em] text-on-primary/70 font-bold">Investment Tool</p>
              <h1 className="text-3xl font-extrabold tracking-tight mt-2">ROI Calculator</h1>
              <p className="text-sm text-on-primary/75 mt-2 max-w-2xl">
                Calculate ROI targets from admin-managed market assumptions and currency expectations.
              </p>
            </div>
            {property ? (
              <div className="text-sm text-on-primary/80 md:text-right">
                <p className="font-bold text-on-primary">{property.title}</p>
                <p>{formatNaira(property.price)}</p>
              </div>
            ) : null}
          </div>

          <form className="p-6 space-y-6" onSubmit={(event) => void handleCalculate(event)}>
            <section>
              <h2 className="text-xl font-bold mb-4">Core Inputs</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input id="cost" label="Property Cost" type="number" min="0" step="any" placeholder="Enter property cost" value={coreInputText.cost} error={errors.cost} onChange={(event) => updateNumber('cost', event.target.value)} />
                <Input id="targetUsd" label="Target USD" type="number" min="0" step="any" placeholder="Enter target in USD" value={coreInputText.targetUsd} error={errors.targetUsd} onChange={(event) => updateNumber('targetUsd', event.target.value)} />
                <Input id="startDate" label="Start Month" type="month" value={inputs.startDate} error={errors.startDate} onChange={(event) => updateDate('startDate', event.target.value)} />
                <Input id="endDate" label="End Month" type="month" value={inputs.endDate} error={errors.endDate} onChange={(event) => updateDate('endDate', event.target.value)} />
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant p-4">
                <p className="text-sm text-secondary">The calculator uses the saved market assumptions unless you choose temporary values for this calculation.</p>
                <Button type="button" variant="secondary" onClick={() => setAssumptionOverridesOpen(true)}>Override assumptions</Button>
              </div>
            </section>

            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={calculating}>
                {calculating ? 'Calculating...' : hasResults ? 'Recalculate ROI' : 'Calculate ROI'}
              </Button>
              <Button type="button" variant="secondary" onClick={() => void handleBenchmark()} disabled={loadingBenchmark}>
                {loadingBenchmark ? 'Loading Benchmark...' : 'Load Benchmark'}
              </Button>
              {property ? (
                <Button type="button" variant="ghost" onClick={() => void handleSaveScenario()} disabled={saving}>
                  {saving ? 'Saving...' : 'Save ROI Scenario'}
                </Button>
              ) : null}
            </div>
          </form>
        </Card>

        <div className="space-y-6">
          <ROIResultsCard results={results} loading={calculating} />
          <BenchmarkCard benchmark={benchmark} propertyPrice={property?.price ?? inputs.cost} loading={loadingBenchmark} />
        </div>
      </div>

      {assumptionOverridesOpen ? <ModalPortal>
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAssumptionOverridesOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="roi-assumption-overrides-title" aria-describedby="roi-assumption-overrides-description" className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-surface p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="roi-assumption-overrides-title" className="text-xl font-bold">Override assumptions</h2>
                <p id="roi-assumption-overrides-description" className="mt-2 text-sm text-secondary">Leave a value blank to use the saved assumption or available market observation. Entry USD/NGN defaults to the resolved current rate. Alpha and Beta are model parameters.</p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setAssumptionOverridesOpen(false)} aria-label="Close assumption overrides">Close</Button>
            </div>
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {numericFields.filter((field) => !['cost', 'targetUsd'].includes(field)).map((field) => (
                <Input
                  key={field}
                  id={field}
                  label={fieldLabels[field]}
                  placeholder={overridePlaceholders[field]}
                  type="number"
                  step="any"
                  min={['usdNgn', 'entryUsdNgn'].includes(field) ? 0 : undefined}
                  value={inputs[field] ?? ''}
                  error={errors[field]}
                  onChange={(event) => updateNumber(field, event.target.value)}
                />
              ))}
            </div>
            <div className="mt-6 flex justify-end">
              <Button type="button" onClick={() => setAssumptionOverridesOpen(false)}>Done</Button>
            </div>
          </section>
        </div>
      </ModalPortal> : null}
    </div>
  );
};

export default ROICalculator;
