import { useEffect, useState, type FormEvent } from 'react';
import type { ReviewTitleVerificationInput } from '../../services/titleVerificationService';

type Option = { key: string; label: string };
export interface LegalProvenancePolicy { revision: number; sources: Option[]; checks: Option[] }
export type ProvenanceField = 'legalProvenance' | 'sourceKey' | 'checkedKeys' | 'checkedAt' | 'sourceReference';
export type ProvenanceErrors = Partial<Record<ProvenanceField, string>>;
export type LegalProvenance = NonNullable<ReviewTitleVerificationInput['legalProvenance']>;

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export function parseLegalProvenancePolicy(snapshot: { state: string; revision: number; value: unknown }): LegalProvenancePolicy | null {
  if (snapshot.state !== 'configured' || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1 || !record(snapshot.value)) return null;
  const options = (value: unknown): Option[] | null => {
    if (!Array.isArray(value) || !value.length || !value.every(item => record(item) && typeof item.key === 'string' && item.key.trim() && typeof item.label === 'string' && item.label.trim())) return null;
    const result = value as Option[];
    return new Set(result.map(item => item.key)).size === result.length ? result : null;
  };
  const sources = options(snapshot.value.sources), checks = options(snapshot.value.checks);
  return sources && checks ? { revision: snapshot.revision, sources, checks } : null;
}

export function validateLegalProvenance(policy: LegalProvenancePolicy, sourceKey: string, checkedKeys: string[], checkedAt: string, sourceReference: string):
  { value?: LegalProvenance; errors: ProvenanceErrors } {
  const errors: ProvenanceErrors = {};
  if (!policy.sources.some(item => item.key === sourceKey)) errors.sourceKey = 'Choose an approved Legal source.';
  if (!checkedKeys.length || new Set(checkedKeys).size !== checkedKeys.length || checkedKeys.some(key => !policy.checks.some(item => item.key === key))) errors.checkedKeys = 'Select at least one current check you performed.';
  // Accept UTC timestamps with or without fractional seconds.
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?Z?$/.exec(checkedAt);
  const normalized = match ? `${match[1]}:${match[2] ?? '00'}.${(match[3] ?? '').padEnd(3, '0')}Z` : '';
  const time = Date.parse(normalized);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== normalized) errors.checkedAt = 'Enter a valid check date and time.';
  else if (time > Date.now()) errors.checkedAt = 'The check time is in the future. Choose the time the check was performed.';
  const reference = sourceReference.trim();
  if (!reference || sourceReference.length > 240 || /[\u0000-\u001f\u007f]/.test(sourceReference)) errors.sourceReference = 'Enter a source reference of 1–240 characters without control characters.';
  return Object.keys(errors).length ? { errors } : {
    errors, value: { sourceKey, checkedKeys: [...checkedKeys], checkedAt: new Date(time).toISOString(), sourceReference: reference },
  };
}

// datetime-local has no timezone. Interpret it in the browser's local zone
// and reject calendar rollover or a nonexistent daylight-saving time.
export function localCheckTimeToUtc(value: string): string {
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/.exec(value);
  if (!match) return '';
  const [, y, m, d, h, min, sec = '00', fraction = ''] = match;
  const parts = [Number(y), Number(m) - 1, Number(d), Number(h), Number(min), Number(sec), Number(fraction.padEnd(3, '0'))];
  const date = new Date(parts[0], parts[1], parts[2], parts[3], parts[4], parts[5], parts[6]);
  if (date.getFullYear() !== parts[0] || date.getMonth() !== parts[1] || date.getDate() !== parts[2] ||
      date.getHours() !== parts[3] || date.getMinutes() !== parts[4] || date.getSeconds() !== parts[5] || date.getMilliseconds() !== parts[6]) return '';
  return date.toISOString();
}

export default function TitleLegalProvenanceForm({ policy, serverErrors, onSubmit, onCancel, busy }: {
  policy: LegalProvenancePolicy; serverErrors: ProvenanceErrors; onSubmit: (value: LegalProvenance, notes: string) => void; onCancel: () => void; busy: boolean;
}) {
  const [source, setSource] = useState('');
  const [checks, setChecks] = useState<string[]>([]);
  const [time, setTime] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<ProvenanceErrors>({});
  const shown = { ...serverErrors, ...errors };
  useEffect(() => {
    const first = Object.keys(serverErrors)[0];
    if (first) document.getElementById('title-legal-' + first)?.focus();
  }, [serverErrors]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const result = validateLegalProvenance(policy, source, checks, localCheckTimeToUtc(time), reference);
    setErrors(result.errors);
    const first = Object.keys(result.errors)[0];
    if (first) { document.getElementById('title-legal-' + first)?.focus(); return; }
    if (result.value) onSubmit(result.value, notes.trim());
  };
  const fieldError = (field: ProvenanceField) => shown[field] ? <p id={'title-legal-error-' + field} className="text-sm text-red-700" role="alert">{shown[field]}</p> : null;
  const fieldProps = (field: ProvenanceField) => ({
    id: 'title-legal-' + field, 'aria-invalid': Boolean(shown[field]), 'aria-describedby': shown[field] ? 'title-legal-error-' + field : undefined,
  });
  const clear = (field: ProvenanceField) => setErrors(previous => ({ ...previous, [field]: undefined }));
  const inputClass = 'w-full rounded-lg border border-outline-variant px-3 py-2';
  return <form onSubmit={submit} className="space-y-4 rounded-xl border border-outline-variant/30 p-4" autoComplete="off">
    <h3 className="font-bold">Legal approval details</h3>
    <div id="title-legal-legalProvenance" tabIndex={-1}>{fieldError('legalProvenance')}</div>
    <fieldset disabled={busy} className="space-y-4">
    <div className="space-y-1">
      <label htmlFor="title-legal-sourceKey" className="font-semibold">Legal source</label>
      <select {...fieldProps('sourceKey')} className={inputClass} value={source} onChange={e => { setSource(e.target.value); clear('sourceKey'); }}>
        <option value="">Select a source</option>{policy.sources.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select>{fieldError('sourceKey')}
    </div>
    <fieldset className="space-y-2">
      <legend className="font-semibold">Checks performed</legend>
      <div {...fieldProps('checkedKeys')} tabIndex={-1}>
        {policy.checks.map(item => <label key={item.key} className="flex items-start gap-2 py-1">
          <input type="checkbox" checked={checks.includes(item.key)} onChange={e => { setChecks(old => e.target.checked ? [...old, item.key] : old.filter(key => key !== item.key)); clear('checkedKeys'); }} />
          <span>{item.label}</span>
        </label>)}
      </div>{fieldError('checkedKeys')}
    </fieldset>
    <div className="space-y-1">
      <label htmlFor="title-legal-checkedAt" className="font-semibold">Check date and time (local time)</label>
      <input {...fieldProps('checkedAt')} type="datetime-local" step="1" className={inputClass} value={time} onChange={e => { setTime(e.target.value); clear('checkedAt'); }} />{fieldError('checkedAt')}
      <p className="text-xs text-secondary">Time zone: {Intl.DateTimeFormat().resolvedOptions().timeZone}. Saved in UTC.</p>
    </div>
    <div className="space-y-1">
      <label htmlFor="title-legal-sourceReference" className="font-semibold">Private source reference</label>
      <input {...fieldProps('sourceReference')} className={inputClass} maxLength={240} value={reference} onChange={e => { setReference(e.target.value); clear('sourceReference'); }} />
      <p className="text-xs text-secondary">Enter the registry docket or internal case reference.</p>{fieldError('sourceReference')}
    </div>
    <label className="block space-y-1"><span className="font-semibold">Review notes (optional)</span>
      <textarea className={inputClass} value={notes} onChange={e => setNotes(e.target.value)} /></label>
    <div className="flex flex-wrap gap-3">
      <button type="submit" disabled={busy} className="rounded-lg bg-primary px-4 py-2 font-bold text-on-primary disabled:opacity-50">Confirm approval</button>
      <button type="button" onClick={onCancel} className="rounded-lg border px-4 py-2">Cancel</button>
    </div>
    </fieldset>
  </form>;
}
