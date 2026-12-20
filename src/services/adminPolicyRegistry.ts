import { FEE_PRODUCTS, FEE_PAYER_OPTIONS } from './feeScheduleCatalog';
import { PARTNER_PAYMENT_TERMS, PARTNER_SERVICE_DEFINITIONS, PARTNER_SERVICE_KEYS, PARTNER_SERVICE_KINDS, PARTNER_SPECIALTIES } from './partnerServiceTermsCatalog';
import { trustRoleFields, trustRoleKinds } from './profileTrustScoringForm';

/**
 * Single frontend schema registry for the mounted Console policy routes.
 * Field names and constraints are from the policy contracts supplied in the
 * local handoff. Values are never seeded as approved defaults.
 */
export interface AdminPolicyField {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'enum' | 'array' | 'object' | 'nullable';
  help?: string;
  required?: boolean;
  min?: number;
  max?: number;
  integer?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  patternMessage?: string;
  format?: 'date-time';
  inputType?: 'date' | 'datetime-local' | 'time' | 'searchable-select' | 'hidden';
  options?: readonly string[];
  minItems?: number;
  maxItems?: number;
  /** Number of array rows follows another numeric field in the same object. */
  lengthFrom?: string;
  /** Item maximum is additionally limited by another numeric field in the same object. */
  itemMaxFrom?: string;
  unique?: boolean;
  /** Displays a field only when a sibling field has the configured value. */
  visibleWhen?: { field: string; equals?: string; oneOf?: readonly string[] };
  item?: AdminPolicyField;
  fields?: readonly AdminPolicyField[];
  nullableType?: 'string' | 'number';
  /** Displays and edits API minor-unit amounts as ordinary currency values. */
  money?: { fixedCurrency?: 'NGN' | 'USD'; wholeNaira?: boolean };
}

export interface AdminPolicyDefinition {
  label: string;
  category: string;
  department?: string;
  fields: readonly AdminPolicyField[];
  note?: string;
  unconfiguredNote?: string;
}

const s = (key: string, label: string, options: Partial<AdminPolicyField> = {}): AdminPolicyField => ({ key, label, type: 'string', ...options });
const n = (key: string, label: string, min: number, max: number, options: Partial<AdminPolicyField> = {}): AdminPolicyField => ({ key, label, type: 'number', min, max, integer: true, ...options });
const b = (key: string, label: string, options: Partial<AdminPolicyField> = {}): AdminPolicyField => ({ key, label, type: 'boolean', ...options });
const e = (key: string, label: string, options: readonly string[], extra: Partial<AdminPolicyField> = {}): AdminPolicyField => ({ key, label, type: 'enum', options, ...extra });
const nullable = (key: string, label: string, nullableType: 'string' | 'number', options: Partial<AdminPolicyField> = {}): AdminPolicyField => ({ key, label, type: 'nullable', nullableType, ...options });
const obj = (key: string, label: string, fields: readonly AdminPolicyField[], options: Partial<AdminPolicyField> = {}): AdminPolicyField => ({ key, label, type: 'object', fields, ...options });
const arr = (key: string, label: string, item: AdminPolicyField, minItems = 0, maxItems?: number, options: Partial<AdminPolicyField> = {}): AdminPolicyField => ({
  key, label, type: 'array', item, minItems, ...(maxItems === undefined ? {} : { maxItems }), ...options,
});
const strItem = (options: Partial<AdminPolicyField> = {}): AdminPolicyField => s('_item', 'Value', options);
const numItem = (min: number, max: number, options: Partial<AdminPolicyField> = {}): AdminPolicyField => n('_item', 'Value', min, max, options);
const enumItem = (options: readonly string[]): AdminPolicyField => e('_item', 'Value', options);
const retrySeconds = (max: number, help?: string, lengthFrom?: string, itemMaxFrom?: string) => arr('retrySeconds', 'Retry delays (seconds)', numItem(1, max, { itemMaxFrom }), 0, 100, { help, lengthFrom });
const sourceOptions = ['original_document', 'official_registry', 'approved_provider'] as const;
const keyPattern = '^[a-z][a-z0-9_]{0,79}$';
const objectArray = (key: string, label: string, fields: readonly AdminPolicyField[], minItems: number, maxItems: number, help?: string) => arr(key, label, obj('_item', 'Entry', fields), minItems, maxItems, { help });

export const retentionPeriodFields = [
  { key: 'accountRetentionDays', label: 'General account/profile data', help: 'How long general account and profile data is retained under the approved privacy workflow.' },
  { key: 'inactiveAccountRetentionDays', label: 'Inactive account review', help: 'After this long without a successful sign-in, the account may appear in the administrator review list. It is not deleted automatically.' },
  { key: 'kycRetentionDays', label: 'Identity verification records', help: 'How long identity verification records are retained. Legal holds and record-specific requirements still apply.' },
  { key: 'financialRecordRetentionDays', label: 'Financial records', help: 'How long personal or provider data related to financial records may be retained or redacted under the approved workflow; ledger evidence may be retained.' },
  { key: 'transactionRetentionDays', label: 'Transaction records', help: 'How long transaction records are retained under the approved schedule.' },
  { key: 'auditLogRetentionDays', label: 'Audit logs', help: 'How long audit logs are retained under the approved schedule.' },
  { key: 'supportRecordRetentionDays', label: 'Support records', help: 'How long customer-support records are retained under the approved schedule.' },
  { key: 'notificationRetentionDays', label: 'Notifications', help: 'How long notifications are retained under the approved schedule.' },
] as const;

const definitions = {
  map_display_provider: {
    label: 'Map service', category: 'Listings and data', department: 'technical',
    fields: [e('provider', 'Map service in use', [])],
    note: 'Choose a map service available for this website. The map may be unavailable if its access settings are not ready.',
    unconfiguredNote: 'No map choice has been saved. The website default is shown above.',
  },
  identity_email: {
    label: 'Identity email', category: 'Identity and profiles', department: 'technical',
    fields: [
      n('verificationTtlSeconds', 'Verification TTL (seconds)', 300, 604800),
      n('resetTtlSeconds', 'Reset TTL (seconds)', 300, 86400),
      n('cooldownSeconds', 'Cooldown (seconds)', 30, 86400, { help: 'Must not exceed either TTL.' }),
      n('deliveryAttempts', 'Delivery attempts', 1, 10),
      retrySeconds(86400, 'Enter exactly one nondecreasing delay per delivery attempt.', 'deliveryAttempts'),
    ],
  },
  contact_verification: {
    label: 'Contact verification', category: 'Identity and profiles', department: 'technical',
    fields: [
      n('codeLength', 'Code length', 6, 8), n('ttlSeconds', 'Code TTL (seconds)', 60, 900),
      n('cooldownSeconds', 'Cooldown (seconds)', 30, 3600), n('maxAttempts', 'Maximum code attempts', 1, 10),
      n('windowSeconds', 'Request window (seconds)', 30, 86400, { help: 'Must be at least the cooldown.' }),
      n('maxRequests', 'Maximum requests', 1, 20), n('deliveryAttempts', 'Delivery attempts', 1, 5),
      retrySeconds(900, 'Enter exactly one nondecreasing delay per delivery attempt; each delay cannot exceed the code TTL.', 'deliveryAttempts', 'ttlSeconds'),
    ],
  },
  profile_invitations: {
    label: 'Profile invitations', category: 'Identity and profiles', department: 'technical',
    fields: [n('ttlSeconds', 'Invitation TTL (seconds)', 300, 2592000), n('deliveryAttempts', 'Delivery attempts', 1, 10), retrySeconds(2592000, 'Enter exactly one nondecreasing delay per delivery attempt; each delay cannot exceed the invitation TTL.', 'deliveryAttempts', 'ttlSeconds')],
  },
  notification_delivery: {
    label: 'Notification delivery', category: 'Notifications and delivery', department: 'technical',
    fields: [b('email', 'Email channel'), b('sms', 'SMS channel'), b('whatsapp', 'WhatsApp channel'), b('push', 'Push channel'), n('maxAttempts', 'Maximum delivery attempts', 1, 20), retrySeconds(604800, 'Enter exactly one nondecreasing delay per attempt.', 'maxAttempts')],
  },
  company_verification: {
    label: 'Accepted international identity documents', category: 'Identity and profiles', department: 'compliance_data_protection',
    fields: [objectArray('internationalIds', 'Accepted documents', [
      s('country', 'Country code', { pattern: '^[A-Z]{2}$', patternMessage: 'Use an uppercase two-letter country code.' }),
      s('key', 'Identifier key', { pattern: keyPattern, patternMessage: 'Use a lowercase identifier beginning with a letter; letters, digits, and underscores are allowed.' }),
      s('label', 'Label', { minLength: 1, maxLength: 120 }),
    ], 0, 1000)],
    note: 'Set the document types accepted for international identity routes. Nigerian BVN and NIN checks are managed separately. An empty list means no international identity document types are accepted.',
    unconfiguredNote: 'International identity document choices have not been set up yet. An empty list accepts no international document types. No choices are added automatically.',
  },
  verification_expiry_reminders: {
    label: 'Verification expiry reminders', category: 'Verification, trust, and credentials',
    fields: [n('reminderDays', 'Reminder lead time (days)', 1, 365)],
    note: 'Enter the approved reminder lead time explicitly. No default or recommended value is supplied.',
    unconfiguredNote: 'Expiry reminders are not available until this optional setting is completed. This does not stop people from submitting or reviewing identity checks.',
  },
  verification_case_review: {
    label: 'Verification case review', category: 'Verification, trust, and credentials', department: 'trust_safety',
    fields: [n('reviewDeadlineMinutes', 'Review deadline (minutes)', 1, 525600), n('escalationDelayMinutes', 'Escalation delay (minutes)', 1, 525600), arr('seniorRecipientIds', 'Senior Trust & Safety recipients', e('_item', 'Admin account', []), 1, 50, { unique: true, help: 'Choose active administrators assigned to both Trust & Safety and Executive. Eligibility is checked again before saving.' })],
  },
  data_protection_review: {
    label: 'Privacy request review', category: 'Identity and profiles', department: 'compliance_data_protection',
    fields: [n('reviewDeadlineMinutes', 'Review deadline (minutes)', 1, 525600), n('escalationDelayMinutes', 'Escalation delay (minutes)', 1, 525600), arr('seniorRecipientIds', 'Senior Data Protection recipients', e('_item', 'Staff member', []), 1, 50, { unique: true, help: 'Choose active Compliance & Data Protection administrators from the staff directory.' })],
    note: 'These times control review reminders. They do not change how long information is kept or grant permission to delete it.',
    unconfiguredNote: 'Requests can still be submitted and reviewed. Review dates and escalation reminders are unavailable until this setting is approved.',
  },
  partner_credential_requirements: {
    label: 'Partner credential requirements', category: 'Verification, trust, and credentials', department: 'compliance_data_protection',
    fields: [s('legalPolicyReference', 'Legal policy reference', { minLength: 1, maxLength: 300 }), s('approvedUntil', 'Approved until', { format: 'date-time', inputType: 'date', help: 'Choose the final approval date. The selected date is submitted at 00:00 UTC.' }), objectArray('requirements', 'Credential requirements', [
      s('profileKind', 'Profile kind', { help: 'Enter a profile type used for this specialty;' }),
      s('specialty', 'Specialty', { help: 'Enter an approved specialty value;' }),
      arr('requiredLicenseKinds', 'Required license kinds', strItem({ help: 'Enter approved licence types;' }), 0, 50, { unique: true }),
      b('insuranceRequired', 'Insurance required'), b('proxyVettingRequired', 'Proxy vetting required'),
    ], 0, 1000)],
    note: 'Add a row for every supported profile type and specialty. Entries are checked before saving.',
  },
  private_evidence: {
    label: 'Evidence upload policy', category: 'Verification, trust, and credentials', department: 'technical',
    fields: [n('maxBytes', 'Maximum file size (bytes)', 1024, 52428800)],
    note: 'This setting controls the maximum file size. Accepting a file does not approve identity, KYC, or title checks; each review has its own result.',
  },
  listing_verification: {
    label: 'Listing verification', category: 'Verification, trust, and credentials', department: 'listings_quality',
    fields: [s('policyReference', 'Policy reference', { minLength: 1, maxLength: 160 }), s('policyPath', 'Policy path', { pattern: '^/verification-policy/[A-Za-z0-9_-]{1,80}$' }), n('minimumPhotos', 'Minimum photos', 1, 20), arr('completedShotTypes', 'Completed shot types', enumItem(['exterior', 'living_area', 'kitchen', 'bedroom_or_main_room']), 1, 4, { unique: true }), n('offPlanRenderMinimum', 'Off-plan render minimum', 1, 20), n('offPlanSitePhotoMinimum', 'Off-plan site-photo minimum', 1, 20), arr('approvedSources', 'Approved evidence sources', enumItem(sourceOptions), 1, 3, { unique: true })],
  },
  profile_trust_scoring: {
    label: 'Profile trust scoring', category: 'Verification, trust, and credentials', department: 'trust_safety',
    fields: [objectArray('roles', 'Profile types', [
      e('kind', 'Profile type', trustRoleKinds),
      ...trustRoleFields.map(({ key, label, min, max }) => key === 'disputeDecayDays'
        ? nullable(key, label, 'number', { min, max, integer: true })
        : n(key, label, min, max)),
      obj('weights', 'Signal weights', ['identity', 'transactions', 'ratings', 'responsiveness', 'disputes', 'titleQuality', 'handoverRecord', 'reportAcceptance', 'turnaround', 'deals', 'dealTurnaround'].map((key) => n(key, key, 0, 100, { required: false }))),
    ], 1, 10)],
    note: 'Scoring rules determine eligibility and signal weights. Trust tier thresholds separately classify the resulting score.',
    unconfiguredNote: 'No scoring rules are approved yet. Enter the approved rules for each supported profile type you intend to score.',
  },
  trust_tier_thresholds: {
    label: 'Trust tier thresholds', category: 'Verification, trust, and credentials', department: 'data_market_intelligence',
    fields: [n('platinumMinimumScore', 'Platinum minimum score', 0, 100), n('goldMinimumScore', 'Gold minimum score', 0, 100), n('silverMinimumScore', 'Silver minimum score', 0, 100), n('bronzeMinimumScore', 'Bronze minimum score', 0, 100)],
  },
  title_verification_disclosure: {
    label: 'Title verification disclosure', category: 'Verification, trust, and credentials', department: 'legal_verification',
    fields: [s('policyReference', 'Policy reference', { minLength: 1, maxLength: 160 }), s('policyPath', 'Policy path', { pattern: '^/verification-policy/[A-Za-z0-9_-]{1,80}$' }), s('counselApprovalReference', 'Counsel approval reference', { minLength: 1, maxLength: 300 }), s('warrantyDisclosure', 'Warranty disclosure', { minLength: 1, maxLength: 500, help: 'Must state that the process is administrative validation and is not a statutory title warranty.' }), objectArray('sources', 'Sources', [s('key', 'Source key', { pattern: keyPattern }), s('label', 'Source label', { minLength: 1, maxLength: 120 })], 1, 50), objectArray('checks', 'Checks', [s('key', 'Check key', { pattern: keyPattern }), s('label', 'Check label', { minLength: 1, maxLength: 120 })], 1, 50)],
  },
  legacy_custody_movement: {
    label: 'Legacy custody movement', category: 'Private files and custody', department: 'compliance_data_protection',
    fields: [e('strategy', 'Custody strategy', ['sealed_quarantine_no_release']), s('legalPolicyReference', 'Legal policy reference', { minLength: 1, maxLength: 300 }), s('custodianReference', 'Custodian reference', { minLength: 1, maxLength: 300 }), s('retentionPolicyReference', 'Retention policy reference', { minLength: 1, maxLength: 300 }), arr('allowedReasons', 'Allowed custody reasons', strItem({ help: 'Use values approved for this policy.' }), 1, 100, { unique: true }), n('maxBytes', 'Maximum bytes', 1, 2147483648), n('transferTimeoutSeconds', 'Transfer timeout (seconds)', 1, 3600), n('attempts', 'Attempts', 1, 10), arr('retrySeconds', 'Retry delays (seconds)', numItem(1, 86400), 0, 10, { lengthFrom: 'attempts', help: 'Enter exactly one nondecreasing delay per attempt.' }), s('approvedUntil', 'Approved until', { format: 'date-time', inputType: 'date', help: 'Choose the final approval date. The selected date is submitted at 00:00 UTC.' })],
  },
  legacy_file_custody: {
    label: 'Legacy file custody', category: 'Private files and custody', department: 'compliance_data_protection',
    fields: [e('strategy', 'Custody strategy', ['metadata_hold_only']), s('legalPolicyReference', 'Legal policy reference', { minLength: 1, maxLength: 300 }), arr('allowedReasons', 'Allowed custody reasons', strItem({ help: 'Use values approved for this policy.' }), 1, 100, { unique: true }), s('approvedUntil', 'Approved until', { format: 'date-time', inputType: 'date', help: 'Choose the final approval date. The selected date is submitted at 00:00 UTC.' })],
  },
  legacy_file_mapping: {
    label: 'Legacy file mapping', category: 'Private files and custody', department: 'compliance_data_protection',
    fields: [s('legalPolicyReference', 'Legal policy reference', { minLength: 1, maxLength: 300 }), arr('manualSources', 'Manual mapping sources', enumItem(sourceOptions), 1, 3, { unique: true }), s('approvedUntil', 'Approved until', { format: 'date-time', inputType: 'date', help: 'Choose the final approval date. The selected date is submitted at 00:00 UTC.' })],
  },
  private_file_migration: {
    label: 'Private file migration', category: 'Private files and custody', department: 'technical',
    fields: [e('strategy', 'Migration strategy', ['cloudinary_provider_attestation']), s('legalPolicyReference', 'Legal policy reference', { minLength: 1, maxLength: 300 }), s('providerCapabilityReference', 'Provider capability reference', { minLength: 1, maxLength: 300 }), s('approvedUntil', 'Approved until', { format: 'date-time', inputType: 'date', help: 'Choose the final approval date. The selected date is submitted at 00:00 UTC.' }), n('attempts', 'Attempts', 1, 10), arr('retrySeconds', 'Retry delays (seconds)', numItem(1, 86400), 0, 10, { lengthFrom: 'attempts', help: 'Enter exactly one nondecreasing delay per attempt.' })],
  },
  legacy_bound_media: {
    label: 'Legacy bound media', category: 'Private files and custody', department: 'technical',
    fields: [s('legalPolicyReference', 'Legal policy reference', { minLength: 1, maxLength: 300 }), s('providerCapabilityReference', 'Provider capability reference', { minLength: 1, maxLength: 300 }), nullable('videoInspectorSha256', 'Video inspector SHA-256', 'string', { pattern: '^[A-Fa-f0-9]{64}$', help: 'Choose null or enter exactly 64 hexadecimal characters.' }), objectArray('entries', 'Media policy entries', [
      s('purpose', 'Legacy media purpose', { help: '' }), s('mimeType', 'MIME type', { pattern: '^[a-zA-Z0-9!#$&^_.+-]+/[a-zA-Z0-9!#$&^_.+-]+$', help: 'Enter a syntactically valid MIME type. Allowed file types depend on the selected purpose.' }), n('maxBytes', 'Maximum bytes', 1, 2147483648), nullable('maxDurationSeconds', 'Maximum duration (seconds)', 'number', { min: 1, max: 86400 }), n('maxSequencePages', 'Maximum sequence pages', 1, 100), arr('allowedVideoCodecs', 'Allowed video codecs', strItem({ help: 'Enter an approved codec name.' }), 0, 50, { unique: true }), arr('allowedAudioCodecs', 'Allowed audio codecs', strItem({ help: 'Enter an approved codec name.' }), 0, 50, { unique: true }), nullable('signatureHex', 'File signature (hex)', 'string', { pattern: '^(?:[A-Fa-f0-9]{2}){4,64}$' }),
    ], 1, 100), n('transferTimeoutSeconds', 'Transfer timeout (seconds)', 1, 3600), s('approvedUntil', 'Approved until', { format: 'date-time', inputType: 'date', help: 'Choose the final approval date. The selected date is submitted at 00:00 UTC.' })],
    note: 'File types, video settings and size limits are checked before saving.',
  },
  recommended_weights: {
    label: 'Recommended weights', category: 'Search and discovery', department: 'data_market_intelligence',
    fields: [n('verification', 'Verification weight', 0, 1, { integer: false }), n('media', 'Media weight', 0, 1, { integer: false }), n('freshness', 'Freshness weight', 0, 1, { integer: false }), n('profileCompleteness', 'Profile completeness weight', 0, 1, { integer: false }), n('sponsored', 'Sponsored weight', 0, 1, { integer: false })],
  },
  profile_completeness_criteria: {
    label: 'Profile completeness criteria', category: 'Search and discovery', department: 'data_market_intelligence',
    fields: [objectArray('criteria', 'Completeness criteria', [s('field', 'Public profile field', { help: 'Use a public profile field that is approved for this policy.' }), n('weight', 'Weight', 0, 1, { integer: false }), s('sourceReference', 'Source reference', { minLength: 1, maxLength: 240, pattern: '^RQS-03.*' })], 1, 1000)],
    note: 'The approved list of public profile fields is not available here yet. Do not include private identity or non-public details.',
  },
  sponsored_placements: {
    label: 'Sponsored placements', category: 'Search and discovery', department: 'data_market_intelligence',
    fields: [objectArray('placements', 'Sponsored placements', [s('placementId', 'Placement', { minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$' }), s('propertyId', 'Property', { pattern: '^[a-fA-F0-9]{24}$' }), e('status', 'Placement status', ['active', 'suspended', 'revoked']), s('startsAt', 'Starts at', { format: 'date-time', inputType: 'datetime-local', help: 'Choose the start date and time. It will be saved in UTC.' }), s('expiresAt', 'Expires at', { format: 'date-time', inputType: 'datetime-local', help: 'Choose the expiry date and time. It will be saved in UTC.' })], 0, 10000)],
    note: 'An active record does not guarantee placement eligibility; publication, advertiser, timing and revocation checks still apply.',
  },
  fx_search_rates: {
    label: 'FX search rates', category: 'Search and discovery', department: 'finance',
    fields: [b('enabled', 'FX source enabled'), s('provider', 'Provider', { minLength: 1, maxLength: 80, pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$' }), s('series', 'Rate series', { minLength: 1, maxLength: 160, pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$' }), n('maximumAgeMinutes', 'Maximum rate age (minutes)', 1, 525600), s('approvalReference', 'Approval reference', { minLength: 1, maxLength: 300 })],
    note: 'This setting selects an approved exchange-rate source. It does not set or create exchange rates.',
  },
  saved_search_cadence: {
    label: 'Saved-search cadence', category: 'Search and discovery', department: 'data_market_intelligence',
    fields: [s('defaultTimeZone', 'Default time zone', { maxLength: 100, help: 'Enter a valid IANA time zone. This is used when a saved search does not choose its own time zone; for example, Africa/Lagos.' }), s('dailyLocalTime', 'Daily local time', { inputType: 'time', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', help: 'Choose when daily saved-search alerts are scheduled in the selected time zone.' }), n('weeklyDayOfWeek', 'Weekly day (0 Sunday–6 Saturday)', 0, 6), s('weeklyLocalTime', 'Weekly local time', { inputType: 'time', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', help: 'Choose when weekly saved-search alerts are scheduled in the selected time zone.' })],
  },
  freshness: {
    label: 'Freshness', category: 'Search and discovery', department: 'listings_quality',
    fields: [n('reminderDays', 'Reminder after (days)', 1, 3650), n('needsConfirmationDays', 'Confirmation required after (days)', 1, 3650), n('checkoutPauseDays', 'Checkout pause after (days)', 1, 3650)],
  },
  owner_listing_cap: {
    label: 'Owner listing cap', category: 'Plans and payouts', department: 'trust_safety', fields: [n('activeListings', 'Maximum active listings', 1, 1000000)],
  },
  plan_publication_gates: {
    label: 'Plan publication gates', category: 'Plans and payouts', department: 'sales_partnerships',
    fields: [b('developer', 'Developer publication'), b('agency', 'Agency publication'), b('partner', 'Partner publication'), n('graceDays', 'Grace period (days)', 0, 365)],
  },
  profile_payout_setup: {
    label: 'Profile payout setup', category: 'Plans and payouts', department: 'finance',
    fields: [e('provider', 'Payout provider', ['monnify']), e('currency', 'Currency', ['NGN']), n('defaultSplitPercentage', 'Default split percentage', 0, 100, { integer: false }), s('legalPolicyReference', 'Legal policy reference', { minLength: 1, maxLength: 300 }), s('splitPolicyReference', 'Split policy reference', { minLength: 1, maxLength: 300 }), s('approvedUntil', 'Approved until', { format: 'date-time', inputType: 'date', help: 'Choose the final approval date. The selected date is submitted at 00:00 UTC.' })],
    note: 'Finance supplies the agreed payment split. This setting does not supply payment-service access details or confirm that payouts are ready.',
  },
  fee_schedule: {
    label: 'Fee schedule', category: 'Revenue and payments', department: 'finance',
    fields: [objectArray('entries', 'Approved fee entries', [
      e('code', 'Fee code', FEE_PRODUCTS.map((product) => product.code)),
      s('name', 'Product name', { minLength: 1 }), nullable('stream', 'Revenue stream', 'number', { min: 1, max: 3 }),
      nullable('route', 'Collection route', 'string'), b('enabled', 'Enabled'),
      e('payerRule', 'Payer rule', Object.keys(FEE_PAYER_OPTIONS)), nullable('basis', 'Fee basis', 'string'),
      nullable('mode', 'Mode', 'string'),
      e('vatTreatment', 'VAT treatment', ['taxable']), nullable('effectiveFrom', 'Effective from (ISO-8601)', 'string'),
      objectArray('currencies', 'Currency rules', [
        e('currency', 'Currency', ['NGN', 'USD']), nullable('amountMinor', 'Flat amount', 'number', { money: { wholeNaira: true } }),
        nullable('ratePercent', 'Rate percent', 'number'), nullable('unitAmountMinor', 'Unit amount', 'number', { money: { wholeNaira: true } }),
        arr('bands', 'Marginal bands', obj('_item', 'Band', [nullable('upToMinor', 'Up to amount', 'number', { money: { wholeNaira: true } }), nullable('ratePercent', 'Rate percent', 'number')]), 0, 100),
        nullable('minimumMinor', 'Minimum amount', 'number', { money: { wholeNaira: true } }), nullable('maximumMinor', 'Maximum amount', 'number', { money: { wholeNaira: true } }),
        arr('stateBandAmounts', 'State-band amounts', obj('_item', 'State band', [n('band', 'Band', 1, 3), n('amountMinor', 'Amount', 0, Number.MAX_SAFE_INTEGER, { money: { wholeNaira: true } })]), 0, 3, { required: false }),
      ], 0, 2),
    ], 1, 100)],
    note: 'Finance supplies a complete set of product entries and approved amounts. FP-06 needs both standard and protected rows. FP-23 and FP-24 stay disabled. An Executive may activate a revision immediately; other authorized Finance changes may need review.',
  },
  revenue_tax: {
    label: 'Revenue tax', category: 'Revenue and payments', department: 'finance',
    fields: [e('status', 'Tax adviser approved VAT status', ['not_registered', 'registered_7_5'])],
    note: 'Select only the status confirmed by Finance and its tax adviser. A prepared revision is pending independent approval.',
  },
  profile_billing_catalogue: {
    label: 'Profile billing catalogue', category: 'Revenue and payments', department: 'sales_partnerships',
    fields: [e('currency', 'Catalogue currency', ['NGN', 'USD']), objectArray('plans', 'Publication plans', [
      s('key', 'Plan key', { minLength: 1 }), s('label', 'Plan label', { minLength: 1 }), e('profileType', 'Profile type', ['developer', 'agency', 'partner']),
      objectArray('terms', 'Monthly and annual terms', [e('period', 'Period', ['monthly', 'annual']), n('amountMinor', 'Price', 0, Number.MAX_SAFE_INTEGER, { money: { wholeNaira: true } })], 2, 2),
      obj('entitlements', 'Plan entitlements', [n('activeProjects', 'Active projects', 0, Number.MAX_SAFE_INTEGER), n('activeListings', 'Active listings', 0, Number.MAX_SAFE_INTEGER), n('units', 'Units', 0, Number.MAX_SAFE_INTEGER), n('includedSeats', 'Included seats', 0, Number.MAX_SAFE_INTEGER), n('promotionCreditsMinor', 'Promotion credit value', 0, Number.MAX_SAFE_INTEGER, { money: {} })]),
    ], 0, 100), obj('additionalSeat', 'Additional seat terms', [s('label', 'Seat label', { minLength: 1 }), objectArray('terms', 'Monthly and annual terms', [e('period', 'Period', ['monthly', 'annual']), n('amountMinor', 'Price', 0, Number.MAX_SAFE_INTEGER, { money: { wholeNaira: true } })], 2, 2)]),
    arr('renewalMethods', 'Approved renewal methods', enumItem(['saved_card', 'transfer_invoice', 'direct_debit']), 0, 3, { unique: true })],
    note: 'This is the only current source of plan and seat prices. No price or entitlement is prefilled for an unconfigured policy; independent approval is required.',
  },
  financial_execution_controls: {
    label: 'Financial execution controls', category: 'Revenue and payments', department: 'finance',
    fields: [s('effectiveFrom', 'Effective from', { format: 'date-time', inputType: 'datetime-local', help: 'Choose when these limits take effect. The selected local time is saved in UTC.' }), objectArray('currencyLimits', 'Currency limits', [
      e('currency', 'Currency', ['NGN', 'USD']), n('maxSingleTransferMinor', 'Maximum single transfer', 1, Number.MAX_SAFE_INTEGER, { money: {} }), n('maxDailyTransferMinor', 'Maximum daily transfers', 1, Number.MAX_SAFE_INTEGER, { money: {} }),
      n('maxRecurringChargeMinor', 'Maximum recurring charge', 1, Number.MAX_SAFE_INTEGER, { money: {} }), n('maxRefundMinor', 'Maximum refund', 1, Number.MAX_SAFE_INTEGER, { money: {} }), n('maxCreditNoteMinor', 'Maximum credit note', 1, Number.MAX_SAFE_INTEGER, { money: {} }),
      n('noFaultRecoveryMinor', 'No-fault recovery amount', 0, Number.MAX_SAFE_INTEGER, { required: false, money: {}, help: 'Enter an amount in increments of 0.02.' }), n('refundApprovalThresholdMinor', 'Refund approval threshold', 0, Number.MAX_SAFE_INTEGER, { required: false, money: {} }), n('creditNoteApprovalThresholdMinor', 'Credit-note approval threshold', 0, Number.MAX_SAFE_INTEGER, { required: false, money: {} }),
    ], 1, 2), e('noFaultCostRecovery', 'No-fault cost recovery', ['split_equally', 'waive']), s('reference', 'Approved control reference', { minLength: 1 })],
    note: 'Finance must supply approved limits. Independent approval is required before these controls become active.',
  },
  title_verification_state_bands: {
    label: 'Title-verification state bands', category: 'Revenue and payments', department: 'finance',
    fields: [n('gazetteerRevision', 'Current approved gazetteer revision', 1, Number.MAX_SAFE_INTEGER), s('effectiveFrom', 'Effective from', { format: 'date-time', inputType: 'datetime-local', help: 'Choose when these costs take effect. The selected local time is saved in UTC.' }),
      objectArray('states', 'States and FCT (37 entries)', [s('stateId', 'State name', { minLength: 24, maxLength: 24, pattern: '^[a-fA-F0-9]{24}$', patternMessage: 'Choose a state from the approved gazetteer list.', inputType: 'hidden' }), n('band', 'Band', 1, 3, { help: '1 — Digitised registry; 2 — Officers based in the state; 3 — Travel required. Choose the approved band; it is not assigned automatically.' }), n('registrySearchCostMinor', 'Registry search cost', 0, Number.MAX_SAFE_INTEGER, { money: { fixedCurrency: 'NGN', wholeNaira: true } }), s('registrySearchReference', 'Registry search reference', { minLength: 1, maxLength: 300 }),
        e('travelCostMode', 'Travel cost mode', [], { help: 'At cost cannot produce a payable quote until the actual travel amount is known.' }), nullable('travelCostMinor', 'Travel cost', 'number', { min: 0, max: Number.MAX_SAFE_INTEGER, money: { fixedCurrency: 'NGN', wholeNaira: true }, visibleWhen: { field: 'travelCostMode', equals: 'flat' } }), nullable('travelCostReference', 'Travel cost reference', 'string', { minLength: 1, maxLength: 300, visibleWhen: { field: 'travelCostMode', oneOf: ['flat', 'at_cost'] } }),
        s('registryRecipientSubAccountCode', 'Registry Monnify subaccount code', { required: false, maxLength: 120, pattern: '^[A-Za-z0-9_-]{1,120}$', patternMessage: 'Use the approved subaccount code with letters, numbers, hyphens, or underscores.', help: 'Enter the approved Monnify subaccount code. Positive pass-through charges need recipient routing before a quote can be payable.' }), s('travelRecipientSubAccountCode', 'Travel Monnify subaccount code', { required: false, maxLength: 120, pattern: '^[A-Za-z0-9_-]{1,120}$', patternMessage: 'Use the approved subaccount code with letters, numbers, hyphens, or underscores.', help: 'Enter the approved Monnify subaccount code. Positive pass-through charges need recipient routing before a quote can be payable.' }),
      ], 37, 37)],
    note: 'Use the current approved gazetteer state list and Finance-approved costs and recipients. No state, band, price, or recipient is generated in the browser. Changes require independent approval.',
  },
  partner_service_terms: {
    label: 'Partner service terms', category: 'Partner services', department: 'third_party_network',
    fields: [
      objectArray('services', 'Partner services', [
        e('kind', 'Partner type', PARTNER_SERVICE_KINDS),
        e('serviceKey', 'Service', PARTNER_SERVICE_KEYS),
        s('label', 'Service label', { minLength: 1 }),
        arr('specialties', 'Specialties', enumItem(PARTNER_SPECIALTIES), 1, PARTNER_SPECIALTIES.length, { unique: true }),
        arr('paymentTerms', 'Payment terms', enumItem(PARTNER_PAYMENT_TERMS.map(({ value }) => value)), 1, PARTNER_PAYMENT_TERMS.length, { unique: true }),
        nullable('depositPercent', 'Deposit percentage', 'number', { min: 0, max: 100 }),
      ], PARTNER_SERVICE_DEFINITIONS.length, PARTNER_SERVICE_DEFINITIONS.length),
      n('newPartnerMinimumCompletedJobs', 'Completed jobs before other payment terms', 1, 1_000_000, { help: 'A new partner may use only on-acceptance terms until completing this number of qualifying paid jobs.' }),
      n('reportAcceptanceHours', 'Report acceptance window (hours)', 1, 8760),
      n('aboutWordLimit', 'Partner About word limit', 1, 1000),
      n('matchCandidateLimit', 'Automatic matching candidate limit', 1, 100),
    ],
    note: 'This setting controls service names, eligible specialties and payment options for new bookings. It does not verify a professional, approve a service offering, set prices or activate payments. Partner credentials, service review, Finance fees and service availability are checked separately. Partner job payments currently use NGN only.',
    unconfiguredNote: 'Partner service terms have not been set up. Configure every supported service, its label, at least one eligible specialty and at least one payment term. No choices or starting values are supplied.',
  },
  promotion_campaign_controls: {
    label: 'Promotion campaign controls', category: 'Revenue and payments', department: 'sales_partnerships',
    fields: [objectArray('currencyRules', 'Currency minimum bids', [e('currency', 'Currency', ['NGN', 'USD']), n('minimumBidMinor', 'Minimum bid', 1, Number.MAX_SAFE_INTEGER, { money: { wholeNaira: true } })], 1, 2)],
    note: 'Sales & Partnerships supplies approved minimum bids. Independent approval is required.',
  },
  commercial_uses: {
    label: 'Commercial uses', category: 'Listings and data', department: 'listings_quality',
    fields: [objectArray('entries', 'Commercial-use entries', [s('key', 'Use key', { pattern: keyPattern }), s('label', 'Label', { minLength: 1, maxLength: 100 })], 1, 500)],
  },
  power_capacity_units: {
    label: 'Power capacity units', category: 'Listings and data', department: 'listings_quality',
    fields: [arr('units', 'Power capacity units', strItem({ minLength: 1, maxLength: 20 }), 1, 20, { unique: true })],
  },
  retention: {
    label: 'Retention', category: 'Listings and data', department: 'compliance_data_protection',
    fields: [
      n('transactionYears', 'Transaction retention (years)', 1, 100),
      n('unusedPersonalDataDays', 'Unused personal-data retention (days)', 1, 36500),
      s('legalPolicyReference', 'Legal policy reference', { minLength: 1 }),
      s('retentionScheduleVersion', 'Retention schedule version', { required: false, maxLength: 80, pattern: '^[A-Za-z0-9._-]{1,80}$' }),
      ...retentionPeriodFields.map(({ key, label, help }) => n(key, label, 1, 36500, { required: false, help })),
    ],
    note: 'Saving this setting does not immediately delete information or allow financial records and staff audit records to be removed.',
    unconfiguredNote: 'No approved retention setting is available yet. Enter the required transaction period, unused personal-data period, and legal policy reference below. The periods shown are the current website defaults until you change them.',
  },
} satisfies Record<string, AdminPolicyDefinition>;

export type AdminPolicyKey = keyof typeof definitions;
export type AdminPolicyCategory = (typeof definitions)[AdminPolicyKey]['category'];
export type AdminPolicyEditorKind = 'schema';

export const adminPolicyRegistry = Object.entries(definitions).map(([key, definition]) => ({ key: key as AdminPolicyKey, ...definition }));
export const adminPolicyKeys = adminPolicyRegistry.map(({ key }) => key);

export const getAdminPolicyMetadata = (key: AdminPolicyKey): AdminPolicyDefinition => definitions[key];
export const getAdminPolicyCategories = () => [...new Set(adminPolicyRegistry.map(({ category }) => category))];
