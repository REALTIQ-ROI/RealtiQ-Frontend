import { useState, type FormEvent } from 'react';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { marketFields, type ROIAssumptionsResponse, type SaveROIAssumptionsPayload } from '../../services/roiService';
import MarketObservation from './MarketObservation';
import { assumptionLabels, formatAssumption, marketUnit } from './roiAssumptions';

interface AssumptionFormProps {
  data: ROIAssumptionsResponse;
  saving?: boolean;
  refreshing?: boolean;
  serverErrors?: Record<string, string>;
  onSubmit: (payload: SaveROIAssumptionsPayload) => Promise<void>;
}

const modelFields = ['defaultAlpha', 'defaultBeta'] as const;
const numericFields = [...marketFields, ...modelFields];
type FormField = keyof SaveROIAssumptionsPayload;

const AssumptionForm = ({ data, saving = false, refreshing = false, serverErrors = {}, onSubmit }: AssumptionFormProps) => {
  const [form, setForm] = useState<Record<FormField, string>>(() => ({
    ...Object.fromEntries(numericFields.map((field) => [field, data.assumptions[field] == null ? '' : String(data.assumptions[field])])),
    effectiveDate: data.assumptions.effectiveDate?.slice(0, 10) ?? '',
  } as Record<FormField, string>));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const update = (field: FormField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '' }));
  };
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    const payload: SaveROIAssumptionsPayload = {};
    for (const field of numericFields) {
      if (!form[field].trim()) continue;
      const value = Number(form[field]);
      if (!Number.isFinite(value)) nextErrors[field] = 'Enter a valid numeric value.';
      else if (field === 'usdNgn' && value <= 0) nextErrors[field] = 'USD/NGN must be greater than zero.';
      else payload[field] = value;
    }
    if (form.effectiveDate) payload.effectiveDate = form.effectiveDate;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    await onSubmit(payload);
  };
  return (
    <form className="space-y-6" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <fieldset disabled={saving || refreshing} className="space-y-6 min-w-0">
        <legend className="text-xl font-bold mb-2">Market assumptions</legend>
        <p className="text-sm text-secondary">Edit the values used by calculators and property scenarios. Leave a market field blank to use an available data source when you save. If no data source is available, enter a value yourself. Copying a source value changes only this draft.</p>
        {marketFields.map((field) => {
          const observation = data.marketValues[field];
          return (
            <section key={field} aria-label={assumptionLabels[field]} className="grid grid-cols-1 lg:grid-cols-2 gap-6 rounded-xl border border-outline-variant/30 p-4 sm:p-6">
              <div className="space-y-4 min-w-0">
                <h2 className="font-bold text-lg">{assumptionLabels[field]}</h2>
                <p>Active assumption: <strong>{formatAssumption(data.assumptions[field], marketUnit(field))}</strong></p>
                <p className="text-xs text-secondary">Active value source: {data.sourcesByField[field]?.replaceAll('_', ' ') ?? 'unavailable'}</p>
                <Input id={field} label={`Editable ${assumptionLabels[field]}`} type="number" step="any" value={form[field]} error={errors[field] || serverErrors[field]} aria-invalid={Boolean(errors[field] || serverErrors[field])} onChange={(event) => update(field, event.target.value)} />
                {observation?.status === 'available' && observation.value != null && Number.isFinite(observation.value) && (
                  <Button type="button" variant="secondary" onClick={() => update(field, String(observation.value))}>Use current source value</Button>
                )}
              </div>
              <div className="rounded-lg bg-surface-container-low p-4"><MarketObservation observation={observation} /></div>
            </section>
          );
        })}
        <section className="rounded-xl border border-outline-variant/30 p-4 sm:p-6 space-y-4" aria-label="Model parameters">
          <h2 className="text-xl font-bold">Model parameters</h2>
          <p className="text-sm text-secondary">Alpha and Beta are ROI model parameters, not market observations. Blank values use the model defaults: Alpha 15 and Beta 0.25.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {modelFields.map((field) => <Input key={field} id={field} label={assumptionLabels[field]} type="number" step="any" value={form[field]} error={errors[field] || serverErrors[field]} onChange={(event) => update(field, event.target.value)} />)}
          </div>
        </section>
        <Input id="effectiveDate" label="Effective date" type="date" value={form.effectiveDate} error={errors.effectiveDate || serverErrors.effectiveDate} onChange={(event) => update('effectiveDate', event.target.value)} />
        <Button type="submit">{saving ? 'Saving...' : 'Save Assumptions'}</Button>
      </fieldset>
    </form>
  );
};

export default AssumptionForm;
