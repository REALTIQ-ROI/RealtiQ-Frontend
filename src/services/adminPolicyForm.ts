import type { AdminPolicyField, AdminPolicyKey } from './adminPolicyRegistry';
import type { AdminPolicyJsonValue } from './adminPolicyService';
import { validateFeeSchedule } from './feeScheduleCatalog';
import { PARTNER_PAYMENT_TERMS, PARTNER_SERVICE_DEFINITIONS } from './partnerServiceTermsCatalog';

export type PolicyDraftValue = unknown;
export type PolicyDraftPath = Array<string | number>;
export const POLICY_NULL_SENTINEL = '__realtIQ_policy_null__';
export const POLICY_VALUE_SENTINEL = '__realtIQ_policy_value__';

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const asArray = (value: unknown): unknown[] | null => Array.isArray(value) ? value : null;

type PolicyMoney = NonNullable<AdminPolicyField['money']>;
const supportedCurrency = (currency: string | undefined): currency is 'NGN' | 'USD' => currency === 'NGN' || currency === 'USD';
const currencyFromRecord = (record: Record<string, unknown>, inherited?: string) =>
  typeof record.currency === 'string' ? record.currency : inherited;
const resolvedCurrency = (money: PolicyMoney | undefined, currency?: string) => money?.fixedCurrency ?? currency;

/** Convert a backend minor-unit value to the major-unit text used by policy forms. */
export const minorAmountToMajorInput = (amountMinor: number, currency: string, money: PolicyMoney = {}): string => {
  if (!Number.isSafeInteger(amountMinor)) return '';
  const wholeNaira = money.wholeNaira === true && currency === 'NGN';
  const amount = BigInt(amountMinor);
  const whole = amount / 100n;
  const fraction = String(amount % 100n).padStart(2, '0');
  if (wholeNaira && fraction === '00') return String(whole);
  return `${whole}.${fraction}`;
};

const majorAmountToMinor = (draft: unknown, currency: string, money: PolicyMoney): number | null => {
  if (!supportedCurrency(currency)) return null;
  const text = typeof draft === 'string' || typeof draft === 'number' ? String(draft).trim() : '';
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const fraction = (match[2] ?? '').padEnd(2, '0');
  if (money.wholeNaira === true && currency === 'NGN' && BigInt(fraction) !== 0n) return null;
  const minor = BigInt(match[1]) * 100n + BigInt(fraction);
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(minor);
};

/** Converts only schema-marked monetary fields for read-only policy summaries. */
export const policyMoneyValuesForDisplay = (
  fields: readonly AdminPolicyField[],
  value: AdminPolicyJsonValue | null,
): AdminPolicyJsonValue | null => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const displayField = (field: AdminPolicyField, current: AdminPolicyJsonValue | undefined, currency?: string): AdminPolicyJsonValue | undefined => {
    if (current === undefined) return undefined;
    if (field.type === 'object' && typeof current === 'object' && current !== null && !Array.isArray(current)) {
      const record = current as Record<string, AdminPolicyJsonValue>;
      const activeCurrency = currencyFromRecord(record, currency);
      const output: Record<string, AdminPolicyJsonValue> = { ...record };
      for (const child of field.fields ?? []) {
        const displayed = displayField(child, record[child.key], activeCurrency);
        if (displayed !== undefined) output[child.key] = displayed;
      }
      return output;
    }
    if (field.type === 'array' && Array.isArray(current) && field.item) {
      return current.map((item) => displayField(field.item!, item, currency) ?? null);
    }
    if (field.money && typeof current === 'number') {
      const activeCurrency = resolvedCurrency(field.money, currency);
      if (activeCurrency && supportedCurrency(activeCurrency)) return `${activeCurrency} ${minorAmountToMajorInput(current, activeCurrency, field.money)}`;
    }
    return current;
  };
  const source = value as Record<string, AdminPolicyJsonValue>;
  const currency = currencyFromRecord(source);
  const output: Record<string, AdminPolicyJsonValue> = { ...source };
  for (const field of fields) {
    const displayed = displayField(field, source[field.key], currency);
    if (displayed !== undefined) output[field.key] = displayed;
  }
  return output;
};

const blankField = (field: AdminPolicyField): unknown => {
  if (field.type === 'object') return Object.fromEntries((field.fields ?? []).filter((child) => child.required !== false).map((child) => [child.key, blankField(child)]));
  if (field.type === 'array') return [];
  return '';
};

export const createPolicyFieldDraft = (field: AdminPolicyField): unknown => blankField(field);

const draftField = (field: AdminPolicyField, source: unknown, hasSource: boolean, currency?: string): unknown => {
  if (!hasSource) return blankField(field);
  if (field.type === 'object') {
    const sourceRecord = asRecord(source) ?? {};
    const activeCurrency = currencyFromRecord(sourceRecord, currency);
    return Object.fromEntries((field.fields ?? [])
      .filter((child) => child.required !== false || Object.prototype.hasOwnProperty.call(sourceRecord, child.key))
      .map((child) => [child.key, draftField(child, sourceRecord[child.key], Object.prototype.hasOwnProperty.call(sourceRecord, child.key), activeCurrency)]));
  }
  if (field.type === 'array') {
    const sourceArray = asArray(source) ?? [];
    return sourceArray.map((item) => draftField(field.item!, item, true, currency));
  }
  if (field.type === 'nullable') {
    if (source === null) return POLICY_NULL_SENTINEL;
    if (source === undefined) return '';
    const activeCurrency = resolvedCurrency(field.money, currency);
    if (field.money && typeof source === 'number' && activeCurrency) return minorAmountToMajorInput(source, activeCurrency, field.money);
    return source === undefined ? '' : String(source);
  }
  if (field.type === 'number') {
    const activeCurrency = resolvedCurrency(field.money, currency);
    if (field.money && typeof source === 'number' && activeCurrency) return minorAmountToMajorInput(source, activeCurrency, field.money);
    return typeof source === 'number' ? String(source) : '';
  }
  if (field.type === 'boolean') return typeof source === 'boolean' ? String(source) : '';
  return typeof source === 'string' ? source : '';
};

export const createPolicyDraft = (fields: readonly AdminPolicyField[], currentValue: AdminPolicyJsonValue | null): Record<string, unknown> => {
  const current = asRecord(currentValue);
  const currency = current ? currencyFromRecord(current) : undefined;
  return Object.fromEntries(fields
    .filter((field) => field.required !== false || Boolean(current && Object.prototype.hasOwnProperty.call(current, field.key)))
    .map((field) => [field.key, draftField(field, current?.[field.key], Boolean(current && Object.prototype.hasOwnProperty.call(current, field.key)), currency)]));
};

export const updatePolicyDraftAtPath = (value: unknown, path: PolicyDraftPath, replacement: unknown): unknown => {
  if (!path.length) return replacement;
  const [head, ...tail] = path;
  if (Array.isArray(value) && typeof head === 'number') {
    return value.map((item, index) => index === head ? updatePolicyDraftAtPath(item, tail, replacement) : item);
  }
  const record = asRecord(value);
  if (record && typeof head === 'string') return { ...record, [head]: updatePolicyDraftAtPath(record[head], tail, replacement) };
  return value;
};

export const appendPolicyDraftItem = (value: unknown, path: PolicyDraftPath, item: AdminPolicyField): unknown => {
  const current = path.reduce<unknown>((node, segment) => Array.isArray(node) && typeof segment === 'number'
    ? node[segment]
    : asRecord(node)?.[String(segment)], value);
  return Array.isArray(current) ? updatePolicyDraftAtPath(value, path, [...current, blankField(item)]) : value;
};

export const removePolicyDraftItem = (value: unknown, path: PolicyDraftPath, index: number): unknown => {
  const current = path.reduce<unknown>((node, segment) => Array.isArray(node) && typeof segment === 'number'
    ? node[segment]
    : asRecord(node)?.[String(segment)], value);
  return Array.isArray(current) ? updatePolicyDraftAtPath(value, path, current.filter((_, itemIndex) => itemIndex !== index)) : value;
};

export const resizePolicyArraysForCount = (
  fields: readonly AdminPolicyField[],
  current: Record<string, unknown>,
  countField: string,
  countDraft: unknown,
): Record<string, unknown> => {
  const next = { ...current, [countField]: countDraft };
  const rawCount = typeof countDraft === 'string' ? countDraft.trim() : countDraft;
  const count = typeof rawCount === 'number' ? rawCount : rawCount === '' ? NaN : Number(rawCount);
  if (!Number.isSafeInteger(count) || count < 0) return next;
  for (const field of fields) {
    if (field.type !== 'array' || field.lengthFrom !== countField || !field.item) continue;
    const existing = asArray(current[field.key]) ?? [];
    const countMaximum = fields.find((candidate) => candidate.key === countField)?.max ?? count;
    const targetCount = Math.min(count, countMaximum, field.maxItems ?? count);
    const resized = existing.slice(0, targetCount);
    while (resized.length < targetCount) resized.push(blankField(field.item));
    next[field.key] = resized;
  }
  return next;
};

export const findPolicySchemaDrift = (fields: readonly AdminPolicyField[], value: AdminPolicyJsonValue | null, prefix = 'value'): string[] => {
  if (value === null) return [];
  const drift: string[] = [];
  const inspect = (field: AdminPolicyField, current: unknown, path: string) => {
    if (field.type === 'object') {
      const record = asRecord(current);
      if (!record) { drift.push(`${path} (expected object)`); return; }
      const known = new Set((field.fields ?? []).map((child) => child.key));
      for (const key of Object.keys(record)) if (!known.has(key)) drift.push(`${path}.${key}`);
      for (const child of field.fields ?? []) if (Object.prototype.hasOwnProperty.call(record, child.key)) inspect(child, record[child.key], `${path}.${child.key}`);
    } else if (field.type === 'array') {
      if (!Array.isArray(current)) { drift.push(`${path} (expected array)`); return; }
      if (field.item) current.forEach((item, index) => inspect(field.item!, item, `${path}[${index}]`));
    } else if (field.type === 'nullable') {
      if (current !== null && (field.nullableType === 'number' ? typeof current !== 'number' : typeof current !== 'string')) drift.push(`${path} (type changed)`);
    } else if (field.type === 'number' && typeof current !== 'number') {
      drift.push(`${path} (type changed)`);
    } else if (field.type === 'boolean' && typeof current !== 'boolean') {
      drift.push(`${path} (type changed)`);
    } else if (field.type === 'string' || field.type === 'enum') {
      if (typeof current !== 'string') drift.push(`${path} (type changed)`);
      else if (field.type === 'enum' && field.options?.length && !field.options.includes(current)) drift.push(`${path} (new enum value)`);
    }
  };
  const record = asRecord(value);
  if (!record) return [`${prefix} (expected an object)`];
  const known = new Set(fields.map((field) => field.key));
  for (const key of Object.keys(record)) if (!known.has(key)) drift.push(`${prefix}.${key}`);
  for (const field of fields) if (Object.prototype.hasOwnProperty.call(record, field.key)) inspect(field, record[field.key], `${prefix}.${field.key}`);
  return drift;
};

interface SerializeContext { errors: string[] }

const serializeMoneyField = (field: AdminPolicyField, draft: unknown, currency: string | undefined, context: SerializeContext): number => {
  const activeCurrency = resolvedCurrency(field.money, currency);
  if (!activeCurrency || !supportedCurrency(activeCurrency)) {
    context.errors.push(`${field.label}: choose a currency before entering this amount.`);
    return 0;
  }
  const amountMinor = majorAmountToMinor(draft, activeCurrency, field.money ?? {});
  if (amountMinor === null) {
    const guidance = field.money?.wholeNaira && activeCurrency === 'NGN'
      ? 'enter a whole naira amount.'
      : 'enter an amount with no more than two decimal places.';
    context.errors.push(`${field.label}: ${guidance}`);
    return 0;
  }
  if (field.min !== undefined && amountMinor < field.min || field.max !== undefined && amountMinor > field.max) {
    context.errors.push(`${field.label}: amount is outside the allowed range.`);
  }
  return amountMinor;
};

const serializeField = (field: AdminPolicyField, draft: unknown, path: string, context: SerializeContext, currency?: string): AdminPolicyJsonValue | undefined => {
  const missing = draft === undefined || draft === '';
  if (field.required === false && missing) return undefined;
  if (field.type === 'object') {
    const source = asRecord(draft) ?? {};
    const activeCurrency = currencyFromRecord(source, currency);
    const output: Record<string, AdminPolicyJsonValue> = {};
    for (const child of field.fields ?? []) {
      const serialized = serializeField(child, source[child.key], `${path}.${child.key}`, context, activeCurrency);
      if (serialized !== undefined) output[child.key] = serialized;
    }
    return output;
  }
  if (field.type === 'array') {
    const list = asArray(draft) ?? [];
    if (field.minItems !== undefined && list.length < field.minItems) context.errors.push(`${path}: add at least ${field.minItems} item${field.minItems === 1 ? '' : 's'}.`);
    if (field.maxItems !== undefined && list.length > field.maxItems) context.errors.push(`${path}: no more than ${field.maxItems} items are allowed.`);
    const result = list.map((item, index) => serializeField(field.item!, item, `${path}[${index}]`, context, currency) ?? null);
    if (field.unique) {
      const uniqueKeys = result.map((item) => JSON.stringify(item));
      if (new Set(uniqueKeys).size !== uniqueKeys.length) context.errors.push(`${path}: values must be unique.`);
    }
    return result;
  }
  if (field.type === 'nullable') {
    if (draft === POLICY_NULL_SENTINEL || draft === null) return null;
    if (draft === POLICY_VALUE_SENTINEL) {
      context.errors.push(`${path}: enter a value.`);
      return null;
    }
    if (missing) {
      context.errors.push(`${path}: choose null or enter a value.`);
      return null;
    }
    if (field.nullableType === 'number') {
      if (field.money) {
        if (missing) context.errors.push(`${field.label}: choose None or enter an amount.`);
        return serializeMoneyField(field, draft, currency, context);
      }
      const number = Number(draft);
      if (!Number.isFinite(number)) context.errors.push(`${path}: enter a valid number or choose null.`);
      else if (field.min !== undefined && number < field.min || field.max !== undefined && number > field.max) context.errors.push(`${path}: value is outside the allowed range.`);
      return Number.isFinite(number) ? number : null;
    }
    const text = String(draft).trim();
    if (field.pattern && !new RegExp(field.pattern).test(text)) context.errors.push(`${path}: value has an invalid format.`);
    return text;
  }
  if (field.type === 'number') {
    if (field.money) return serializeMoneyField(field, draft, currency, context);
    const number = typeof draft === 'number' ? draft : Number(draft);
    if (missing || !Number.isFinite(number)) {
      context.errors.push(`${path}: enter a valid number.`);
      return null;
    }
    if (field.integer && !Number.isInteger(number)) context.errors.push(`${path}: enter a whole number.`);
    if (field.min !== undefined && number < field.min || field.max !== undefined && number > field.max) context.errors.push(`${path}: enter a value from ${field.min ?? '−∞'} to ${field.max ?? '∞'}.`);
    return number;
  }
  if (field.type === 'boolean') {
    if (draft === true || draft === 'true') return true;
    if (draft === false || draft === 'false') return false;
    context.errors.push(`${path}: choose enabled or disabled.`);
    return false;
  }
  const text = typeof draft === 'string' ? draft : '';
  if (field.format === 'date-time' && text && !isValidIsoDateTime(text)) context.errors.push(path + ': enter a valid ISO-8601 timestamp.');
  if (missing || !text.trim()) context.errors.push(`${path}: enter a value.`);
  if (field.minLength !== undefined && text.length < field.minLength) context.errors.push(`${path}: use at least ${field.minLength} character${field.minLength === 1 ? '' : 's'}.`);
  if (field.maxLength !== undefined && text.length > field.maxLength) context.errors.push(`${path}: use no more than ${field.maxLength} characters.`);
  if (field.pattern && text && !new RegExp(field.pattern).test(text)) context.errors.push(`${path}: value has an invalid format.`);
  if (field.type === 'enum' && field.options?.length && text && !field.options.includes(text)) context.errors.push(`${path}: choose a supported value.`);
  if (field.label.includes('ISO-8601') && text && Number.isNaN(Date.parse(text))) context.errors.push(`${path}: enter a valid ISO-8601 timestamp.`);
  if (field.label.includes('IANA time zone') && text) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: text }); } catch { context.errors.push(`${path}: enter a valid IANA time zone.`); }
  }
  return text;
};

const asNumber = (record: Record<string, unknown>, key: string) => typeof record[key] === 'number' ? record[key] as number : NaN;
const asStringArray = (record: Record<string, unknown>, key: string) => Array.isArray(record[key]) ? record[key] as string[] : [];
const isNondecreasing = (values: number[]) => values.every((value, index) => index === 0 || value >= values[index - 1]);
const isUniqueBy = <T,>(values: T[], selector: (value: T) => string) => new Set(values.map(selector)).size === values.length;
const isValidIsoDateTime = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|([+-])(\d{2}):?(\d{2}))$/);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHour = offsetHourText === undefined ? 0 : Number(offsetHourText);
  const offsetMinute = offsetMinuteText === undefined ? 0 : Number(offsetMinuteText);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (!daysInMonth || day < 1 || day > daysInMonth || hour > 23 || minute > 59 || second > 59) return false;
  if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) return false;
  return Number.isFinite(Date.parse(value));
};

export const validatePolicyCrossFields = (key: AdminPolicyKey, value: Record<string, AdminPolicyJsonValue>): string[] => {
  const errors: string[] = [];
  const numbers = (field: string) => asNumber(value, field);
  const countCheck = (countField: string, delayField = 'retrySeconds') => {
    const count = numbers(countField);
    const delays = Array.isArray(value[delayField]) ? value[delayField] as number[] : [];
    if (delays.length !== count) errors.push(`${delayField}: enter exactly ${countField} delay values.`);
    if (!isNondecreasing(delays)) errors.push(`${delayField}: delays must be nondecreasing.`);
  };

  if (key === 'identity_email') {
    if (numbers('cooldownSeconds') > Math.min(numbers('verificationTtlSeconds'), numbers('resetTtlSeconds'))) errors.push('cooldownSeconds: must not exceed either TTL.');
    countCheck('deliveryAttempts');
  }
  if (key === 'contact_verification') {
    if (numbers('windowSeconds') < numbers('cooldownSeconds')) errors.push('windowSeconds: must be at least cooldownSeconds.');
    countCheck('deliveryAttempts');
    if (Array.isArray(value.retrySeconds) && (value.retrySeconds as number[]).some((delay) => delay > numbers('ttlSeconds'))) errors.push('retrySeconds: delays cannot exceed ttlSeconds.');
  }
  if (key === 'profile_invitations') {
    countCheck('deliveryAttempts');
    if (Array.isArray(value.retrySeconds) && (value.retrySeconds as number[]).some((delay) => delay > numbers('ttlSeconds'))) errors.push('retrySeconds: delays cannot exceed ttlSeconds.');
  }
  if (key === 'company_verification') {
    const ids = (value.internationalIds as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (!isUniqueBy(ids, (entry) => `${entry.country}:${entry.key}`)) errors.push('internationalIds: country and key pairs must be unique.');
  }
  if (key === 'partner_credential_requirements') {
    const rows = (value.requirements as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    for (const [index, row] of rows.entries()) {
      const proxyVisitor = row.specialty === 'proxy_visitor';
      if (proxyVisitor && (row.proxyVettingRequired !== true || (Array.isArray(row.requiredLicenseKinds) && row.requiredLicenseKinds.length > 0))) errors.push(`requirements[${index}]: proxy_visitor requires proxy vetting and no required licenses.`);
      if (!proxyVisitor && row.proxyVettingRequired === true) errors.push(`requirements[${index}]: proxy vetting is only allowed for proxy_visitor.`);
    }
  }
  if (key === 'trust_tier_thresholds') {
    if (!(numbers('platinumMinimumScore') > numbers('goldMinimumScore') && numbers('goldMinimumScore') > numbers('silverMinimumScore') && numbers('silverMinimumScore') > numbers('bronzeMinimumScore'))) errors.push('Thresholds must strictly descend from platinum to bronze.');
  }
  if (key === 'title_verification_disclosure') {
    const disclosure = String(value.warrantyDisclosure ?? '').toLowerCase();
    if (!disclosure.includes('administrative validation') || !disclosure.includes('not a statutory title warranty')) errors.push('warrantyDisclosure: state that the process is administrative validation and not a statutory title warranty.');
    for (const group of ['sources', 'checks']) {
      const entries = (value[group] as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
      if (!isUniqueBy(entries, (entry) => String(entry.key))) errors.push(`${group}: keys must be unique.`);
    }
  }
  if (key === 'legacy_custody_movement') {
    countCheck('attempts');
    const reasons = asStringArray(value, 'allowedReasons');
    if (new Set(reasons).size !== reasons.length) errors.push('allowedReasons: reasons must be unique.');
  }
  if (key === 'legacy_file_custody') {
    const reasons = asStringArray(value, 'allowedReasons');
    if (new Set(reasons).size !== reasons.length) errors.push('allowedReasons: reasons must be unique.');
  }
  if (key === 'private_file_migration') countCheck('attempts');
  if (key === 'legacy_bound_media') {
    const entries = (value.entries as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (!isUniqueBy(entries, (entry) => `${entry.purpose}:${entry.mimeType}`)) errors.push('entries: purpose and MIME-type pairs must be unique.');
    for (const [index, entry] of entries.entries()) {
      const isVideo = typeof entry.mimeType === 'string' && entry.mimeType.startsWith('video/');
      const videoCodecs = Array.isArray(entry.allowedVideoCodecs) ? entry.allowedVideoCodecs : [];
      const audioCodecs = Array.isArray(entry.allowedAudioCodecs) ? entry.allowedAudioCodecs : [];
      if (isVideo && (entry.maxDurationSeconds === null || videoCodecs.length === 0)) errors.push(`entries[${index}]: video entries require a duration and at least one video codec.`);
      if (!isVideo && (entry.maxDurationSeconds !== null || videoCodecs.length || audioCodecs.length)) errors.push(`entries[${index}]: non-video entries require null duration and empty codec lists.`);
      if (entry.purpose === 'cad_bim') {
        const signature = String(entry.signatureHex ?? '');
        if (!/^(?:[A-Fa-f0-9]{2}){4,64}$/.test(signature)) errors.push(`entries[${index}].signatureHex: cad_bim requires a 4–64 byte hexadecimal signature.`);
      }
    }
  }
  if (key === 'recommended_weights') {
    const sum = ['verification', 'media', 'freshness', 'profileCompleteness', 'sponsored'].reduce((total, field) => total + numbers(field), 0);
    if (Math.abs(sum - 1) > 1e-6) errors.push('Weights must sum to 1.');
  }
  if (key === 'profile_completeness_criteria') {
    const rows = (value.criteria as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (!isUniqueBy(rows, (row) => String(row.field))) errors.push('criteria: fields must be unique.');
    if (rows.some((row) => typeof row.weight !== 'number' || row.weight <= 0)) errors.push('criteria.weight: each weight must be greater than 0.');
    const sum = rows.reduce((total, row) => total + (typeof row.weight === 'number' ? row.weight : 0), 0);
    if (Math.abs(sum - 1) > 1e-6) errors.push('criteria weights must sum to 1.');
  }
  if (key === 'sponsored_placements') {
    const rows = (value.placements as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (!isUniqueBy(rows, (row) => String(row.placementId))) errors.push('placements: placement IDs must be unique.');
    for (const [index, row] of rows.entries()) if (Date.parse(String(row.expiresAt)) <= Date.parse(String(row.startsAt))) errors.push(`placements[${index}]: expiresAt must be later than startsAt.`);
  }
  if (key === 'freshness' && !(numbers('reminderDays') < numbers('needsConfirmationDays') && numbers('needsConfirmationDays') < numbers('checkoutPauseDays'))) errors.push('Freshness thresholds must strictly ascend.');
  if (key === 'profile_payout_setup') {
    if (!(numbers('defaultSplitPercentage') > 0)) errors.push('defaultSplitPercentage: value must be greater than 0.');
    if (Math.abs(numbers('defaultSplitPercentage') * 100 - Math.round(numbers('defaultSplitPercentage') * 100)) > 1e-6) errors.push('defaultSplitPercentage: use no more than two decimal places.');
  }
  if (key === 'fee_schedule') {
    errors.push(...validateFeeSchedule(value));
  }
  if (key === 'partner_service_terms') {
    const services = (value.services as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    const expectedPairs = new Set(PARTNER_SERVICE_DEFINITIONS.map(({ kind, serviceKey }) => `${kind}:${serviceKey}`));
    const configuredPairs = services.map((service) => `${String(service.kind)}:${String(service.serviceKey)}`);
    if (services.length !== PARTNER_SERVICE_DEFINITIONS.length || new Set(configuredPairs).size !== PARTNER_SERVICE_DEFINITIONS.length
      || configuredPairs.length !== expectedPairs.size || configuredPairs.some((pair) => !expectedPairs.has(pair))) {
      errors.push('services: include each of the 29 supported partner services exactly once.');
    }
    if (new Set(configuredPairs).size !== configuredPairs.length) errors.push('services: a partner service cannot appear more than once.');
    for (const service of services) {
      const definition = PARTNER_SERVICE_DEFINITIONS.find((item) => item.kind === service.kind && item.serviceKey === service.serviceKey);
      if (!definition) continue;
      if (typeof service.label !== 'string' || !service.label.trim()) errors.push(`${definition.title}: enter the name customers will see.`);
      const specialties = Array.isArray(service.specialties) ? service.specialties.filter((item): item is string => typeof item === 'string') : [];
      if (!specialties.length || new Set(specialties).size !== specialties.length || specialties.some((item) => !definition.specialties.includes(item))) {
        errors.push(`${definition.title}: choose at least one eligible specialty.`);
      }
      const paymentTerms = Array.isArray(service.paymentTerms) ? service.paymentTerms.filter((item): item is string => typeof item === 'string') : [];
      if (!paymentTerms.length || new Set(paymentTerms).size !== paymentTerms.length || paymentTerms.some((item) => !PARTNER_PAYMENT_TERMS.some((term) => term.value === item))) {
        errors.push(`${definition.title}: choose at least one payment option.`);
      }
      const includesDeposit = paymentTerms.includes('deposit_plus_balance');
      if (includesDeposit) {
        const deposit = service.depositPercent;
        if (typeof deposit !== 'number' || !Number.isFinite(deposit) || deposit <= 0 || deposit >= 100
          || Math.abs(deposit * 100 - Math.round(deposit * 100)) > 1e-8) {
          errors.push(`${definition.title}: enter a deposit percentage greater than 0 and less than 100, with up to two decimal places.`);
        }
      } else if (service.depositPercent !== null) {
        errors.push(`${definition.title}: remove the deposit percentage when deposit plus balance is not selected.`);
      }
    }
  }
  if (key === 'profile_billing_catalogue') {
    const plans = (value.plans as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (!isUniqueBy(plans, (plan) => String(plan.key))) errors.push('plans: plan keys must be unique.');
    const termCheck = (terms: unknown, path: string) => {
      const rows = Array.isArray(terms) ? terms as Array<Record<string, AdminPolicyJsonValue>> : [];
      if (rows.length !== 2 || !rows.some((row) => row.period === 'monthly') || !rows.some((row) => row.period === 'annual')) errors.push(`${path}: include exactly one monthly and one annual term.`);
      if (value.currency === 'NGN' && rows.some((row) => typeof row.amountMinor === 'number' && row.amountMinor % 100 !== 0)) errors.push(`${path}: NGN prices must be whole naira amounts.`);
    };
    plans.forEach((plan, index) => termCheck(plan.terms, `plans[${index}].terms`));
    termCheck((value.additionalSeat as Record<string, AdminPolicyJsonValue> | undefined)?.terms, 'additionalSeat.terms');
  }
  if (key === 'financial_execution_controls') {
    const rows = (value.currencyLimits as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (!isUniqueBy(rows, (row) => String(row.currency))) errors.push('currencyLimits: currencies must be unique.');
    for (const [index, row] of rows.entries()) {
      if (Number(row.maxDailyTransferMinor) < Number(row.maxSingleTransferMinor)) errors.push(`currencyLimits[${index}]: daily transfer maximum must be at least the single-transfer maximum.`);
      if (typeof row.noFaultRecoveryMinor === 'number' && row.noFaultRecoveryMinor % 2 !== 0) errors.push(`Currency limit ${index + 1}: no-fault recovery must be in increments of 0.02.`);
      if (typeof row.refundApprovalThresholdMinor === 'number' && Number(row.refundApprovalThresholdMinor) > Number(row.maxRefundMinor)) errors.push(`currencyLimits[${index}].refundApprovalThresholdMinor: must not exceed the refund maximum.`);
      if (typeof row.creditNoteApprovalThresholdMinor === 'number' && Number(row.creditNoteApprovalThresholdMinor) > Number(row.maxCreditNoteMinor)) errors.push(`currencyLimits[${index}].creditNoteApprovalThresholdMinor: must not exceed the credit-note maximum.`);
    }
  }
  if (key === 'title_verification_state_bands') {
    const rows = (value.states as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (rows.length !== 37) errors.push('states: include one entry for each of the 36 states and the FCT.');
    if (!isUniqueBy(rows, (row) => String(row.stateId))) errors.push('states: gazetteer state IDs must be unique.');
    if (rows.some((row) => typeof row.stateId !== 'string' || !/^[a-f\d]{24}$/i.test(row.stateId))) errors.push('states: choose valid state entries from the approved gazetteer.');
    if (rows.some((row) => typeof row.band !== 'number' || !Number.isInteger(row.band) || row.band < 1 || row.band > 3)) errors.push('states: choose band 1, 2, or 3 for every state.');
    if (rows.some((row) => typeof row.registrySearchCostMinor !== 'number' || !Number.isSafeInteger(row.registrySearchCostMinor) || row.registrySearchCostMinor < 0 || row.registrySearchCostMinor % 100 !== 0)) errors.push('states: registry costs must be whole naira amounts.');
    if (rows.some((row) => typeof row.registrySearchReference !== 'string' || !row.registrySearchReference.trim() || row.registrySearchReference.length > 300)) errors.push('states: registry references are required and must be no longer than 300 characters.');
    rows.forEach((row, index) => {
      const travelReference = typeof row.travelCostReference === 'string' ? row.travelCostReference.trim() : '';
      const referenceValid = travelReference.length > 0 && travelReference.length <= 300;
      if (row.travelCostMode === 'none' && (row.travelCostMinor !== null || row.travelCostReference !== null)) errors.push(`states[${index}]: no travel cost requires null amount and reference.`);
      if (row.travelCostMode === 'flat') {
        if (typeof row.travelCostMinor !== 'number' || !Number.isSafeInteger(row.travelCostMinor) || row.travelCostMinor < 0 || row.travelCostMinor % 100 !== 0) errors.push(`states[${index}]: flat travel cost must be a whole naira amount.`);
        if (!referenceValid) errors.push(`states[${index}]: flat travel requires a reference of up to 300 characters.`);
      }
      if (row.travelCostMode === 'at_cost' && (row.travelCostMinor !== null || !referenceValid)) errors.push(`states[${index}]: at-cost travel requires a reference of up to 300 characters and a null fixed amount.`);
      if (!['none', 'flat', 'at_cost'].includes(String(row.travelCostMode))) errors.push(`states[${index}]: choose a supported travel cost option.`);
    });
  }
  if (key === 'promotion_campaign_controls') {
    const rows = (value.currencyRules as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (!isUniqueBy(rows, (row) => String(row.currency))) errors.push('currencyRules: currencies must be unique.');
    if (rows.some((row) => row.currency === 'NGN' && typeof row.minimumBidMinor === 'number' && row.minimumBidMinor % 100 !== 0)) errors.push('currencyRules: NGN minimum bids must be whole naira amounts.');
  }
  if (key === 'commercial_uses') {
    const entries = (value.entries as Array<Record<string, AdminPolicyJsonValue>> | undefined) ?? [];
    if (!isUniqueBy(entries, (entry) => String(entry.key))) errors.push('entries: keys must be unique.');
  }
  if (key === 'power_capacity_units') {
    const units = asStringArray(value, 'units');
    if (new Set(units).size !== units.length) errors.push('units: values must be unique.');
  }
  return errors;
};

export const serializePolicyDraft = (key: AdminPolicyKey, fields: readonly AdminPolicyField[], draft: unknown): { value: AdminPolicyJsonValue | null; errors: string[] } => {
  const context: SerializeContext = { errors: [] };
  const source = asRecord(draft) ?? {};
  const currency = currencyFromRecord(source);
  const result: Record<string, AdminPolicyJsonValue> = {};
  for (const field of fields) {
    const serialized = serializeField(field, source[field.key], `value.${field.key}`, context, currency);
    if (serialized !== undefined) result[field.key] = serialized;
  }
  context.errors.push(...validatePolicyCrossFields(key, result));
  return { value: context.errors.length ? null : result, errors: context.errors };
};
