/**
 * Frontend copy of the currently mounted partner service terms contract.
 * Keep this list aligned with the backend policy registry. There is no API
 * that returns the supported service matrix.
 */
export interface PartnerServiceDefinition {
  kind: string;
  serviceKey: string;
  title: string;
  specialties: readonly string[];
}

export const PARTNER_SERVICE_DEFINITIONS: readonly PartnerServiceDefinition[] = [
  ...[
    ['proxy_visit', 'Proxy visit'],
    ['proxy_inspection', 'Proxy inspection'],
    ['live_guided_video_tour', 'Live guided video tour'],
    ['condition_report', 'Condition report'],
    ['snagging_report', 'Snagging report'],
    ['neighbourhood_visit_report', 'Neighbourhood visit report'],
    ['termite_pest_inspection', 'Termite and pest inspection'],
    ['handover_attendance', 'Handover attendance'],
    ['builder_condition_assessment', 'Builder condition assessment'],
  ].map(([serviceKey, title]) => ({ kind: 'inspection_partner', serviceKey, title, specialties: ['proxy_visitor', 'property_inspector', 'snagging_inspector', 'builder', 'termite_pest_inspector'] } as PartnerServiceDefinition)),
  ...[
    ['title_search', 'Title search'],
    ['due_diligence', 'Due diligence'],
    ['agreement_review', 'Agreement review'],
    ['conveyancing_task', 'Conveyancing task'],
    ['escrow_condition', 'Escrow condition'],
    ['template_drafting', 'Template drafting'],
    ['transfer_cost_estimate', 'Transfer cost estimate'],
    ['transaction_tax_advice', 'Transaction tax advice'],
  ].map(([serviceKey, title]) => ({ kind: 'legal_partner', serviceKey, title, specialties: ['lawyer', 'law_firm', 'tax_adviser'] } as PartnerServiceDefinition)),
  ...[
    ['milestone_verification', 'Milestone verification'],
    ['structural_report', 'Structural report'],
    ['survey_report', 'Survey report'],
    ['architect_drawing_review', 'Architect drawing review'],
    ['planning_approval_check', 'Planning approval check'],
    ['cost_progress_certification', 'Cost progress certification'],
    ['materials_testing', 'Materials testing'],
    ['geotechnical_investigation', 'Geotechnical investigation'],
    ['flood_risk_assessment', 'Flood risk assessment'],
  ].map(([serviceKey, title]) => ({
    kind: 'engineering_survey_partner', serviceKey, title,
    specialties: ['civil_engineer', 'structural_engineer', 'mep_engineer', 'geotechnical_engineer', 'flood_risk_assessor', 'land_surveyor', 'architect', 'town_planner', 'quantity_surveyor', 'materials_testing_laboratory'],
  } as PartnerServiceDefinition)),
  { kind: 'valuation_partner', serviceKey: 'valuation_report', title: 'Valuation report', specialties: ['valuer'] },
  { kind: 'buyers_agent', serviceKey: 'buyer_representation', title: 'Buyer representation', specialties: ['real_estate_agent'] },
  { kind: 'sellers_agent', serviceKey: 'seller_mandate', title: 'Seller mandate', specialties: ['real_estate_agent'] },
];

export const PARTNER_KIND_LABELS: Readonly<Record<string, string>> = {
  inspection_partner: 'Inspection partners',
  legal_partner: 'Legal partners',
  engineering_survey_partner: 'Engineering and survey partners',
  valuation_partner: 'Valuation partners',
  buyers_agent: 'Buyer’s agents',
  sellers_agent: 'Seller’s agents',
};

export const PARTNER_SPECIALTY_LABELS: Readonly<Record<string, string>> = {
  proxy_visitor: 'Proxy visitor', property_inspector: 'Property inspector', snagging_inspector: 'Snagging inspector',
  builder: 'Builder', termite_pest_inspector: 'Termite and pest inspector', lawyer: 'Lawyer', law_firm: 'Law firm',
  tax_adviser: 'Tax adviser', civil_engineer: 'Civil engineer', structural_engineer: 'Structural engineer',
  mep_engineer: 'MEP engineer', geotechnical_engineer: 'Geotechnical engineer', flood_risk_assessor: 'Flood risk assessor',
  land_surveyor: 'Land surveyor', architect: 'Architect', town_planner: 'Town planner',
  quantity_surveyor: 'Quantity surveyor', materials_testing_laboratory: 'Materials testing laboratory',
  valuer: 'Valuer', real_estate_agent: 'Real estate agent',
};

export const PARTNER_PAYMENT_TERMS = [
  { value: 'upfront', label: 'Upfront', explanation: 'The full amount is due before work begins.' },
  { value: 'on_completion', label: 'On completion', explanation: 'Payment is due when the work is completed or submitted.' },
  { value: 'on_acceptance', label: 'On acceptance', explanation: 'Payment is held until the customer accepts the report, subject to the acceptance window.' },
  { value: 'deposit_plus_balance', label: 'Deposit plus balance', explanation: 'A percentage is due first; the remaining balance is due later.' },
] as const;

export const PARTNER_SERVICE_KINDS = [...new Set(PARTNER_SERVICE_DEFINITIONS.map(({ kind }) => kind))];
export const PARTNER_SERVICE_KEYS = PARTNER_SERVICE_DEFINITIONS.map(({ serviceKey }) => serviceKey);
export const PARTNER_SPECIALTIES = [...new Set(PARTNER_SERVICE_DEFINITIONS.flatMap(({ specialties }) => specialties))];

export const createBlankPartnerServiceTermsValue = () => ({
  services: PARTNER_SERVICE_DEFINITIONS.map(({ kind, serviceKey }) => ({
    kind,
    serviceKey,
    label: '',
    specialties: [] as string[],
    paymentTerms: [] as string[],
    depositPercent: null as number | null,
  })),
  newPartnerMinimumCompletedJobs: '',
  reportAcceptanceHours: '',
  aboutWordLimit: '',
  matchCandidateLimit: '',
});
