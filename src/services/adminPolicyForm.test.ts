import { describe, expect, it } from 'vitest';
import { adminPolicyKeys, adminPolicyRegistry, getAdminPolicyMetadata } from './adminPolicyRegistry';
import {
  createPolicyDraft,
  findPolicySchemaDrift,
  minorAmountToMajorInput,
  POLICY_NULL_SENTINEL,
  policyMoneyValuesForDisplay,
  resizePolicyArraysForCount,
  serializePolicyDraft,
  validatePolicyCrossFields,
} from './adminPolicyForm';

describe('admin policy schemas and form serialization', () => {
  it('defines one editable schema per registered policy key', () => {
    expect(new Set(adminPolicyKeys).size).toBe(adminPolicyKeys.length);
    expect(adminPolicyRegistry.filter(({ key }) => key === 'company_verification')).toHaveLength(1);
    for (const key of adminPolicyKeys) {
      expect(getAdminPolicyMetadata(key).fields.length, `${key} fields`).toBeGreaterThan(0);
    }
  });

  it('keeps Group 04 money policies blank and rejects unsupported launch fees and incomplete billing terms', () => {
    const fee = getAdminPolicyMetadata('fee_schedule');
    const tax = getAdminPolicyMetadata('revenue_tax');
    const catalogue = getAdminPolicyMetadata('profile_billing_catalogue');
    expect(createPolicyDraft(fee.fields, null)).toEqual({ entries: [] });
    expect(createPolicyDraft(tax.fields, null)).toEqual({ status: '' });
    expect(createPolicyDraft(catalogue.fields, null)).toMatchObject({ currency: '', plans: [], renewalMethods: [] });
    expect(validatePolicyCrossFields('fee_schedule', { entries: [{ code: 'FP-23', mode: null, enabled: true }] })).toContain('entries[0]: FP-23 and FP-24 cannot be enabled.');
    expect(validatePolicyCrossFields('profile_billing_catalogue', { currency: 'NGN', plans: [{ key: 'plan', terms: [{ period: 'monthly', amountMinor: 101 }] }], additionalSeat: { terms: [] } })).toContain('plans[0].terms: include exactly one monthly and one annual term.');
  });

  it('shows profile plan prices and promotion credits in currency units and preserves minor-unit DTOs', () => {
    const fields = getAdminPolicyMetadata('profile_billing_catalogue').fields;
    const current = {
      currency: 'NGN',
      plans: [{
        key: 'starter', label: 'Starter', profileType: 'developer',
        terms: [{ period: 'monthly', amountMinor: 125000 }, { period: 'annual', amountMinor: 1200000 }],
        entitlements: { activeProjects: 1, activeListings: 2, units: 4, includedSeats: 1, promotionCreditsMinor: 50000 },
      }],
      additionalSeat: { label: 'Additional seat', terms: [{ period: 'monthly', amountMinor: 25000 }, { period: 'annual', amountMinor: 240000 }] },
      renewalMethods: ['saved_card'],
    };
    const draft = createPolicyDraft(fields, current);
    const plan = (draft.plans as Array<Record<string, unknown>>)[0];
    const terms = plan.terms as Array<Record<string, unknown>>;
    const entitlements = plan.entitlements as Record<string, unknown>;
    expect(terms.map((term) => term.amountMinor)).toEqual(['1250', '12000']);
    expect(entitlements.promotionCreditsMinor).toBe('500.00');
    expect(serializePolicyDraft('profile_billing_catalogue', fields, draft)).toEqual({ value: current, errors: [] });

    const updatedDraft = {
      ...draft,
      plans: [{
        ...plan,
        terms: [{ ...terms[0], amountMinor: '1350' }, terms[1]],
        entitlements: { ...entitlements, promotionCreditsMinor: '750' },
      }],
    };
    expect(serializePolicyDraft('profile_billing_catalogue', fields, updatedDraft).value).toMatchObject({
      currency: 'NGN',
      plans: [{ terms: [{ amountMinor: 135000 }, { amountMinor: 1200000 }], entitlements: { promotionCreditsMinor: 75000 } }],
    });
  });

  it('uses each policy row currency for campaign bids and transfer limits', () => {
    const campaignFields = getAdminPolicyMetadata('promotion_campaign_controls').fields;
    const campaign = createPolicyDraft(campaignFields, { currencyRules: [{ currency: 'USD', minimumBidMinor: 1250 }] });
    expect((campaign.currencyRules as Array<Record<string, unknown>>)[0].minimumBidMinor).toBe('12.50');
    expect(serializePolicyDraft('promotion_campaign_controls', campaignFields, campaign)).toEqual({
      value: { currencyRules: [{ currency: 'USD', minimumBidMinor: 1250 }] }, errors: [],
    });

    const limitsFields = getAdminPolicyMetadata('financial_execution_controls').fields;
    const limitsValue = {
      effectiveFrom: '2026-12-01T00:00:00.000Z',
      currencyLimits: [{ currency: 'USD', maxSingleTransferMinor: 12500, maxDailyTransferMinor: 25000, maxRecurringChargeMinor: 30000, maxRefundMinor: 20000, maxCreditNoteMinor: 20000 }],
      noFaultCostRecovery: 'waive', reference: 'Finance-approved test limits',
    };
    const limitsDraft = createPolicyDraft(limitsFields, limitsValue);
    const currencyLimits = limitsDraft.currencyLimits as Array<Record<string, unknown>>;
    expect(currencyLimits[0].maxSingleTransferMinor).toBe('125.00');
    expect(serializePolicyDraft('financial_execution_controls', limitsFields, limitsDraft)).toEqual({ value: limitsValue, errors: [] });
    const editedLimits = { ...limitsDraft, currencyLimits: [{ ...currencyLimits[0], maxSingleTransferMinor: '150.25', maxDailyTransferMinor: '300.50' }] };
    expect(serializePolicyDraft('financial_execution_controls', limitsFields, editedLimits).value).toMatchObject({
      currencyLimits: [{ maxSingleTransferMinor: 15025, maxDailyTransferMinor: 30050 }],
    });
  });

  it('shows title verification costs as whole naira and displays policy amounts with currency labels', () => {
    const fields = getAdminPolicyMetadata('title_verification_state_bands').fields;
    const states = Array.from({ length: 37 }, (_, index) => ({
      stateId: (index + 1).toString(16).padStart(24, '0'), band: 1, registrySearchCostMinor: 25000, registrySearchReference: 'approved-cost',
      travelCostMode: 'none', travelCostMinor: null, travelCostReference: null,
    }));
    const current = { gazetteerRevision: 3, effectiveFrom: '2026-12-01T00:00:00.000Z', states };
    const draft = createPolicyDraft(fields, current);
    const draftStates = draft.states as Array<Record<string, unknown>>;
    expect(draftStates[0].registrySearchCostMinor).toBe('250');
    expect(draftStates[0].travelCostMinor).toBe(POLICY_NULL_SENTINEL);
    expect(serializePolicyDraft('title_verification_state_bands', fields, draft)).toEqual({ value: current, errors: [] });
    expect(policyMoneyValuesForDisplay(getAdminPolicyMetadata('profile_billing_catalogue').fields, {
      currency: 'USD', plans: [{ terms: [{ period: 'monthly', amountMinor: 1250 }] }],
    })).toMatchObject({ plans: [{ terms: [{ amountMinor: 'USD 12.50' }] }] });
    expect(minorAmountToMajorInput(25000, 'NGN', { fixedCurrency: 'NGN', wholeNaira: true })).toBe('250');
  });

  it('creates blank fields for an unconfigured policy without seeding sample values', () => {
    const metadata = getAdminPolicyMetadata('identity_email');
    const draft = createPolicyDraft(metadata.fields, null);
    expect(draft).toEqual({
      verificationTtlSeconds: '', resetTtlSeconds: '', cooldownSeconds: '', deliveryAttempts: '', retrySeconds: [],
    });
    const result = serializePolicyDraft('identity_email', metadata.fields, draft);
    expect(result.value).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('keeps the retry list in sync with an attempt count while preserving existing delays', () => {
    const fields = getAdminPolicyMetadata('identity_email').fields;
    const existing = { deliveryAttempts: '2', retrySeconds: ['30', '90'] };
    expect(resizePolicyArraysForCount(fields, existing, 'deliveryAttempts', '3')).toEqual({
      deliveryAttempts: '3', retrySeconds: ['30', '90', ''],
    });
    expect(resizePolicyArraysForCount(fields, existing, 'deliveryAttempts', '1')).toEqual({
      deliveryAttempts: '1', retrySeconds: ['30'],
    });
  });

  it('converts typed field input to the exact policy DTO and checks cross-field rules', () => {
    const fields = getAdminPolicyMetadata('identity_email').fields;
    const draft = {
      verificationTtlSeconds: '7200', resetTtlSeconds: '1800', cooldownSeconds: '300',
      deliveryAttempts: '2', retrySeconds: ['60', '300'],
    };
    expect(serializePolicyDraft('identity_email', fields, draft)).toEqual({
      value: {
        verificationTtlSeconds: 7200, resetTtlSeconds: 1800, cooldownSeconds: 300,
        deliveryAttempts: 2, retrySeconds: [60, 300],
      },
      errors: [],
    });
    expect(serializePolicyDraft('identity_email', fields, { ...draft, cooldownSeconds: '2000' }).errors)
      .toContain('cooldownSeconds: must not exceed either TTL.');
  });

  it('turns selected channel inputs into booleans and retains the backend retry array shape', () => {
    const fields = getAdminPolicyMetadata('notification_delivery').fields;
    const draft = createPolicyDraft(fields, {
      email: true, sms: false, whatsapp: false, push: true, maxAttempts: 2, retrySeconds: [60, 300],
    });
    expect(serializePolicyDraft('notification_delivery', fields, draft)).toEqual({
      value: { email: true, sms: false, whatsapp: false, push: true, maxAttempts: 2, retrySeconds: [60, 300] },
      errors: [],
    });
  });

  it('defines neutral editable schemas for evidence and current identity-verification policies', () => {
    const evidence = getAdminPolicyMetadata('private_evidence');
    const identity = getAdminPolicyMetadata('company_verification');
    const reminders = getAdminPolicyMetadata('verification_expiry_reminders');
    expect(evidence.label).toBe('Evidence upload policy');
    expect(evidence.department).toBe('technical');
    expect(identity.label).toBe('Accepted international identity documents');
    expect(identity.department).toBe('compliance_data_protection');
    expect(evidence.fields.map((field) => field.key)).toEqual(['maxBytes']);
    expect(createPolicyDraft(evidence.fields, null)).toEqual({ maxBytes: '' });
    expect(identity.fields.map((field) => field.key)).toEqual(['internationalIds']);
    expect(createPolicyDraft(identity.fields, null)).toEqual({ internationalIds: [] });
    expect(reminders.fields.map((field) => field.key)).toEqual(['reminderDays']);
    expect(createPolicyDraft(reminders.fields, null)).toEqual({ reminderDays: '' });
    expect(serializePolicyDraft('private_evidence', evidence.fields, createPolicyDraft(evidence.fields, null)).value).toBeNull();
    expect(serializePolicyDraft('company_verification', identity.fields, createPolicyDraft(identity.fields, null))).toEqual({ value: { internationalIds: [] }, errors: [] });
  });

  it('loads and serializes only the current private evidence upload-limit field', () => {
    const fields = getAdminPolicyMetadata('private_evidence').fields;
    const value = { maxBytes: 10485760 };
    const draft = createPolicyDraft(fields, value);
    expect(serializePolicyDraft('private_evidence', fields, draft)).toEqual({ value, errors: [] });
    expect(serializePolicyDraft('private_evidence', fields, { maxBytes: '10485760', futureSetting: 'ignored' })).toEqual({
      value: { maxBytes: 10485760 }, errors: [],
    });
    expect(findPolicySchemaDrift(fields, { maxBytes: 10485760, futureSetting: 'ignored' })).toContain('value.futureSetting');
  });

  it('converts company verification to the exact internationalIds DTO and validates entries', () => {
    const fields = getAdminPolicyMetadata('company_verification').fields;
    const value = { internationalIds: [{ country: 'GB', key: 'residence_card', label: 'Residence card' }] };
    const draft = createPolicyDraft(fields, value);
    expect(serializePolicyDraft('company_verification', fields, draft)).toEqual({ value, errors: [] });
    expect(serializePolicyDraft('company_verification', fields, {
      ...draft,
      internationalIds: [
        { country: 'GB', key: 'residence_card', label: 'Residence card' },
        { country: 'GB', key: 'residence_card', label: 'Duplicate key' },
      ],
    }).errors).toEqual(expect.arrayContaining([
      'internationalIds: country and key pairs must be unique.',
    ]));
    expect(serializePolicyDraft('company_verification', fields, {
      ...draft,
      internationalIds: [{ country: 'gb', key: '9_bad', label: 'Bad country and key' }],
    }).errors).toEqual(expect.arrayContaining([
      'value.internationalIds[0].country: value has an invalid format.',
      'value.internationalIds[0].key: value has an invalid format.',
    ]));
    expect(findPolicySchemaDrift(fields, { internationalIds: [], manualSources: ['legacy-only'] })).toContain('value.manualSources');
    expect(serializePolicyDraft('verification_expiry_reminders', getAdminPolicyMetadata('verification_expiry_reminders').fields, { reminderDays: '366' }).errors).toContain('value.reminderDays: enter a value from 1 to 365.');
  });

  it('preserves booleans, numeric values, explicit nulls, and nested array objects', () => {
    const fields = getAdminPolicyMetadata('legacy_bound_media').fields;
    const value = {
      legalPolicyReference: 'LEGAL-1', providerCapabilityReference: 'PROVIDER-1', videoInspectorSha256: null,
      entries: [{
        purpose: 'document', mimeType: 'application/pdf', maxBytes: 2048, maxDurationSeconds: null,
        maxSequencePages: 1, allowedVideoCodecs: [], allowedAudioCodecs: [], signatureHex: null,
      }],
      transferTimeoutSeconds: 30, approvedUntil: '2026-12-01T00:00:00.000Z',
    };
    const draft = createPolicyDraft(fields, value);
    expect(draft.videoInspectorSha256).toBe(POLICY_NULL_SENTINEL);
    const result = serializePolicyDraft('legacy_bound_media', fields, draft);
    expect(result.value).toEqual(value);
    expect(result.errors).toEqual([]);
  });

  it('fails closed when the current value contains an unknown or incompatible field', () => {
    const fields = getAdminPolicyMetadata('notification_delivery').fields;
    expect(findPolicySchemaDrift(fields, { email: true, sms: false, whatsapp: false, push: false, maxAttempts: 1, retrySeconds: [60], futureSetting: true }))
      .toContain('value.futureSetting');
    expect(findPolicySchemaDrift(fields, { email: 'yes', sms: false, whatsapp: false, push: false, maxAttempts: 1, retrySeconds: [60] }))
      .toContain('value.email (type changed)');
  });
});
