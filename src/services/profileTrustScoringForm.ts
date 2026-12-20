import type { AdminPolicyJsonValue } from './adminPolicyService';

export const trustRoleSignals = {
  buyer: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes'],
  owner: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'titleQuality'],
  agency: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'titleQuality'],
  developer: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'titleQuality', 'handoverRecord'],
  inspection_partner: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'reportAcceptance', 'turnaround'],
  legal_partner: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'turnaround'],
  engineering_survey_partner: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'reportAcceptance', 'turnaround'],
  valuation_partner: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'turnaround'],
  buyers_agent: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'deals', 'dealTurnaround'],
  sellers_agent: ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'deals', 'dealTurnaround'],
} as const;

export type TrustRoleKind = keyof typeof trustRoleSignals;
export const trustRoleKinds = Object.keys(trustRoleSignals) as TrustRoleKind[];
export const trustRoleFields = [
  { key: 'minimumCompleted', label: 'Minimum completed activity', min: 1, max: 1_000_000 },
  { key: 'minimumQualifyingReviews', label: 'Minimum qualifying reviews', min: 0, max: 1_000_000 },
  { key: 'transactionTargetCount', label: 'Transaction target count', min: 1, max: 1_000_000 },
  { key: 'responseTargetHours', label: 'Response target (hours)', min: 1, max: 87_600 },
  { key: 'turnaroundTargetHours', label: 'Turnaround target (hours)', min: 1, max: 87_600 },
  { key: 'disputePenaltyPoints', label: 'Dispute penalty points', min: 0, max: 100 },
  { key: 'disputeDecayDays', label: 'Dispute decay (days)', min: 1, max: 36_500 },
  { key: 'titleTargetCount', label: 'Title target count', min: 1, max: 1_000_000 },
] as const;

const record = (v: unknown): Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
export const isTrustRoleKind = (v: unknown): v is TrustRoleKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(trustRoleSignals, v);

export function blankTrustRole(): Record<string, unknown> {
  return { kind: '', ...Object.fromEntries(trustRoleFields.map(({ key }) => [key, ''])), decayMode: '', weights: {} };
}

export function createTrustScoringDraft(value: unknown): Record<string, unknown> {
  const roles = record(value).roles;
  return { roles: Array.isArray(roles) ? roles.map((item) => {
    const row = record(item);
    const weights = record(row.weights);
    return {
      kind: typeof row.kind === 'string' ? row.kind : '',
      ...Object.fromEntries(trustRoleFields.map(({ key }) => [key, typeof row[key] === 'number' ? String(row[key]) : ''])),
      decayMode: row.disputeDecayDays === null ? 'none' : typeof row.disputeDecayDays === 'number' ? 'days' : '',
      weights: Object.fromEntries(Object.entries(weights).map(([key, v]) => [key, typeof v === 'number' ? String(v) : ''])),
    };
  }) : [] };
}

export function serializeTrustScoringDraft(draft: unknown): { value: AdminPolicyJsonValue | null; errors: string[] } {
  const rows = record(draft).roles;
  const errors: string[] = [];
  if (!Array.isArray(rows) || !rows.length) return { value: null, errors: ['Add at least one profile type.'] };
  const seen = new Set<string>();
  const integer = (v: unknown, min: number, max: number, label: string) => {
    const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : typeof v === 'number' ? v : NaN;
    if (!Number.isSafeInteger(n) || n < min || n > max) errors.push(label + ': enter a whole number from ' + min + ' to ' + max + '.');
    return n;
  };
  const roles = rows.map((item, index) => {
    const row = record(item);
    const prefix = 'Role ' + (index + 1);
    if (!isTrustRoleKind(row.kind)) { errors.push(prefix + ': select a supported profile type.'); return {}; }
    const kind = row.kind;
    if (seen.has(kind)) errors.push(prefix + ': profile type must be unique.');
    seen.add(kind);
    const fields: Record<string, number | null> = {};
    for (const field of trustRoleFields) {
      if (field.key === 'disputeDecayDays' && row.decayMode === 'none') fields[field.key] = null;
      else {
        if (field.key === 'disputeDecayDays' && row.decayMode !== 'days') errors.push(prefix + ': choose a dispute decay option.');
        fields[field.key] = integer(row[field.key], field.min, field.max, prefix + ' · ' + field.label);
      }
    }
    const input = record(row.weights);
    const weights: Record<string, number> = {};
    for (const signal of trustRoleSignals[kind]) weights[signal] = integer(input[signal], 0, 100, prefix + ' · ' + signal);
    if (Object.keys(input).some((key) => !(trustRoleSignals[kind] as readonly string[]).includes(key))) errors.push(prefix + ': remove unsupported weights.');
    if (!(weights.identity > 0 && weights.transactions > 0)) errors.push(prefix + ': identity and transactions must each have a positive weight.');
    if (Object.values(weights).reduce((a, b) => a + b, 0) !== 100) errors.push(prefix + ': weights must total 100.');
    return { kind, ...fields, weights };
  });
  return { value: errors.length ? null : { roles } as AdminPolicyJsonValue, errors };
}
