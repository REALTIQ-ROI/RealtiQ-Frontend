import { blankTrustRole, isTrustRoleKind, trustRoleFields, trustRoleKinds, trustRoleSignals } from '../../services/profileTrustScoringForm';

const label = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
const inputClass = 'mt-1 block w-full rounded-lg border border-outline-variant/40 bg-white px-3 py-2 text-sm font-normal';
const record = (v: unknown): Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const invalidInteger = (value: unknown, min: number, max: number) => {
  const text = String(value ?? '').trim();
  return text !== '' && (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < min || Number(text) > max);
};

export default function ProfileTrustScoringEditor({ value, onChange, disabled }: {
  value: Record<string, unknown>; onChange: (path: Array<string | number>, value: unknown) => void; disabled?: boolean;
}) {
  const roles = Array.isArray(value.roles) ? value.roles.map(record) : [];
  const update = (index: number, patch: Record<string, unknown>) => onChange(['roles'], roles.map((row, i) => i === index ? { ...row, ...patch } : row));
  return <fieldset disabled={disabled} className="space-y-4">
    <legend className="text-lg font-bold">Scoring rules by profile type</legend>
    <p className="text-sm text-secondary">Enter approved rules for each applicable profile type. Signal weights must total 100; identity and transactions must have positive weights.</p>
    {roles.map((row, index) => {
      const kind = isTrustRoleKind(row.kind) ? row.kind : null;
      const weights = record(row.weights);
      const total = kind ? trustRoleSignals[kind].reduce((sum, key) => sum + (String(weights[key] ?? '').trim() ? Number(weights[key]) || 0 : 0), 0) : 0;
      return <section key={index} className="space-y-4 rounded-xl border border-outline-variant/30 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3"><h3 className="font-bold">Profile rule {index + 1}</h3><button type="button" className="text-sm font-bold text-primary" onClick={() => onChange(['roles'], roles.filter((_, i) => i !== index))}>Remove</button></div>
        <label className="block text-sm font-semibold">Profile type
          <select className={inputClass} value={String(row.kind ?? '')} onChange={(e) => update(index, { kind: e.target.value, weights: {} })}>
            <option value="">Select a profile type</option>
            {trustRoleKinds.map((option) => <option key={option} value={option} disabled={roles.some((r, i) => i !== index && r.kind === option)}>{label(option)}</option>)}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{trustRoleFields.map((field) => field.key === 'disputeDecayDays'
          ? <div key={field.key}><label className="block text-sm font-semibold">Dispute decay
            <select className={inputClass} value={String(row.decayMode ?? '')} onChange={(e) => update(index, { decayMode: e.target.value, disputeDecayDays: '' })}>
              <option value="">Choose an option</option><option value="none">No decay</option><option value="days">After a number of days</option>
            </select></label>
            {row.decayMode === 'days' ? <label className="mt-2 block text-sm">Days (1–36,500)<input type="number" min={1} max={36500} step={1} className={inputClass} value={String(row.disputeDecayDays ?? '')} onChange={(e) => update(index, { disputeDecayDays: e.target.value })} /></label> : null}
          </div>
          : <label key={field.key} className="block text-sm font-semibold">{field.label}
            <input type="number" min={field.min} max={field.max} step={1} className={inputClass} value={String(row[field.key] ?? '')} onChange={(e) => update(index, { [field.key]: e.target.value })} />
            <span className="mt-1 block text-xs font-normal text-secondary">{field.min.toLocaleString()}–{field.max.toLocaleString()}</span>
            {invalidInteger(row[field.key], field.min, field.max) ? <span className="block text-xs text-red-700">Enter a whole number in this range.</span> : null}
          </label>)}</div>
        {kind ? <div className="space-y-2"><h4 className="font-bold">Signal weights</h4>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{trustRoleSignals[kind].map((signal) => <label key={signal} className="block text-sm font-semibold">{label(signal)}
            <input type="number" min={0} max={100} step={1} className={inputClass} value={String(weights[signal] ?? '')} onChange={(e) => update(index, { weights: { ...weights, [signal]: e.target.value } })} />
            {invalidInteger(weights[signal], 0, 100) ? <span className="block text-xs text-red-700">Enter a whole number from 0 to 100.</span> : null}
          </label>)}</div>
          <p role="status" className={'text-sm font-semibold ' + (total === 100 ? 'text-emerald-700' : 'text-amber-800')}>Weight total: {total} / 100</p>
        </div> : null}
      </section>;
    })}
    <button type="button" disabled={roles.length >= trustRoleKinds.length} className="rounded-lg border px-4 py-2 text-sm font-bold text-primary disabled:opacity-50" onClick={() => onChange(['roles'], [...roles, blankTrustRole()])}>Add profile type</button>
  </fieldset>;
}
