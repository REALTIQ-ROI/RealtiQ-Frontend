export type UserRole = 'buyer' | 'owner' | 'proxy_inspector' | 'admin';
export * from './virtualTour';
export * from './phase2';
export type { StructuredPropertyFacts } from './phase45';
import type { StructuredPropertyFacts } from './phase45';
import type { VirtualTourProvider, VirtualTourSummary } from './virtualTour';

export type PropertyType = 'house' | 'apartment' | 'commercial' | 'villa' | 'penthouse' | 'estate';
export type PropertyStatus = 'available' | 'under_offer' | 'sold' | 'not_released';
export type PropertyPaymentType = 'outright' | 'installment' | 'escrow';
export type PropertyCategory = 'residential' | 'commercial' | 'mixed_use' | string;
export type PropertyCompletionStage = 'off_plan' | 'unfinished' | 'finished' | 'renovation' | string;
export type PropertyCurrency = 'NGN' | 'USD' | 'GBP' | string;
export type ProjectType =
  | 'estate'
  | 'apartment_development'
  | 'residential'
  | 'commercial'
  | 'mixed_use'
  | 'housing_project'
  | 'other';
export type ProjectStatus =
  | 'draft'
  | 'upcoming'
  | 'ongoing'
  | 'completed'
  | 'sold_out'
  | 'suspended';
export type ListingType = 'ready' | 'off_plan';
export type OffPlanDevelopmentStatus =
  | 'planned'
  | 'pre_construction'
  | 'foundation'
  | 'structural'
  | 'roofing'
  | 'finishing'
  | 'completed';
export type TourType = 'open_house' | 'private_showing' | 'show_home' | 'live_guided_video_tour' | 'virtual_paid' | 'staging_view';
export type TourMode = 'physical' | 'virtual';
export type TourStatus = 'pending' | 'approved' | 'rejected' | 'completed' | 'cancelled';
export type CartItemType =
  | 'title_document_view'
  | 'proxy_inspection_escrow'
  | 'property_market_analytics'
  | 'paid_virtual_tour';
export type CartStatus =
  | 'active'
  | 'checkout_pending'
  | 'checked_out'
  | 'abandoned';
export type CartCheckoutStatus =
  | 'pending'
  | 'payment_initialized'
  | 'partially_paid'
  | 'reconciliation_required'
  | 'paid'
  | 'allocation_processing'
  | 'completed'
  | 'partially_failed'
  | 'failed'
  | 'expired'
  | 'refunded'
  | 'partially_refunded';
export type AllocationStatus =
  | 'pending'
  | 'processing'
  | 'allocated'
  | 'failed'
  | 'refunded';
export type InstallmentStatus = 'pending' | 'active' | 'overdue' | 'defaulted' | 'completed' | 'cancelled';
export type PropertyApprovalStatus = 'draft' | 'pending_review' | 'approved' | 'rejected';

export interface MediaItem {
  url: string;
  public_id: string;
  publicId?: string;
  resourceType?: 'image' | 'video' | 'raw' | string;
  type: 'image' | 'video' | 'raw';
  _id?: string;
  assetId?: string;
  versionId?: string;
  uploadSection?: string | null;
  /** Local draft metadata. Never sent in a listing request. */
  uploadProfileId?: string;
  /** Server projection of a canonical or protected media field. */
  canonicalField?: string;
  protectedMediaItem?: string;
  caption?: string;
  altText?: string;
  source?: string;
  attribution?: string;
  capturedAt?: string;
  milestone?: string;
  isCover?: boolean;
}

export interface ProjectUnit {
  unitName?: string;
  unitNumber?: string;
  block?: string;
  phase?: string;
  floor?: string;
  plotNumber?: string;
}

export interface ProjectUnitTypeSummary {
  id: string;
  version: number;
  projectVersion: number;
  canonicalFields: Record<string, unknown>;
  effectiveFields: Record<string, unknown>;
  fieldSources: Record<string, { sourceLevel: string; state: string }>;
  media?: ProjectMedia[];
}

export interface ProjectMedia {
  url: string;
  public_id?: string;
  publicId?: string;
  type: 'image' | 'video';
  assetId?: string;
  versionId?: string;
  canonicalField?: string;
  protectedMediaItem?: string;
  uploadSection?: string;
  caption?: string;
  altText?: string;
  source?: string;
  attribution?: string;
  capturedAt?: string;
  milestone?: string;
  isCover?: boolean;
}

export interface OffPlanPaymentMilestone {
  sequence: number;
  title?: string;
  description?: string;
  percentage?: number;
  amount?: number;
  dueDate?: string;
  constructionStage?: string;
}

export interface OffPlan {
  developmentStatus?: OffPlanDevelopmentStatus;
  constructionProgress?: number;
  expectedCompletionDate?: string;
  constructionStartDate?: string;
  handoverDate?: string;
  completedAt?: string;
  reservationAmount?: number;
  minimumInitialDeposit?: number;
  installmentAvailable?: boolean;
  installmentDurationMonths?: number;
  paymentPlanDescription?: string;
  paymentMilestones?: OffPlanPaymentMilestone[];
  totalUnitsPlanned?: number;
  unitsAvailable?: number;
  unitType?: string;
  floorPlanAvailable?: boolean;
  showUnitAvailable?: boolean;
  constructionUpdatesEnabled?: boolean;
  lastConstructionUpdateAt?: string;
  developerGuaranteeInformation?: string;
  refundPolicy?: string;
  riskDisclosure?: string;
}

export interface OffPlanSummary {
  developmentStatus?: OffPlanDevelopmentStatus;
  constructionProgress?: number;
  expectedCompletionDate?: string;
  installmentAvailable?: boolean;
  minimumInitialDeposit?: number;
}

export interface ProjectSummary {
  _id: string;
  name: string;
  slug: string;
  projectType: ProjectType;
  status: ProjectStatus;
  isPublished?: boolean;
  coverImage?: { url: string } | null;
  virtualTourProviderOverride: VirtualTourProvider | null;
}

export interface ProjectCard extends ProjectSummary {
  shortDescription?: string;
  location: { state?: string; city?: string; area?: string };
  minimumPrice?: number;
  maximumPrice?: number;
  currency?: string;
  totalUnits: number;
  availableUnits: number;
  soldUnits?: number;
  isFeatured: boolean;
  developer?: { name?: string; kind?: string; trust?: import('./profileTrust').ProfileTrust | null };
  offPlanSummary?: {
    totalOffPlanUnits: number;
    availableOffPlanUnits: number;
    minimumOffPlanPrice?: number;
    maximumOffPlanPrice?: number;
    priceRangesByCurrency?: ProjectPriceRangesByCurrency;
  };
  matchingUnitCount?: number;
  underOfferUnits?: number;
  priceRangesByCurrency?: ProjectPriceRangesByCurrency;
  priceAggregateState?: string;
  unpricedAvailableCount?: number;
  matchingRanges?: Record<string, unknown>;
}

export interface ProjectCurrencyPriceRange {
  minimum: number | null;
  maximum: number | null;
  pricedCount: number;
  priceOnApplicationCount: number;
}

export type ProjectPriceRangesByCurrency = Partial<Record<'NGN' | 'USD', ProjectCurrencyPriceRange>>;

export interface ProjectUnitSummary {
  totalUnitCount?: number;
  availableUnitCount?: number;
  underOfferUnitCount?: number;
  soldUnitCount?: number;
  verifiedListingCount?: number;
  priceRangesByCurrency?: ProjectPriceRangesByCurrency;
  unpricedAvailableCount?: number;
  bedrooms?: { minimum: number | null; maximum: number | null };
  internalFloorAreaSqm?: { minimum: number | null; maximum: number | null };
  propertyTypes?: string[];
  categories?: string[];
  unitTypes?: unknown[];
  buildStages?: Record<string, number>;
  handoverMonths?: string[];
  earliestHandoverMonth?: string | null;
  [key: string]: unknown;
}

export interface ProjectLocationLandmark {
  name: string;
  distance?: string;
  type?: string;
}

export interface ProjectOwnerSummary {
  id?: string;
  _id?: string;
  name?: string;
  ownerVerified?: boolean;
  ratingAverage?: number;
}

export interface ProjectDetail extends ProjectCard {
  version?: number;
  canonicalFields?: Record<string, unknown>;
  canonicalEffectiveFields?: Record<string, unknown>;
  effectiveFields?: Record<string, unknown>;
  fieldSources?: Record<string, { sourceLevel: string; state: string }>;
  unitTypes?: Array<{ id: string; version: number; canonicalFields?: Record<string, unknown>; effectiveFields?: Record<string, unknown>; fieldSources?: Record<string, { sourceLevel: string; state: string }> }>;
  publication?: { published: boolean; publishedUnitCount: number; blockedUnitCount: number; blockedUnits: Array<{ unitId: string; blockers: Array<{ field: string; code: string }> }>; projectBlockers?: Array<{ field: string; code: string }> };
  description?: string;
  address?: string;
  country?: string;
  state?: string;
  city?: string;
  area?: string;
  coordinates?: PropertyCoordinates | null;
  locationPoint?: { type?: 'Point'; coordinates: [number, number] } | null;
  media?: ProjectMedia[];
  amenities?: string[];
  features?: string[];
  nearbyLandmarks?: ProjectLocationLandmark[];
  currency?: string;
  completionDate?: string;
  launchDate?: string;
  isPublished?: boolean;
  publishedAt?: string;
  owner?: ProjectOwnerSummary;
  propertyPreview?: Property[];
  propertyCount?: number;
  availablePropertyCount?: number;
  verifiedPropertyCount?: number;
  unitSummary?: ProjectUnitSummary;
  faqs?: Array<{ question: string; answer: string }>;
  approvedQuestionCount?: number;
  reviewSummary?: Record<string, unknown>;
}

export interface ConstructionUpdate {
  _id: string;
  property?: string;
  project?: string;
  createdBy?: string;
  developmentStatus: OffPlanDevelopmentStatus;
  progressPercentage: number;
  title: string;
  description?: string;
  media?: ProjectMedia[];
  updateDate?: string;
  createdAt?: string;
}

export interface ConstructionUpdateListResponse {
  updates: ConstructionUpdate[];
  total: number;
  page: number;
  limit: number;
}

export type ImportRowStatus = 'valid' | 'invalid' | 'removed' | 'imported' | 'failed';
export type ImportSessionStatus =
  | 'uploaded'
  | 'parsed'
  | 'ready'
  | 'queued'
  | 'processing'
  | 'importing'
  | 'partial'
  | 'completed'
  | 'partially_completed'
  | 'failed'
  | 'cancelled'
  | 'expired';

export interface ImportMessage {
  field?: string;
  code?: string;
  message: string;
}

export interface ProjectImportRow {
  rowNumber: number;
  status: ImportRowStatus;
  data?: Record<string, unknown>;
  errors: ImportMessage[];
  warnings: ImportMessage[];
  property?: string | null;
  failureReason?: string;
}

export interface ProjectImportSession {
  importSessionId: string;
  _id?: string;
  project: {
    id: string;
    name?: string;
  };
  status: ImportSessionStatus;
  originalFileName?: string;
  fileType?: 'csv' | 'xlsx';
  uploadedAt?: string;
  expiresAt?: string;
  completedAt?: string;
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    removedRows: number;
    importedRows: number;
    failedRows: number;
  };
  rows: ProjectImportRow[];
}

export interface ProjectImportListItem {
  _id: string;
  project: string;
  landlord?: string;
  originalFileName?: string;
  fileType?: 'csv' | 'xlsx';
  status: ImportSessionStatus;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  removedRows: number;
  importedRows: number;
  failedRows: number;
  uploadedAt?: string;
  completedAt?: string;
}

export interface ProjectImportSchemaField {
  name: string;
  required: boolean;
  allowedValues?: string[];
}

export interface ProjectImportSchema {
  limits: {
    maxRows: number;
    maxFileMB: number;
    expiryHours: number;
  };
  requiredFields: string[];
  delimiter: string;
  fields: ProjectImportSchemaField[];
  unsupportedFields: string[];
}

export interface PropertyCoordinates {
  lat: number;
  lng: number;
}

export interface PropertyOwner {
  _id?: string;
  id?: string;
  name: string;
  email?: string;
  phone?: string;
  selfieUrl?: string;
  ownerVerified?: boolean;
  ratingAverage?: number;
}

export type KycStatus = 'pending' | 'approved' | 'rejected' | string;

export interface UserKyc {
  _id?: string;
  fullLegalName?: string;
  nationalId?: string;
  address?: string;
  idDocumentUrl?: string;
  selfieUrl?: string;
  status: KycStatus;
  submittedAt?: string;
  reviewedAt?: string;
}

export interface Property {
  _id: string;
  canonicalFields?: Record<string, unknown>;
  canonicalEffectiveFields?: Record<string, unknown>;
  effectiveCanonicalFields?: Record<string, unknown>;
  canonicalFieldProvenance?: Record<string, { sourceLevel: string; state: string }>;
  canonicalUnitTypeId?: string;
  id?: string;
  publicReference?: string | null;
  title: string;
  price: number;
  location: string;
  propertyType: PropertyType | string;
  bedrooms: number;
  bathrooms: number;
  description: string;
  squareFeet?: number;
  structuredFacts?: StructuredPropertyFacts;
  category?: PropertyCategory;
  completionStage?: PropertyCompletionStage;
  currency?: PropertyCurrency;
  paymentTypes: PropertyPaymentType[];
  version?: number;
  coordinates?: PropertyCoordinates | null;
  locationPoint?: { type?: 'Point'; coordinates: [number, number] } | null;
  media: MediaItem[];
  status: PropertyStatus;
  approvalStatus?: PropertyApprovalStatus;
  rejectionReason?: string;
  approvedAt?: string;
  rejectedAt?: string;
  featured?: boolean;
  amenities?: string[];
  views?: number;
  saves?: number;
  ownerId?: PropertyOwner | string;
  buyerId?: PropertyOwner | string;
  createdAt?: string;
  updatedAt?: string;
  titleVerification?: PropertyTitleVerificationSummary;
  /** Public/admin listing-verification policy metadata, when included by the property verification response. */
  policyReference?: string;
  policyPath?: string;
  titleDocumentStatus?: PropertyTitleVerificationStatus | 'not_uploaded' | 'not_submitted';
  titleVerificationLookupId?: string | null;
  titleDocumentReferences?: TitleDocumentReference[];
  owner?: PropertyOwner;
  ownerProfile?: { kind?: string; name?: string; trust?: import('./profileTrust').ProfileTrust | null } | null;
  previousPrice?: number;
  priceLastChangedAt?: string;
  priceChangePercentage?: number;
  priceChangeDirection?: 'increase' | 'decrease' | 'unchanged' | string;
  marketActivity?: {
    metric: 'market_interest' | 'views' | 'saves' | 'inquiries' | 'purchases' | string;
    level: 'low' | 'medium' | 'high' | 'very_high' | string;
    score: number;
    periodDays: number;
  };
  project?: ProjectSummary | null;
  projectUnit?: ProjectUnit;
  listingType?: ListingType;
  offPlan?: OffPlan;
  offPlanSummary?: OffPlanSummary;
  virtualTour?: VirtualTourSummary;
  virtualTourProviderOverride?: VirtualTourProvider | null;
}

export interface PropertyDetail extends Property {
  virtualTour: VirtualTourSummary;
}

export interface ManagedPropertyDetail extends PropertyDetail {
  virtualTourProviderOverride: VirtualTourProvider | null;
}

export const propertyPublicReference = (property?: Pick<Property, 'publicReference' | '_id'> | null): string =>
  property?.publicReference || '';

export const propertyRouteReference = (property?: Pick<Property, 'publicReference' | '_id' | 'id'> | null): string =>
  property?.publicReference || property?._id || property?.id || '';

export const propertyDisplayReference = (property?: Pick<Property, 'publicReference'> | null): string =>
  property?.publicReference || 'Reference pending';

export const resolveOwnerId = (ownerId?: PropertyOwner | string): string => {
  if (!ownerId) return '';
  return typeof ownerId === 'string' ? ownerId : ownerId._id || ownerId.id || '';
};

export const resolvePropertyOwnerId = (property?: Pick<Property, 'owner' | 'ownerId'> | null): string =>
  resolveOwnerId(property?.owner) || resolveOwnerId(property?.ownerId);

export const resolveBuyerId = (buyerId?: PropertyOwner | string): string => {
  if (!buyerId) return '';
  return typeof buyerId === 'string' ? buyerId : buyerId._id || buyerId.id || '';
};

export interface User {
  _id: string;
  name: string;
  email: string;
  role: UserRole;
  phone?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  accountStatus?: string;
  ownerVerified?: boolean;
  favourites?: string[];
  ratingAverage?: number;
  ratingCount?: number;
  kyc?: UserKyc | null;
  recentlyViewed?: string[];
  savedSearches?: string[];
  propertyCount?: number;
  isVerified?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpdateUserPayload {
  name?: string;
  phone?: string;
}

export interface AdminStats {
  totalUsers: number;
  totalProperties: number;
  activeListings: number;
  buyerVisibleListings?: number;
  soldProperties: number;
  totalInquiries: number;
  totalRevenue: number;
  totalProxyInspectors?: number;
  pendingProxyInspectorApprovals?: number;
  approvedProxyInspectors?: number;
  suspendedProxyInspectors?: number;
  totalProxyInspectionRequests?: number;
  activeProxyInspectionJobs?: number;
  completedProxyInspectionJobs?: number;
  disputedProxyInspectionJobs?: number;
  proxyInspectionGrossVolume?: number;
  proxyInspectionRevenue?: number;
  proxyInspectorPayoutTotal?: number;
}

export interface Payment {
  id: string;
  propertyId: string;
  buyerId: string;
  amount: number;
  status: 'pending' | 'paid' | 'failed';
  createdAt: string;
}

export interface PaymentUser {
  _id: string;
  name: string;
  email: string;
}

export interface PaymentProperty {
  _id: string;
  publicReference?: string | null;
  title: string;
  price: number;
  location: string;
}

export interface PaystackData {
  status: string;
  gateway_response: string;
  channel: string;
  currency: string;
  fees: number;
}

export interface ApiPayment {
  _id: string;
  user: PaymentUser | null;
  property: PaymentProperty | null;
  guestIdentity?: object | null;
  purpose?: string;
  amount: number;
  currency?: 'NGN' | 'USD';
  status: 'pending' | 'paid' | 'failed' | 'canceled';
  reference: string;
  createdAt: string;
  paystackData?: PaystackData;
  metadata?: {
    canceledBy?: string;
    canceledAt?: string;
    cancellationReason?: string;
    [key: string]: unknown;
  };
}

export type VerifyPaymentResponse =
  | {
  verified: true;
  payment: {
    _id: string;
    user?: string;
    property?: string | null;
    status: 'pending' | 'paid' | 'failed' | 'canceled' | 'reversed';
    reference: string;
    purpose?: string;
    fulfilledAt?: string;
    amount?: number;
    metadata?: {
      paymentPurpose?: string;
      requestedAccessMode?: PaidAccessMode;
      documentId?: string;
      propertyId?: string;
    };
  };
}
  | { verified: false; status?: 'pending' | 'failed' | 'canceled' | 'reversed'; payment?: undefined };

export interface AuthResponse {
  user: User;
  token: string;
}

export interface LoginPayload {
  email: string;
  password: string;
  role?: UserRole;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  buyerProfile?: {
    structure: 'individual' | 'company' | 'cooperative';
    name?: string;
  };
}

export interface PropertyFilters {
  queryVersion?: 'canonical-v1';
  search?: string;
  sort?: 'recommended' | 'newest' | 'price_asc' | 'price_desc' | 'handover_soonest' | 'verified_first' | 'recently_reduced' | 'largest_reduction' | 'bedrooms_desc' | 'floor_area_desc' | 'highest_rated' | 'trust_tier' | 'newest_most_recent' | 'recent' | 'price_low_to_high' | 'price_high_to_low' | 'handover_date_soonest' | 'price_reduced_largest_drop' | 'bedrooms_most' | 'bedrooms' | 'floor_area_largest' | 'floor_area';
  minPrice?: number;
  maxPrice?: number;
  propertyType?: string;
  bedrooms?: number;
  bathrooms?: number;
  exactBedrooms?: number | '6+';
  minBedrooms?: number;
  maxBedrooms?: number;
  exactFullBathrooms?: number;
  minFullBathrooms?: number;
  maxFullBathrooms?: number;
  internalFloorArea?: number;
  unitFootprint?: number;
  plotSize?: number;
  ownerId?: string;
  category?: PropertyCategory;
  completionStage?: PropertyCompletionStage;
  currency?: PropertyCurrency;
  status?: PropertyStatus | 'all' | 'under_offer' | 'sold';
  includeUnderOffer?: boolean;
  includeSold?: boolean;
  projectId?: string;
  projectSlug?: string;
  hasProject?: boolean;
  listingType?: ListingType;
  developmentStatus?: OffPlanDevelopmentStatus;
  minConstructionProgress?: number;
  maxConstructionProgress?: number;
  completionBefore?: string;
  completionAfter?: string;
  installmentAvailable?: boolean;
  north?: number;
  south?: number;
  east?: number;
  west?: number;
  zoom?: number;
  mapActive?: boolean;
  mapZoom?: number;
  verified?: boolean;
  activityMetric?: 'market_interest' | 'views' | 'saves' | 'inquiries' | 'purchases';
  activityLevel?: 'low' | 'medium' | 'high' | 'very_high';
  activityPeriod?: '7d' | '30d' | '90d';
  page?: number;
  limit?: number;
}

export interface Inquiry {
  id: string;
  propertyId: string;
  fullName: string;
  email: string;
  message: string;
  inquiryType: string;
  status: 'open' | 'closed';
  createdAt: string;
  userId?: string;
  ownerId?: string;
}

export interface CreateInquiryContact {
  fullName: string;
  email: string;
  phone?: string;
  message: string;
  inquiryType: string;
  leadUpdatesOptIn?: boolean;
  comparisonContextOptIn?: boolean;
}

export type CreateInquiryPayload = CreateInquiryContact & (
  | { propertyId: string; propertyIds?: never }
  | { propertyIds: string[]; propertyId?: never }
);

export interface InquiryProperty {
  id?: string;
  _id?: string;
  publicReference?: string;
  title: string;
  location?: string | null;
  status?: string | null;
}

export interface InquiryUser {
  _id: string;
  name: string;
  email: string;
}

export interface ApiInquiry {
  _id?: string;
  property: InquiryProperty | string;
  id?: string;
  inquiryGroupId?: string;
  selectedProperties?: Array<InquiryProperty & { id: string }>;
  userId?: string | null;
  user?: InquiryUser;
  ownerId: string;
  fullName?: string;
  email?: string;
  phone?: string;
  inquirer?: string;
  message: string;
  inquiryType: string;
  status: 'open' | 'closed';
  createdAt: string;
  updatedAt?: string;
  version: number;
  leadUpdatesOptIn?: boolean;
  comparisonContextOptIn?: boolean;
  buyerOptedIntoComparisonContext?: boolean;
}

export const resolveInquiryProperty = (property: ApiInquiry['property']): InquiryProperty | null =>
  typeof property === 'string' ? null : property;

export const resolveInquiryId = (inquiry: Pick<ApiInquiry, '_id' | 'id'>): string => inquiry.id || inquiry._id || '';

export const resolveInquiryProperties = (inquiry: Pick<ApiInquiry, 'property' | 'selectedProperties'>): InquiryProperty[] => {
  if (inquiry.selectedProperties?.length) return inquiry.selectedProperties;
  const property = resolveInquiryProperty(inquiry.property);
  return property ? [property] : [];
};

export interface TourPropertySummary {
  _id: string;
  id?: string;
  publicReference?: string | null;
  title?: string;
  location?: string;
  propertyType?: PropertyType | string;
  media?: MediaItem[];
}

export interface TourListingPropertySummary {
  id: string;
  publicReference?: string | null;
  title?: string;
  location?: string;
  status?: string;
}

export interface TourParticipant {
  _id: string;
  name: string;
  email?: string;
  role?: UserRole;
}

export interface Tour {
  id: string;
  property: TourListingPropertySummary | null;
  type: TourType;
  mode: TourMode;
  scheduledAt: string;
  startsAt?: string;
  endsAt?: string;
  notes?: string;
  status: TourStatus;
  version: number;
  calendarId?: string;
  calendarVersion?: number;
  slotId?: string;
  video?: { state: string; provider?: string };
  createdAt: string;
  updatedAt: string;
}

export interface TourRequestPayload {
  propertyId: string;
  type: Exclude<TourType, 'open_house' | 'virtual_paid' | 'staging_view'>;
  mode: TourMode;
  scheduledAt: string;
  calendarId: string;
  calendarVersion: number;
  slotId: string;
  notes?: string;
}

export type TourCalendarScopeKind = 'profile' | 'project' | 'unit_type' | 'property';
export interface TourCalendarSlot {
  slotId?: string;
  startsAt: string;
  endsAt: string;
  assignedToIdentityId?: string | null;
}
export interface TourCalendarDto {
  id: string;
  scopeKind: TourCalendarScopeKind;
  scopeId: string;
  version: number;
  liveGuidedEnabled: boolean;
  slots: TourCalendarSlot[];
  updatedAt: string;
}
export interface TourCalendarEnvelope {
  calendar: TourCalendarDto | null;
  inheritedFrom: TourCalendarScopeKind | null;
  inheritedCalendar: TourCalendarDto | null;
  effectiveCalendarId: string | null;
  liveVideoReadiness?: LiveVideoReadiness;
}
export interface LiveVideoReadiness {
  state: 'seller_not_enabled' | 'provider_unavailable' | 'provider_unhealthy' | 'provider_stale' | 'scheduler_disabled' | 'scheduler_unhealthy' | 'scheduler_not_running' | 'scheduler_starting' | 'provider_unverified' | 'ready' | string;
  sellerOption?: 'enabled' | 'disabled' | string;
  provider?: { state: 'unavailable' | 'configured_unverified' | 'unhealthy' | 'stale' | 'healthy' | string; reasonCode?: string | null; lastSuccessAt?: string | null };
  scheduler?: { state: 'disabled' | 'not_running' | 'unhealthy' | 'stale' | 'starting' | 'running' | 'healthy' | string; lastAttemptAt?: string | null; lastSuccessAt?: string | null; reasonCode?: string | null };
  reasonCode?: string | null;
}
export interface TourAvailability {
  state: 'available' | 'not_offered' | 'not_configured' | string;
  reasonCode?: string;
  property?: { id: string; publicReference?: string };
  calendarId?: string;
  calendarVersion?: number;
  slots: Array<{ slotId: string; startsAt: string; endsAt: string }>;
  pagination?: { page: number; limit: number; total: number; pages: number };
  liveVideoReadiness?: LiveVideoReadiness;
}
export interface TourVideoSession {
  tourId: string;
  joinAvailable?: boolean;
  state: 'queued' | 'processing' | 'ready' | 'reconciliation_required' | 'ended' | string;
  provider?: 'zoom' | string;
  readiness?: LiveVideoReadiness;
  lastErrorCode?: string | null;
  version?: number;
}

export interface TourVideoSessionToken {
  sdkKey: string;
  signature: string;
  sessionName: string;
  userName: string;
  /** Display hint only. Zoom applies the role encoded by the server-signed SDK token. */
  role: string | number;
  expiresAt?: string;
  expiresIn?: number;
}

export interface CartItemResponse {
  id: string;
  itemType: CartItemType;
  resourceId: string;
  resourceModel: string;
  quantity: number;
  unitAmount: number;
  amount: number;
  description?: string;
  metadata?: Record<string, unknown>;
  addedAt?: string;
}

export interface CartResponse {
  cartId: string;
  currency: 'NGN';
  subtotal: number;
  itemCount: number;
  status: CartStatus;
  items: CartItemResponse[];
}

export type AddCartItemRequest =
  | { itemType: 'title_document_view'; resourceId: string }
  | { itemType: 'proxy_inspection_escrow'; resourceId: string }
  | { itemType: 'property_market_analytics'; accessType?: 'one_time' | 'daily' | 'monthly' }
  | { itemType: 'paid_virtual_tour'; resourceId: string };

export interface CartEligibilityParams {
  itemType: CartItemType;
  resourceId?: string;
  accessType?: 'one_time' | 'daily' | 'monthly';
}

export interface CartEligibilityResponse {
  eligible: boolean;
  amount?: number;
  description?: string;
  reason?: string;
}

export interface CartCheckoutInitializeResponse {
  redirectUrl: string | null;
  authorizationUrl: string | null;
  reference: string;
  checkoutId: string;
  totalAmount: number;
  currency: 'NGN';
  pending: boolean;
  reconciliationRequired?: boolean;
  initializationState?: 'pending' | 'outcome_unknown' | string;
  paymentParts: CartCheckoutPaymentPart[];
}

export interface CartCheckoutPaymentPart {
  key: string;
  custody: 'merchant_collection' | 'segregated_escrow';
  paymentId: string;
  reference: string;
  amount: number;
  currency: 'NGN';
  state: 'reserved' | 'initializing' | 'initialized' | 'outcome_unknown' | 'paid' | 'failed' | 'replaced' | 'late_paid_held';
  redirectUrl: string | null;
  providerCode: string | null;
}

export interface CartCheckoutItemDetail {
  id: string;
  type: CartItemType;
  resourceId: string;
  description?: string;
  amount: number;
  status: AllocationStatus;
  allocationId?: string;
  failureReason?: string;
}

export interface CartCheckoutDetail {
  checkoutId: string;
  profileId?: string;
  paymentReference?: string;
  totalAmount: number;
  currency: 'NGN';
  status: CartCheckoutStatus;
  initializationState?: 'pending' | 'outcome_unknown' | string;
  paymentParts: CartCheckoutPaymentPart[];
  expiresAt?: string;
  items: CartCheckoutItemDetail[];
}

export interface CartCheckoutListQuery {
  page?: number;
  limit?: number;
  status?: CartCheckoutStatus;
  paymentReference?: string;
  startDate?: string;
  endDate?: string;
}

export interface AdminCartCheckoutListQuery extends CartCheckoutListQuery {
  user?: string;
}

export interface CartCheckoutListResponse {
  checkouts: CartCheckoutDetail[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminCartCheckoutDetail {
  checkout: CartCheckoutDetail;
  user?: {
    _id: string;
    name: string;
    email: string;
  };
  payment?: ApiPayment;
  allocations?: unknown[];
  platformTransactions?: unknown[];
}

export type InstallmentFrequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'custom';
export type InstallmentScheduleItemStatus =
  | 'pending'
  | 'due'
  | 'partially_paid'
  | 'paid'
  | 'overdue'
  | 'waived'
  | 'cancelled';
export type InstallmentMilestoneType =
  | 'initial_deposit'
  | 'scheduled_payment'
  | 'inspection_completed'
  | 'document_verified'
  | 'construction_stage'
  | 'handover'
  | 'final_payment'
  | 'custom';
export type InstallmentConditionType =
  | 'buyer_confirmation'
  | 'seller_confirmation'
  | 'inspection_completed'
  | 'document_verified'
  | 'construction_stage'
  | 'handover'
  | 'admin_approval'
  | 'custom';

export interface InstallmentNotificationHistory {
  type: string;
  notificationKey?: string;
  status?: 'attempted' | 'sent' | 'failed' | string;
  attemptedAt?: string;
  sentAt?: string;
  failedAt?: string;
  failureReason?: string;
  metadata?: Record<string, unknown>;
}

export interface InstallmentCondition {
  _id?: string;
  type: InstallmentConditionType;
  description?: string;
  required?: boolean;
  satisfied?: boolean;
  satisfiedBy?: string | TourParticipant;
  satisfiedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type TitleVerificationStatus =
  | 'pending'
  | 'under_review'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'revoked'
  | 'superseded';

export type ExternalAnchorStatus =
  | 'not_configured'
  | 'not_requested'
  | 'pending'
  | 'anchoring'
  | 'anchored'
  | 'failed';

export type PropertyTitleVerificationStatus =
  | 'not_submitted'
  | 'pending'
  | 'under_review'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'revoked';

export type TitleDocumentType =
  | 'c_of_o'
  | 'global_c_of_o'
  | 'governors_consent'
  | 'deed_of_assignment'
  | 'deed_of_sub_lease'
  | 'letter_of_allocation'
  | 'registered_survey'
  | 'excision'
  | 'gazette'
  | 'approved_building_plan'
  | 'r_of_o'
  | 'other'
  | 'survey_plan'
  | 'certificate_of_occupancy'
  | 'allocation_letter'
  | 'excision_document';

export type TitleDocumentPolicyMode = 'private' | 'paid_view_once' | 'paid_view_multiple' | 'on_request';
export type PaidAccessMode = 'view_once' | 'view_multiple';

export interface PublicTitleDocument {
  id: string;
  publicReference?: string;
  publicVerificationId?: string | null;
  documentType: TitleDocumentType;
  title: string;
  verificationStatus: TitleVerificationStatus;
  verified: boolean;
  accessMode: TitleDocumentPolicyMode;
  price: number | null;
}

export interface ManagedTitleDocument extends PublicTitleDocument {
  fileSizeBytes?: number;
  originalFileName?: string;
  contentValidation?: { state: string; validatedAt?: string | null };
  version?: number;
  submissionVersion: number;
  previousDocument?: string | null;
  accessPolicy: {
    enabled: boolean;
    mode: TitleDocumentPolicyMode;
    price: number;
    buyerPassEnabled?: boolean;
  };
  submittedAt?: string;
  rejectionReason?: string | null;
  publicVerificationId?: string | null;
}

export interface TitleDocumentAccessStatus {
  hasAccess: boolean;
  paymentRequired: boolean;
  price: number | null;
  canRequest?: boolean;
  requestState?: 'none' | 'pending' | 'approved' | 'declined' | 'revoked' | 'expired' | string;
  pricingState?: 'configured' | 'unavailable' | string;
  pricingErrorCode?: string | null;
  mode?: PaidAccessMode;
  verificationStatus?: TitleVerificationStatus;
  viewed?: boolean;
  remainingViews?: number;
  viewCount?: number;
  message?: string;
  purchaseState?: 'not_started' | 'pending' | 'processing' | 'checkout_ready' | 'reconciliation_required' | 'active' | 'consumed' | 'failed' | 'unknown' | string;
  documentVersion?: { documentId?: string; versionId?: string; submissionVersion?: number; current?: boolean } | null;
  checkout?: {
    id?: string;
    state?: string;
    jobState?: string;
    paymentState?: string;
    reference?: string;
    amountMinor?: number;
    currency?: string;
    checkoutUrl?: string | null;
    expiresAt?: string | null;
    attempts?: number;
    nextAttemptAt?: string | null;
    errorCode?: string | null;
  } | null;
}

export interface ViewerSession {
  sessionToken: string;
  contentUrl: string;
  expiresAt: string;
  documentVersion?: number | { versionId?: string; submissionVersion?: number; contentHash?: string };
  watermark: {
    heading: string;
    viewer: string;
    access?: string;
    property: string;
    timestamp: string;
  };
  controls: {
    download: false;
    print: false;
  };
}

export interface TitleDocumentAnalytics {
  successfulPayments: number;
  uniqueViewers: number;
  totalViews: number;
  consumedViewOnce: number;
  revenue: number;
}

export interface WalletSummary {
  totalCredits: number;
  totalDebits: number;
  netRevenue: number;
  availableRevenue: number;
  transactionCount: number;
  breakdown: {
    titleDocumentViews: number;
    tourPayments: number;
    proxyInspectionRevenue?: number;
    other: number;
    refunds: number;
  };
}

export type WalletTransactionType = 'title_document_view' | 'tour_payment' | 'platform_fee' | 'proxy_inspection_commission' | 'proxy_inspection_buyer_fee' | 'proxy_inspection_refund' | 'property_analytics_access' | 'other';
export type WalletTransactionStatus = 'pending' | 'completed' | 'reversed' | 'refunded';

export interface WalletTransaction {
  id: string;
  type: WalletTransactionType;
  direction: 'credit' | 'debit';
  amount: number;
  paymentReference: string;
  propertyReference?: string;
  status: WalletTransactionStatus;
  createdAt: string;
  updatedAt: string;
}

export type TitleRiskSeverity = 'low' | 'medium' | 'high' | 'critical' | string;

export interface TitleRiskFlag {
  _id?: string;
  type: string;
  severity: TitleRiskSeverity;
  message: string;
  relatedProperty?: string | Property;
  relatedVerification?: string;
  detectedAt?: string;
  resolved?: boolean;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  resolutionNotes?: string | null;
}

export interface TitleVerificationPropertyRef {
  _id?: string;
  id?: string;
  title?: string;
  location?: string;
  status?: string;
}

export interface TitleVerification {
  verificationId: string;
  documentId?: string;
  reviewNotes?: string | null;
  propertyId?: string | TitleVerificationPropertyRef;
  property?: string | TitleVerificationPropertyRef;
  owner?: string | User;
  document?: string;
  documentType?: TitleDocumentType;
  status: TitleVerificationStatus;
  badgeLabel?: string;
  hashAlgorithm?: string;
  submissionHash?: string | null;
  verifiedDocumentHash?: string | null;
  publicVerificationId?: string | null;
  publicVerificationUrl?: string | null;
  publishedAt?: string | null;
  registryRecordId?: string | null;
  externalAnchorStatus?: ExternalAnchorStatus;
  externalAnchor?: TitleExternalAnchor;
  ledgerTransactionId?: string | null;
  ledgerTransactionUrl?: string | null;
  ledgerNetwork?: string | null;
  fileSizeBytes?: number;
  mimeType?: string;
  originalFileName?: string;
  submittedBy?: string | User;
  submittedAt?: string;
  reviewedAt?: string | null;
  approvedAt?: string | null;
  rejectionReason?: string | null;
  revocationReason?: string | null;
  revokedAt?: string | null;
  verificationVersion?: number;
  riskFlags?: TitleRiskFlag[];
  previousVerification?: string | null;
}

export interface TitleVerificationLog {
  _id: string;
  action: string;
  previousStatus?: string;
  newStatus?: string;
  note?: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface PropertyTitleVerificationSummary {
  status: PropertyTitleVerificationStatus;
  badgeLabel?: string;
  verificationId?: string | null;
  registryRecordId?: string | null;
  publicVerificationId?: string | null;
  verifiedAt?: string | null;
  publishedAt?: string | null;
  externalAnchorStatus?: ExternalAnchorStatus;
  documentHash?: string | null;
  verifiedDocumentHash?: string | null;
}

export interface TitleDocumentRecord {
  _id?: string;
  publicReference?: string | null;
  property?: string;
  owner?: string;
  title?: string;
  documentType?: TitleDocumentType;
  category?: 'title_document' | 'property_document' | 'general' | string;
  resourceType?: 'image' | 'video' | 'raw' | string;
  mimeType?: string;
  originalFileName?: string;
  fileSizeBytes?: number;
  titleVerificationFrozen?: boolean;
  titleVerificationId?: string;
  accessStatusEndpoint?: string;
  viewerEndpoint?: string;
  contentHash?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface TitleDocumentReference {
  publicReference?: string | null;
  documentType?: TitleDocumentType;
  verificationStatus?: PropertyTitleVerificationStatus | 'not_submitted';
  publicVerificationId?: string | null;
}

export interface TitleExternalAnchor {
  enabled?: boolean;
  status: ExternalAnchorStatus;
  provider?: string | null;
  network?: string | null;
  transactionId?: string | null;
  transactionUrl?: string | null;
  anchoredAt?: string | null;
  failureReason?: string | null;
}

export interface PublicRegistryRecord {
  publicVerificationId: string;
  publicVerificationUrl?: string;
  registry?: string;
  property?: { id?: string; publicReference?: string; title?: string; location?: string };
  documentType?: TitleDocumentType;
  documentHash?: string;
  hashAlgorithm?: string;
  legalReviewStatus?: string;
  registryStatus: 'active' | 'revoked' | 'superseded' | string;
  verificationVersion?: number;
  sequenceNumber?: number;
  previousRecordHash?: string | null;
  recordHash?: string;
  signature?: string;
  signatureAlgorithm?: string;
  signingKeyId?: string;
  signatureStatus?: 'signed' | 'not_configured' | string;
  approvedAt?: string;
  publishedAt?: string;
  revokedAt?: string | null;
  revocationReason?: string | null;
  supersededBy?: string | null;
  externalAnchor?: TitleExternalAnchor;
  disclaimer?: string;
}

export interface RegistryIntegrity {
  publicVerificationId: string;
  recordHashValid?: boolean;
  signatureValid?: boolean;
  previousRecordLinkValid?: boolean;
  registryStatus?: string;
  externalAnchorStatus?: ExternalAnchorStatus;
}

export interface RegistryDocumentMatchResult {
  matches: boolean;
  publicVerificationId?: string;
  hashAlgorithm?: string;
  uploadedDocumentHash?: string;
  registeredDocumentHash?: string;
  documentHash?: string;
  verificationStatus?: string;
  registryStatus?: string;
  ledgerTransactionId?: string | null;
  message?: string;
}

export interface RegistryPublicKey {
  keyId?: string;
  algorithm?: string;
  publicKey?: string;
  configured: boolean;
}

export interface RegistrySnapshot {
  snapshotDate: string;
  firstSequenceNumber?: number | null;
  lastSequenceNumber?: number | null;
  recordCount?: number;
  snapshotHash?: string;
  previousSnapshotHash?: string | null;
  signature?: string;
  signatureAlgorithm?: string;
  signingKeyId?: string;
  signatureStatus?: string;
  generatedAt?: string;
  externalAnchor?: TitleExternalAnchor & { failureReason?: string | null };
}

export interface RegistrySnapshotManifest {
  snapshotDate: string;
  snapshotHash?: string;
  records: Array<{
    publicVerificationId: string;
    sequenceNumber: number;
    recordHash: string;
  }>;
}

export interface InstallmentScheduleItem {
  _id?: string;
  sequence: number;
  title: string;
  description?: string;
  dueDate?: string;
  expectedAmount: number;
  paidAmount?: number;
  remainingAmount?: number;
  outstandingPenaltyAmount?: number;
  status?: InstallmentScheduleItemStatus;
  milestoneType?: InstallmentMilestoneType;
  conditions?: InstallmentCondition[];
  paymentIds?: Array<string | ApiPayment>;
  notificationHistory?: InstallmentNotificationHistory[];
  paidAt?: string;
  dueAt?: string;
  overdueAt?: string;
  completedAt?: string;
  waivedAt?: string;
  cancelledAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface LegacyInstallmentSchedule {
  frequency?: InstallmentFrequency | string;
  notes?: string;
}

export interface InstallmentPaymentRecord {
  _id?: string;
  amount: number;
  status?: string;
  reference?: string;
  paidAt?: string;
  createdAt?: string;
  paymentPurpose?: string;
  purpose?: string;
  installment?: string;
  scheduleItem?: string;
}

export type InstallmentPenaltyStatus = 'outstanding' | 'partially_paid' | 'paid' | 'waived' | string;

export interface InstallmentPenaltyRecord {
  _id: string;
  installment: string | Installment;
  scheduleItem?: string;
  intervalNumber?: number;
  penaltyType?: 'percentage' | string;
  percentageValue?: number;
  calculatedAgainstAmount?: number;
  penaltyAmount?: number;
  outstandingAmount?: number;
  paidAmount?: number;
  status?: InstallmentPenaltyStatus;
  reason?: string;
  appliedAt?: string;
  paidAt?: string;
  waivedAt?: string;
  waivedBy?: string | TourParticipant;
  waiverReason?: string;
  paymentIds?: Array<string | ApiPayment>;
  createdAt?: string;
  updatedAt?: string;
}

export interface Installment {
  _id: string;
  version?: number;
  property?: Property | TourPropertySummary | string;
  propertyId?: string | Property | TourPropertySummary;
  user?: TourParticipant | string;
  buyer?: TourParticipant | string;
  buyerId?: string | TourParticipant;
  ownerId?: string | TourParticipant;
  totalAmount: number;
  remainingBalance: number;
  paidAmount?: number;
  principalAmount?: number;
  principalPaidAmount?: number;
  principalRemainingBalance?: number;
  totalPenaltyAmount?: number;
  paidPenaltyAmount?: number;
  outstandingPenaltyAmount?: number;
  totalOutstandingBalance?: number;
  frequency?: InstallmentFrequency | string;
  startDate?: string;
  endDate?: string;
  gracePeriodHours?: number;
  defaultAfterDays?: number;
  maximumMissedPayments?: number;
  paymentCount?: number;
  status: InstallmentStatus;
  schedule?: InstallmentScheduleItem[] | LegacyInstallmentSchedule;
  paymentHistory?: InstallmentPaymentRecord[];
  amountPaid?: number;
  totalInstallments?: number;
  installmentsPaid?: number;
  installmentsRemaining?: number;
  nextDueAmount?: number;
  nextDueDate?: string;
  nextPaymentAmount?: number;
  nextPaymentDueDate?: string;
  completedAt?: string;
  overdueAt?: string;
  defaultedAt?: string;
  cancelledAt?: string;
  lastPaymentAt?: string;
  notificationHistory?: InstallmentNotificationHistory[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AutomaticInstallmentCreatePayload {
  propertyId: string;
  frequency: Exclude<InstallmentFrequency, 'custom'>;
  numberOfInstallments: number;
  initialDeposit?: number;
  startDate: string;
  gracePeriodHours?: number;
}

export interface CustomInstallmentCreatePayload {
  propertyId: string;
  totalAmount: number;
  gracePeriodHours?: number;
  schedule: Array<{
    sequence: number;
    title: string;
    milestoneType: InstallmentMilestoneType;
    expectedAmount: number;
    dueDate: string;
    conditions?: Array<{
      type: InstallmentConditionType;
      description?: string;
      required?: boolean;
    }>;
  }>;
}

export type InstallmentCreatePayload = AutomaticInstallmentCreatePayload | CustomInstallmentCreatePayload;

export interface InstallmentPaymentPayload {
  amount?: number;
  scheduleItemId?: string;
  fxConfirmationId?: string;
}

export interface InstallmentPaymentResponse {
  installment: Installment;
  redirectUrl: string;
  reference: string;
  amount: number;
  paymentId?: string;
}

export interface InstallmentScheduleResponse {
  installmentId: string;
  nextPaymentDueDate?: string;
  schedule: InstallmentScheduleItem[];
}
