import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import NotificationMessage from '../ui/NotificationMessage';
import { readProjectPin } from '../../utils/projectPin';
import { addressFromCanonicalFields, formatCanonicalPropertyAddress } from '../../utils/propertyAddress';
import { ApiRequestError } from '../../lib/axios';
import { titleUploadError } from '../../utils/titleUploadError';
import { listingMediaIssueMessages, listingMediaReferences } from '../../utils/listingMedia';
import { assertMediaProfile } from '../../utils/listingMediaRemoval';
import MediaUploader from './MediaUploader';
import { readPropertyWizardDraft, writePropertyWizardDraft, clearPropertyWizardDraft } from './propertyWizardDraft';
import LocationCascadeFields from './LocationCascadeFields';
import { resolveCurrentLocationCascade, type LocationCascadeSelection, type LocationSuggestionLevel } from '../../services/locationService';
import { RequiredMark, FieldError } from '../ui/RequiredMark';
import { TitleDocumentStaging, type TitleStagingRecovery } from '../title/TitleDocumentStaging';
import { projectService } from '../../services/projectService';
import type { CreatePropertyPayload, TitleDocumentUploadMetadata } from '../../services/propertyService';
import type { ListingType, MediaItem, OffPlanDevelopmentStatus, OffPlanPaymentMilestone, ProjectCard, Property, PropertyPaymentType } from '../../types';
import StructuredFactsFields from './StructuredFactsFields';
import { sellerStructuredFacts, validateStructuredFacts } from '../../features/phase45/structuredFacts';
import type { StructuredPropertyFacts } from '../../types/phase45';
import { parseCanonicalInput, serializeCanonicalChanges } from '../../utils/canonicalFieldRegistry';
import { PropertyListingDetails, propertyDetailKeys, propertyDetailSections } from './PropertyListingDetails';
import CanonicalFieldMutationsEditor from '../canonical/CanonicalFieldMutationsEditor';
import { useCanonicalFieldDictionary } from '../../hooks/useCanonicalFieldDictionary';
import { canonicalMutationAllowed, reconcileCanonicalFieldRegistry, serializeCanonicalMutationDrafts, type CanonicalMutationDraft } from '../../utils/canonicalFieldRegistry';
import type { ProjectUnitTypeSummary } from '../../types';
import {
  normalizePaymentTypesForForm,
  PROPERTY_PAYMENT_TYPE_ORDER,
  propertyPaymentTypeIcons,
  propertyPaymentTypeLabels,
} from '../../utils/propertyPaymentTypes';
import { amenityGroupsForField, dictionaryVocabularyOptions, effectiveCanonicalValue, fieldVocabularyOptions, propertyTypesForCategory } from '../../utils/propertyVocabulary';
import { isTransactionFeePayer, listingBlockerErrors, listingBlockers, listingControl, readTransactionFeePayer, transactionFeePayers } from '../../utils/listingReadiness';

const commercialExtraFields = ['commercialUse', 'powerCapacity', 'powerBackup'];

export type PropertyFormPayload = Omit<CreatePropertyPayload, 'publicationAction'> & {
  publicationAction?: 'save_draft' | 'submit_for_review';
};

interface PropertyFormProps {
  submissionBlocked?: boolean;
  titleStagingRecovery?: TitleStagingRecovery;
  initialData?: Partial<Property & CreatePropertyPayload & { status: string }>;
  onSubmit: (data: PropertyFormPayload & { status?: string }) => Promise<Property | void>;
  isLoading?: boolean;
  submitLabel?: string;
  allowSubmitForReview?: boolean;
  mode?: 'create' | 'edit';
  localDraftScope?: string;
  mediaIssues?: Array<{ field: string; code?: string }>;
  onMediaIssuesCleared?: () => void;
  submissionError?: ApiRequestError | null;
}

const LISTING_TYPE_OPTIONS: Array<{ value: ListingType; label: string }> = [
  { value: 'ready', label: 'Ready' },
  { value: 'off_plan', label: 'Off-Plan' },
];
const DEVELOPMENT_STATUS_OPTIONS: OffPlanDevelopmentStatus[] = ['planned', 'pre_construction', 'foundation', 'structural', 'roofing', 'finishing', 'completed'];
const inputClass =
  'w-full bg-surface-container-low rounded-lg px-4 py-3 text-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all';
const labelClass = 'block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1.5';
const errorClass = 'text-error text-xs mt-1';
const AddressFieldFeedback = ({ field, message }: { field: string; message?: string }) =>
  message ? <span id={`address-validation-${field}`} className="sr-only">{message}</span> : null;

const canonicalText = (fields: Record<string, unknown> | undefined, key: string): string => {
  const value = fields?.[key];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
};

const canonicalTextOrFallback = (fields: Record<string, unknown> | undefined, key: string, fallback: unknown): string => {
  if (Object.prototype.hasOwnProperty.call(fields ?? {}, key)) return canonicalText(fields, key);
  return typeof fallback === 'string' || typeof fallback === 'number' ? String(fallback) : '';
};

const canonicalBoolean = (fields: Record<string, unknown> | undefined, key: string): string => {
  const value = fields?.[key];
  return typeof value === 'boolean' ? String(value) : '';
};

const savedCanonicalFields = [
  ['state', 'State'], ['lga', 'Local Government Area'], ['area', 'Area'], ['projectPin', 'Map pin'],
  ['headline', 'Listing headline'], ['description', 'Listing description'], ['otherAmenity', 'Other amenity'], ['listingKind', 'Listing kind'],
  ['advertiserDisplay', 'Advertiser display'], ['propertyLiveVideo', 'Live video available'],
  ['gatedEstate', 'Gated estate'], ['estateName', 'Estate name'], ['streetAddress', 'Street address'],
  ['houseNumber', 'House number'], ['unitOrFlatNumber', 'Unit or flat number'],
  ['estateAccessStreet', 'Estate access street'], ['estateInternalStreet', 'Estate internal street'],
  ['estateHouseUnitNumber', 'Estate house or unit number'], ['accessRoadConditions', 'Access road conditions'], ['commercialFrontage', 'Commercial frontage'],
  ['commercialFloorsOrUnits', 'Commercial floors or units'], ['loadingVehicleAccess', 'Loading vehicle access'],
  ['loadingVehicleAccessType', 'Loading access type'], ['liftCount', 'Lift count'], ['fitOut', 'Fit-out'],
] as const;

const savedCanonicalValue = (fields: Record<string, unknown>, key: string): string => {
  if (!Object.prototype.hasOwnProperty.call(fields, key)) return 'Missing from property response';
  const value = fields[key];
  if (value === null) return 'Explicit null';
  if (value === false) return 'False (explicit)';
  if (value === true) return 'True (explicit)';
  if (value === 0) return '0 (explicit)';
  if (value === '') return 'Empty string (explicit)';
  if (key === 'projectPin' && value && typeof value === 'object') {
    const pin = readProjectPin(value);
    return `${String(pin?.latitude ?? '—')}, ${String(pin?.longitude ?? '—')}`;
  }
  if (Array.isArray(value)) return value.map(String).join(', ') || 'Empty array (explicit)';
  return typeof value === 'string' || typeof value === 'number' ? String(value) : 'Current value';
};

// An empty control is unanswered. Zero and false are explicit answers, never defaults.
const validate = (data: PropertyFormPayload & { status?: string }, mode: 'create' | 'edit', hadPaymentTypes: boolean, priceOnApplication: boolean, submittingForReview: boolean): Record<string, string> => {
  const errs: Record<string, string> = {};
  if (mode === 'create' && submittingForReview && !data.title?.trim()) errs.title = 'Title is required';
  if (!priceOnApplication && data.price === undefined && mode === 'create' && submittingForReview) errs.price = 'Enter an asking price or select Price on application.';
  if (data.price !== undefined && data.price < 0) errs.price = 'Price cannot be negative';
  if (data.price !== undefined && !Number.isFinite(data.price)) errs.price = 'Price must be a valid number';
  if (mode === 'create' && submittingForReview && !data.location?.trim() &&
    !data.canonicalFields?.streetAddress && !data.canonicalFields?.estateAccessStreet) errs.location = 'Enter a location or the applicable street address.';
  if (!data.propertyType && mode === 'create' && submittingForReview) errs.propertyType = 'Property type is required';
  if (data.bedrooms !== undefined && (!Number.isInteger(data.bedrooms) || data.bedrooms < 0)) errs.bedrooms = 'Bedrooms must be a non-negative whole number';
  if (data.bathrooms !== undefined && (!Number.isInteger(data.bathrooms) || data.bathrooms < 0)) errs.bathrooms = 'Bathrooms must be a non-negative whole number';
  if (!data.description?.trim() && mode === 'create' && submittingForReview) errs.description = 'Description is required';
  if ((!data.media || data.media.length === 0) && mode === 'create' && submittingForReview) errs.media = 'At least one media file is required';
  if (!data.category && mode === 'create' && submittingForReview) errs.category = 'Category is required';
  if (!data.currency && mode === 'create' && submittingForReview) errs.currency = 'Currency is required';
  if (!data.paymentTypes?.length && (mode === 'create' && submittingForReview || hadPaymentTypes)) errs.paymentTypes = 'Select at least one property payment type';
  if (data.coordinates) {
    if (!Number.isFinite(data.coordinates.lat) || data.coordinates.lat < -90 || data.coordinates.lat > 90) {
      errs.coordinatesLat = 'Latitude must be between -90 and 90';
    }
    if (!Number.isFinite(data.coordinates.lng) || data.coordinates.lng < -180 || data.coordinates.lng > 180) {
      errs.coordinatesLng = 'Longitude must be between -180 and 180';
    }
  }
  if (data.priceChangeReason && data.priceChangeReason.length > 500) {
    errs.priceChangeReason = 'Reason must be 500 characters or fewer';
  }
  if (data.offPlan) {
    const progress = Number(data.offPlan.constructionProgress ?? 0);
    if (progress < 0 || progress > 100) errs.constructionProgress = 'Progress must be between 0 and 100';
    if (mode === 'create' && submittingForReview && !data.offPlan.expectedCompletionDate) errs.expectedCompletionDate = 'Expected completion date is required';
    if ((data.offPlan.reservationAmount ?? 0) < 0) errs.reservationAmount = 'Reservation cannot be negative';
    if ((data.offPlan.minimumInitialDeposit ?? 0) < 0) errs.minimumInitialDeposit = 'Deposit cannot be negative';
    if (typeof data.price === 'number' && (data.offPlan.reservationAmount ?? 0) > data.price) errs.reservationAmount = 'Reservation cannot exceed property price';
    if (typeof data.price === 'number' && (data.offPlan.minimumInitialDeposit ?? 0) > data.price) errs.minimumInitialDeposit = 'Deposit cannot exceed property price';
    if ((data.offPlan.unitsAvailable ?? 0) > (data.offPlan.totalUnitsPlanned ?? Number.MAX_SAFE_INTEGER)) errs.unitsAvailable = 'Available units cannot exceed planned units';
    if (mode === 'create' && submittingForReview && !data.offPlan.riskDisclosure?.trim()) errs.riskDisclosure = 'Risk disclosure is required for off-plan listings';
    const milestones = data.offPlan.paymentMilestones ?? [];
    const sequences = new Set(milestones.map((item) => item.sequence));
    if (sequences.size !== milestones.length) errs.paymentMilestones = 'Milestone sequence values must be unique';
    const percentageMilestones = milestones.filter((item) => typeof item.percentage === 'number');
    if (percentageMilestones.length) {
      const total = percentageMilestones.reduce((sum, item) => sum + Number(item.percentage ?? 0), 0);
      if (Math.round(total) !== 100) errs.paymentMilestones = 'Milestone percentages must sum to 100';
    }
    const amountMilestones = milestones.filter((item) => typeof item.amount === 'number');
    if (amountMilestones.length) {
      const total = amountMilestones.reduce((sum, item) => sum + Number(item.amount ?? 0), 0);
      if (typeof data.price === 'number' && Math.round(total) !== Math.round(data.price)) errs.paymentMilestones = 'Milestone amounts must sum to property price';
    }
  }
  return errs;
};

const propertyStepForError = (key: string) => {
      if (key === 'transactionFeePayer') return 3;
      if (key === 'bedrooms' || key === 'bathrooms') return 0;
      if (propertyDetailKeys.has(key)) return 2;
      if (/titleDocuments|^media$/.test(key)) return 4;
      if (/^(paymentTypes|paymentOptions)$/.test(key)) return 3;
      if (key === 'location') return 0;
      if (/location|state|lga|area|coordinates|street|houseNumber|estate|gated|accessRoad/i.test(key)) return 1;
      if (/title|headline|description|price|category|propertyType|bedrooms|bathrooms|currency|buildStage|projectId|canonicalUnitTypeId|unitNumber/i.test(key)) return 0;
      return 2;
    };

const PropertyFormContent = ({
  initialData,
  onSubmit,
  isLoading = false,
  submitLabel = 'Save Property',
  allowSubmitForReview = false,
  mode = 'create',
  localDraftScope,
  mediaIssues,
  onMediaIssuesCleared,
  submissionError,
  submissionBlocked,
  titleStagingRecovery,
  onClearLocalDraft,
}: PropertyFormProps & { onClearLocalDraft: () => void }) => {
  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const initialProject = initialData?.project;
  const initialProjectId = searchParams.get('projectId') ?? initialProject?._id ?? '';
  const initialCanonical = initialData?.canonicalFields;
  const initialTransactionFeePayer = readTransactionFeePayer(effectiveCanonicalValue(initialData, 'transactionFeePayer'));
  const initialPriceOnApplication = initialCanonical?.priceOnApplication === true;
  const initialFormTitle = typeof initialCanonical?.headline === 'string' ? initialCanonical.headline : initialData?.title ?? '';
  const initialFormDescription = typeof initialCanonical?.description === 'string' ? initialCanonical.description : initialData?.description ?? '';
  const initialPin = readProjectPin(initialCanonical?.projectPin);
  const [action, setAction] = useState<'save_draft' | 'submit_for_review'>(allowSubmitForReview ? 'submit_for_review' : 'save_draft');
  const [title, setTitle] = useState(initialFormTitle);
  const [price, setPrice] = useState(initialPriceOnApplication ? '' : canonicalTextOrFallback(initialCanonical, 'askingPrice', initialData?.price));
  const [location, setLocation] = useState(initialData?.location ?? '');
  const [propertyType, setPropertyType] = useState(canonicalTextOrFallback(initialCanonical, 'propertyType', initialData?.propertyType));
  const [bedrooms, setBedrooms] = useState(initialData?.bedrooms?.toString() ?? '');
  const [bathrooms, setBathrooms] = useState(() => canonicalTextOrFallback(initialCanonical, 'fullBathrooms', initialData?.bathrooms));
  const [transactionFeePayer, setTransactionFeePayer] = useState(initialTransactionFeePayer);
  const [internalFloorArea, setInternalFloorArea] = useState(() => canonicalText(initialCanonical, 'internalFloorArea') || String(initialData?.structuredFacts?.areas?.buildingSquareMetres ?? ''));
  const [structuredFacts, setStructuredFacts] = useState<StructuredPropertyFacts>(() => sellerStructuredFacts(initialData?.structuredFacts ?? {}));
  const [structuredFactsTouched, setStructuredFactsTouched] = useState(false);
  const [description, setDescription] = useState(initialFormDescription);
  const [category, setCategory] = useState(canonicalTextOrFallback(initialCanonical, 'category', initialData?.category));
  const [completionStage, setCompletionStage] = useState(() => canonicalTextOrFallback(initialCanonical, 'buildStage', initialData?.completionStage));
  const [currency, setCurrency] = useState(() => canonicalTextOrFallback(initialCanonical, 'currency', initialData?.currency).toUpperCase());
  const [coordinatesLat, setCoordinatesLat] = useState((initialPin?.latitude ?? initialData?.coordinates?.lat)?.toString() ?? '');
  const [coordinatesLng, setCoordinatesLng] = useState((initialPin?.longitude ?? initialData?.coordinates?.lng)?.toString() ?? '');
  const [priceChangeReason, setPriceChangeReason] = useState('');
  const [amenities, setAmenities] = useState<string[]>(initialData?.amenities ?? []);
  const [paymentOptions, setPaymentOptions] = useState<string[]>(() => Array.isArray(initialCanonical?.paymentOptions) ? initialCanonical.paymentOptions.filter((item): item is string => typeof item === 'string') : []);
  const [paymentOptionsTouched, setPaymentOptionsTouched] = useState(false);
  const [priceOnApplication, setPriceOnApplication] = useState(initialPriceOnApplication);
  const [secondAskingPrice, setSecondAskingPrice] = useState(() => {
    const value = initialCanonical?.secondAskingPrice;
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' ? value : '';
  });
  const [media, setMedia] = useState<MediaItem[]>(() => (initialData?.media ?? []).filter(item => !item.protectedMediaItem));
  const [mediaUploadBusy, setMediaUploadBusy] = useState(false);
  const [mediaUploadPending, setMediaUploadPending] = useState(false);
  const [mediaItemErrors, setMediaItemErrors] = useState<Record<number, string>>({});
  const changeMedia = useCallback((items: MediaItem[]) => {
    setMedia(items);
    setMediaItemErrors({});
    onMediaIssuesCleared?.();
    setErrors(current => {
      if (!current.media) return current;
      const { media: _media, ...rest } = current;
      return rest;
    });
  }, [onMediaIssuesCleared]);
  const [locationSelection, setLocationSelection] = useState<LocationCascadeSelection>({});
  const [locationLabels, setLocationLabels] = useState<Partial<Record<LocationSuggestionLevel, string>>>({});
  const [accessRoadConditions, setAccessRoadConditions] = useState<string[]>(() => Array.isArray(initialCanonical?.accessRoadConditions) ? initialCanonical.accessRoadConditions.filter((item): item is string => typeof item === 'string') : []);
  const [accessRoadTouched, setAccessRoadTouched] = useState(false);
  const [listingKind, setListingKind] = useState(() => canonicalText(initialCanonical, 'listingKind'));
  const [advertiserDisplay, setAdvertiserDisplay] = useState(() => canonicalText(initialCanonical, 'advertiserDisplay'));
  const [propertyLiveVideo, setPropertyLiveVideo] = useState(() => canonicalBoolean(initialCanonical, 'propertyLiveVideo'));
  const [otherAmenity, setOtherAmenity] = useState(() => canonicalText(initialCanonical, 'otherAmenity'));
  const [gatedEstate, setGatedEstate] = useState(() => canonicalBoolean(initialCanonical, 'gatedEstate'));
  const [estateName, setEstateName] = useState(() => canonicalText(initialCanonical, 'estateName'));
  const [streetAddress, setStreetAddress] = useState(() => canonicalText(initialCanonical, 'streetAddress'));
  const [houseNumber, setHouseNumber] = useState(() => canonicalText(initialCanonical, 'houseNumber'));
  const [unitOrFlatNumber, setUnitOrFlatNumber] = useState(() => canonicalText(initialCanonical, 'unitOrFlatNumber'));
  const [estateAccessStreet, setEstateAccessStreet] = useState(() => canonicalText(initialCanonical, 'estateAccessStreet'));
  const [estateInternalStreet, setEstateInternalStreet] = useState(() => canonicalText(initialCanonical, 'estateInternalStreet'));
  const [estateHouseUnitNumber, setEstateHouseUnitNumber] = useState(() => canonicalText(initialCanonical, 'estateHouseUnitNumber'));
  const [commercialFrontage, setCommercialFrontage] = useState(() => canonicalText(initialCanonical, 'commercialFrontage'));
  const [commercialFloorsOrUnits, setCommercialFloorsOrUnits] = useState(() => canonicalText(initialCanonical, 'commercialFloorsOrUnits'));
  const [loadingVehicleAccess, setLoadingVehicleAccess] = useState(() => canonicalBoolean(initialCanonical, 'loadingVehicleAccess'));
  const [loadingVehicleAccessType, setLoadingVehicleAccessType] = useState(() => canonicalText(initialCanonical, 'loadingVehicleAccessType'));
  const [liftCount, setLiftCount] = useState(() => canonicalText(initialCanonical, 'liftCount'));
  const [fitOut, setFitOut] = useState(() => canonicalText(initialCanonical, 'fitOut'));
  const [paymentTypes, setPaymentTypes] = useState<PropertyPaymentType[]>(() =>
    mode === 'edit'
      ? normalizePaymentTypesForForm(
          Number(initialData?.price ?? 0),
          initialData?.paymentTypes ?? [],
        )
      : [],
  );
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectId, setProjectId] = useState(initialProjectId);
  const [canonicalUnitTypeId, setCanonicalUnitTypeId] = useState(initialData?.canonicalUnitTypeId ?? '');
  const [projectUnitTypes, setProjectUnitTypes] = useState<ProjectUnitTypeSummary[]>([]);
  const [inheritedProjectAddress, setInheritedProjectAddress] = useState('');
  const [unitTypesLoading, setUnitTypesLoading] = useState(false);
  const [unitTypesError, setUnitTypesError] = useState<string | null>(null);
  const [canonicalMutationDrafts, setCanonicalMutationDrafts] = useState<CanonicalMutationDraft[]>([]);
  const { dictionary, loading: dictionaryLoading, error: dictionaryError, refresh: refreshDictionary } = useCanonicalFieldDictionary();
  const displayDictionaryLabel = (key: string): string => {
    const label = dictionary?.fields.find((field) => field.key === key)?.label;
    return typeof label === 'string' ? label : key.replace(/([a-z])([A-Z])/g, '$1 $2');
  };
  const canonicalFieldDefinitions = useMemo(() => dictionary ? reconcileCanonicalFieldRegistry(dictionary) : [], [dictionary]);
  const [unitNumber, setUnitNumber] = useState(initialData?.projectUnit?.unitNumber ?? '');
  const [listingType, setListingType] = useState<ListingType | ''>(initialData?.listingType ?? (mode === 'create' ? 'ready' : ''));
  const [offPlanTouched, setOffPlanTouched] = useState(false);
  const [developmentStatus, setDevelopmentStatus] = useState<OffPlanDevelopmentStatus>(initialData?.offPlan?.developmentStatus ?? 'planned');
  const [constructionProgress, setConstructionProgress] = useState(initialData?.offPlan?.constructionProgress?.toString() ?? '0');
  const [expectedCompletionDate, setExpectedCompletionDate] = useState(initialData?.offPlan?.expectedCompletionDate?.slice(0, 10) ?? '');
  const [constructionStartDate, setConstructionStartDate] = useState(initialData?.offPlan?.constructionStartDate?.slice(0, 10) ?? '');
  const [handoverDate, setHandoverDate] = useState(initialData?.offPlan?.handoverDate?.slice(0, 10) ?? '');
  const [reservationAmount, setReservationAmount] = useState(initialData?.offPlan?.reservationAmount?.toString() ?? '');
  const [minimumInitialDeposit, setMinimumInitialDeposit] = useState(initialData?.offPlan?.minimumInitialDeposit?.toString() ?? '');
  const [offPlanInstallmentAvailable, setOffPlanInstallmentAvailable] = useState(Boolean(initialData?.offPlan?.installmentAvailable));
  const [installmentDurationMonths, setInstallmentDurationMonths] = useState(initialData?.offPlan?.installmentDurationMonths?.toString() ?? '');
  const [paymentPlanDescription, setPaymentPlanDescription] = useState(initialData?.offPlan?.paymentPlanDescription ?? '');
  const [totalUnitsPlanned, setTotalUnitsPlanned] = useState(initialData?.offPlan?.totalUnitsPlanned?.toString() ?? '');
  const [unitsAvailable, setUnitsAvailable] = useState(initialData?.offPlan?.unitsAvailable?.toString() ?? '');
  const [unitType, setUnitType] = useState(initialData?.offPlan?.unitType ?? '');
  const [floorPlanAvailable, setFloorPlanAvailable] = useState(Boolean(initialData?.offPlan?.floorPlanAvailable));
  const [showUnitAvailable, setShowUnitAvailable] = useState(Boolean(initialData?.offPlan?.showUnitAvailable));
  const [developerGuaranteeInformation, setDeveloperGuaranteeInformation] = useState(initialData?.offPlan?.developerGuaranteeInformation ?? '');
  const [refundPolicy, setRefundPolicy] = useState(initialData?.offPlan?.refundPolicy ?? '');
  const [riskDisclosure, setRiskDisclosure] = useState(initialData?.offPlan?.riskDisclosure ?? '');
  const [milestones, setMilestones] = useState<OffPlanPaymentMilestone[]>(initialData?.offPlan?.paymentMilestones ?? []);
  const projectUnit = mode === 'create' && Boolean(projectId || initialProjectId);
  const reviewRequired = mode === 'create' && !projectUnit && allowSubmitForReview && action === 'submit_for_review';
  const applicableAddress = gatedEstate === 'true' ? estateAccessStreet.trim() : gatedEstate === 'false' ? streetAddress.trim() : '';
  const locationRequired = reviewRequired && !applicableAddress;
  const addressRequired = reviewRequired && !location.trim();
  const addressPreview = formatCanonicalPropertyAddress({ gatedEstate, streetAddress, houseNumber, unitOrFlatNumber, estateAccessStreet, estateInternalStreet, estateHouseUnitNumber });
  const selectedProject = projects.find(project => project._id === projectId);
  const projectAddressPreview = inheritedProjectAddress || (selectedProject ? [selectedProject.location?.area, selectedProject.location?.city, selectedProject.location?.state].filter(Boolean).join(', ') : '');
  const [titleDocuments, setTitleDocuments] = useState<TitleDocumentUploadMetadata[]>([]);
  const [titleDocumentsPending, setTitleDocumentsPending] = useState(false);
  const [titleUploadBusy, setTitleUploadBusy] = useState(false);
  const updateTitleDocuments = useCallback((documents: TitleDocumentUploadMetadata[], pending: boolean) => {
    setTitleDocuments(documents); setTitleDocumentsPending(pending);
    if (!pending) setErrors(current => {
      if (!current.titleDocuments) return current;
      const { titleDocuments: _resolved, ...remaining } = current;
      return remaining;
    });
  }, []);
  const [submitting, setSubmitting] = useState(false);
  const [submittedAction, setSubmittedAction] = useState<'save_draft' | 'submit_for_review' | null>(null);
  const [validationErrors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!submissionError) return;
    if (['CONFLICT_DOCUMENT_ASSET_UNAVAILABLE', 'CONFLICT_DOCUMENT_ASSET_REUSED', 'CONFLICT_TITLE_DOCUMENT_TYPE_DUPLICATE',
      'TITLE_SUBMISSION_CONFLICT', 'INPUT_TITLE_DOCUMENTS_INVALID', 'INPUT_DOCUMENT_ASSET_INVALID', 'INPUT_DOCUMENT_ASSET_REQUIRED'].includes(submissionError.code ?? '')) {
      setErrors(current => ({ ...current, titleDocuments: titleUploadError(submissionError) }));
    }
    const rows = listingBlockers(submissionError);
    if (!rows.length && ['LISTING_RESERVE_EXCEEDS_ASKING', 'DECISION_POA_RESERVE_BOUND_REQUIRED'].includes(submissionError.code ?? ''))
      rows.push({ field: 'reservePrice', code: submissionError.code });
    if (rows.length) {
      setErrors(listingBlockerErrors(rows));
      const known = new Set(['title', 'description', 'price', 'propertyType', 'category', 'currency', 'bedrooms', 'bathrooms', 'transactionFeePayer', 'paymentOptions', 'reservePrice', ...propertyDetailKeys]);
      if (submissionError.requestId && rows.some(row => !known.has(listingControl(row.field))))
        toast.error(`Some listing details need review. Contact support with reference ${submissionError.requestId} if you cannot locate the field.`, { id: 'property-validation' });
    }
  }, [submissionError]);
  useEffect(() => {
    if (!mediaIssues?.length) return;
    const issues = listingMediaIssueMessages(mediaIssues);
    if (!Object.keys(issues).length) return;
    setMediaItemErrors(issues);
    setErrors(current => ({ ...current, media: 'Check the highlighted media files before saving.' }));
  }, [mediaIssues]);
  const validationProps = (key: string) => ({
    'aria-invalid': Boolean(validationErrors[key]) || undefined,
    'aria-describedby': validationErrors[key] ? `form-validation-${key}` : undefined,
  });
  // Validation messages are delivered through the global notification system.
  const errors: Record<string, string> = {};

  const wizard = mode === 'create';
  const [step, setStep] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const previousStep = useRef(step);
  useLayoutEffect(() => {
    if (wizard && previousStep.current !== step) {
      formRef.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    }
    previousStep.current = step;
  }, [step, wizard]);
  const [hydrated, setHydrated] = useState(false);
  const [restoredNotice, setRestoredNotice] = useState(false);
  const [localStorageUnavailable, setLocalStorageUnavailable] = useState(false);
  const [privateFilesNotice, setPrivateFilesNotice] = useState(false);
  const [restored] = useState(() => localDraftScope ? readPropertyWizardDraft(localDraftScope) : null);
  const finished = useRef(false);
  const emptySnapshot = useRef<string | null>(null);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);
  const snapshot = {
    title,
    price,
    location,
    propertyType,
    bedrooms,
    bathrooms,
    transactionFeePayer,
    internalFloorArea,
    structuredFacts,
    structuredFactsTouched,
    description,
    category,
    completionStage,
    currency,
    coordinatesLat,
    coordinatesLng,
    priceChangeReason,
    amenities,
    paymentOptions,
    paymentOptionsTouched,
    priceOnApplication,
    secondAskingPrice,
    media: media.filter(item => /^https?:\/\//i.test(item.url)),
    locationSelection,
    locationLabels,
    accessRoadConditions,
    accessRoadTouched,
    listingKind,
    advertiserDisplay,
    propertyLiveVideo,
    otherAmenity,
    gatedEstate,
    estateName,
    streetAddress,
    houseNumber,
    unitOrFlatNumber,
    estateAccessStreet,
    estateInternalStreet,
    estateHouseUnitNumber,
    commercialFrontage,
    commercialFloorsOrUnits,
    loadingVehicleAccess,
    loadingVehicleAccessType,
    liftCount,
    fitOut,
    paymentTypes,
    projectId,
    canonicalUnitTypeId,
    canonicalMutationDrafts: canonicalMutationDrafts.filter(draft => draft.field !== 'reservePrice'),
    unitNumber,
    listingType,
    offPlanTouched,
    developmentStatus,
    constructionProgress,
    expectedCompletionDate,
    constructionStartDate,
    handoverDate,
    reservationAmount,
    minimumInitialDeposit,
    offPlanInstallmentAvailable,
    installmentDurationMonths,
    paymentPlanDescription,
    totalUnitsPlanned,
    unitsAvailable,
    unitType,
    floorPlanAvailable,
    showUnitAvailable,
    developerGuaranteeInformation,
    refundPolicy,
    riskDisclosure,
    milestones
  };
  type Snapshot = typeof snapshot;
  const latest = useRef({ snapshot, step, privateFiles: false });
  latest.current = { snapshot, step, privateFiles: titleDocumentsPending || titleDocuments.length > 0 || privateFilesNotice };

  useEffect(() => {
    if (!wizard) return;
    const saved = restored;
    if (saved) {
      const draft = saved.values as Partial<Snapshot>;
      if (draft.title !== undefined) setTitle(draft.title);
      if (draft.price !== undefined) setPrice(draft.price);
      if (draft.location !== undefined) setLocation(draft.location);
      if (draft.propertyType !== undefined) setPropertyType(draft.propertyType);
      if (draft.bedrooms !== undefined) setBedrooms(draft.bedrooms);
      if (draft.bathrooms !== undefined) setBathrooms(draft.bathrooms);
      if (isTransactionFeePayer(draft.transactionFeePayer)) setTransactionFeePayer(draft.transactionFeePayer);
      if (draft.internalFloorArea !== undefined) setInternalFloorArea(draft.internalFloorArea);
      if (draft.structuredFacts !== undefined) setStructuredFacts(draft.structuredFacts);
      if (draft.structuredFactsTouched !== undefined) setStructuredFactsTouched(draft.structuredFactsTouched);
      if (draft.description !== undefined) setDescription(draft.description);
      if (draft.category !== undefined) setCategory(draft.category);
      if (draft.completionStage !== undefined) setCompletionStage(draft.completionStage);
      if (draft.currency !== undefined) setCurrency(draft.currency.toUpperCase());
      if (draft.coordinatesLat !== undefined) setCoordinatesLat(draft.coordinatesLat);
      if (draft.coordinatesLng !== undefined) setCoordinatesLng(draft.coordinatesLng);
      if (draft.priceChangeReason !== undefined) setPriceChangeReason(draft.priceChangeReason);
      if (draft.amenities !== undefined) setAmenities(draft.amenities);
      if (draft.paymentOptions !== undefined) setPaymentOptions(draft.paymentOptions);
      if (draft.paymentOptionsTouched !== undefined) setPaymentOptionsTouched(draft.paymentOptionsTouched);
      if (draft.priceOnApplication !== undefined) setPriceOnApplication(draft.priceOnApplication);
      if (draft.secondAskingPrice !== undefined) setSecondAskingPrice(draft.secondAskingPrice);
      if (draft.media !== undefined) {
        const profileId = localStorage.getItem('activeProfileId');
        const currentMedia = draft.media.filter(item => Boolean(profileId) && item.uploadProfileId === profileId);
        setMedia(currentMedia);
        if (currentMedia.length !== draft.media.length) toast.warning('Some draft uploads could not be matched to this profile. Upload them again before submitting.');
      }
      if (draft.locationSelection !== undefined) setLocationSelection(draft.locationSelection);
      if (draft.locationLabels !== undefined) setLocationLabels(draft.locationLabels);
      if (draft.accessRoadConditions !== undefined) setAccessRoadConditions(draft.accessRoadConditions);
      if (draft.accessRoadTouched !== undefined) setAccessRoadTouched(draft.accessRoadTouched);
      if (draft.listingKind !== undefined) setListingKind(draft.listingKind);
      if (draft.advertiserDisplay !== undefined) setAdvertiserDisplay(draft.advertiserDisplay);
      if (draft.propertyLiveVideo !== undefined) setPropertyLiveVideo(draft.propertyLiveVideo);
      if (draft.otherAmenity !== undefined) setOtherAmenity(draft.otherAmenity);
      if (draft.gatedEstate !== undefined) setGatedEstate(draft.gatedEstate);
      if (draft.estateName !== undefined) setEstateName(draft.estateName);
      if (draft.streetAddress !== undefined) setStreetAddress(draft.streetAddress);
      if (draft.houseNumber !== undefined) setHouseNumber(draft.houseNumber);
      if (draft.unitOrFlatNumber !== undefined) setUnitOrFlatNumber(draft.unitOrFlatNumber);
      if (draft.estateAccessStreet !== undefined) setEstateAccessStreet(draft.estateAccessStreet);
      if (draft.estateInternalStreet !== undefined) setEstateInternalStreet(draft.estateInternalStreet);
      if (draft.estateHouseUnitNumber !== undefined) setEstateHouseUnitNumber(draft.estateHouseUnitNumber);
      if (draft.commercialFrontage !== undefined) setCommercialFrontage(draft.commercialFrontage);
      if (draft.commercialFloorsOrUnits !== undefined) setCommercialFloorsOrUnits(draft.commercialFloorsOrUnits);
      if (draft.loadingVehicleAccess !== undefined) setLoadingVehicleAccess(draft.loadingVehicleAccess);
      if (draft.loadingVehicleAccessType !== undefined) setLoadingVehicleAccessType(draft.loadingVehicleAccessType);
      if (draft.liftCount !== undefined) setLiftCount(draft.liftCount);
      if (draft.fitOut !== undefined) setFitOut(draft.fitOut);
      if (draft.paymentTypes !== undefined) setPaymentTypes(draft.paymentTypes);
      if (draft.projectId !== undefined) setProjectId(draft.projectId);
      if (draft.canonicalUnitTypeId !== undefined) setCanonicalUnitTypeId(draft.canonicalUnitTypeId);
      if (draft.canonicalMutationDrafts !== undefined) setCanonicalMutationDrafts(draft.canonicalMutationDrafts);
      if (draft.unitNumber !== undefined) setUnitNumber(draft.unitNumber);
      if (draft.listingType !== undefined) setListingType(draft.listingType);
      if (draft.offPlanTouched !== undefined) setOffPlanTouched(draft.offPlanTouched);
      if (draft.developmentStatus !== undefined) setDevelopmentStatus(draft.developmentStatus);
      if (draft.constructionProgress !== undefined) setConstructionProgress(draft.constructionProgress);
      if (draft.expectedCompletionDate !== undefined) setExpectedCompletionDate(draft.expectedCompletionDate);
      if (draft.constructionStartDate !== undefined) setConstructionStartDate(draft.constructionStartDate);
      if (draft.handoverDate !== undefined) setHandoverDate(draft.handoverDate);
      if (draft.reservationAmount !== undefined) setReservationAmount(draft.reservationAmount);
      if (draft.minimumInitialDeposit !== undefined) setMinimumInitialDeposit(draft.minimumInitialDeposit);
      if (draft.offPlanInstallmentAvailable !== undefined) setOffPlanInstallmentAvailable(draft.offPlanInstallmentAvailable);
      if (draft.installmentDurationMonths !== undefined) setInstallmentDurationMonths(draft.installmentDurationMonths);
      if (draft.paymentPlanDescription !== undefined) setPaymentPlanDescription(draft.paymentPlanDescription);
      if (draft.totalUnitsPlanned !== undefined) setTotalUnitsPlanned(draft.totalUnitsPlanned);
      if (draft.unitsAvailable !== undefined) setUnitsAvailable(draft.unitsAvailable);
      if (draft.unitType !== undefined) setUnitType(draft.unitType);
      if (draft.floorPlanAvailable !== undefined) setFloorPlanAvailable(draft.floorPlanAvailable);
      if (draft.showUnitAvailable !== undefined) setShowUnitAvailable(draft.showUnitAvailable);
      if (draft.developerGuaranteeInformation !== undefined) setDeveloperGuaranteeInformation(draft.developerGuaranteeInformation);
      if (draft.refundPolicy !== undefined) setRefundPolicy(draft.refundPolicy);
      if (draft.riskDisclosure !== undefined) setRiskDisclosure(draft.riskDisclosure);
      if (draft.milestones !== undefined) setMilestones(draft.milestones);
      setStep(saved.step);
      setRestoredNotice(true);
      setPrivateFilesNotice(saved.privateFiles);
    }
    if (!saved) emptySnapshot.current = JSON.stringify(latest.current.snapshot);
    setHydrated(true);
  // The form is keyed by the selected profile at its entry point.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizard]);

  const saveLocally = useCallback((nextStep?: number) => {
    if (!wizard || !localDraftScope || finished.current) return;
    const current = latest.current;
    if (emptySnapshot.current === JSON.stringify(current.snapshot) && (nextStep ?? current.step) === 0 && !current.privateFiles) {
      clearPropertyWizardDraft(localDraftScope);
      return;
    }
    const saved = writePropertyWizardDraft(localDraftScope, {
      values: current.snapshot, step: nextStep ?? current.step, privateFiles: current.privateFiles,
    });
    setLocalStorageUnavailable(!saved);
  }, [wizard, localDraftScope]);

  useEffect(() => {
    if (!wizard || !hydrated || !localDraftScope) return;
    saveLocally();
    const flush = () => saveLocally();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [wizard, hydrated, localDraftScope, saveLocally, JSON.stringify(snapshot), step, privateFilesNotice, titleDocumentsPending, titleDocuments.length]);

  const goToStep = (next: number) => {
    if (mediaUploadBusy) return;
    saveLocally(next);
    setStep(next);
  };
  const saving = isLoading || submitting;
  const savingDraft = saving && submittedAction === 'save_draft';
  const submittingReview = saving && submittedAction === 'submit_for_review';
  const categoryField = dictionary?.fields.find((field) => field.key === 'category');
  const propertyTypeField = dictionary?.fields.find((field) => field.key === 'propertyType');
  const categoryOptions = useMemo(() => dictionaryVocabularyOptions(dictionary, 'categories', categoryField), [categoryField, dictionary]);
  const allPropertyTypeOptions = useMemo(() => dictionaryVocabularyOptions(dictionary, 'propertyTypes', propertyTypeField), [dictionary, propertyTypeField]);
  const selectedCategoryKey = categoryOptions.find((option) => option.value === category)?.key ?? category;
  const propertyTypeOptions = useMemo(() => propertyTypesForCategory(allPropertyTypeOptions, selectedCategoryKey), [allPropertyTypeOptions, selectedCategoryKey]);
  const buildStageOptions = fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'buildStage'), dictionary);
  const paymentOptionField = dictionary?.fields.find((field) => field.key === 'paymentOptions');
  const paymentOptionValues = fieldVocabularyOptions(paymentOptionField, dictionary);
  const mortgageEnabled = dictionary?.configuration.mortgage?.state === 'enabled';
  const currencyOptions = dictionaryVocabularyOptions(dictionary, 'currencyValues', dictionary?.fields.find((field) => field.key === 'currency'));
  const accessRoadOptions = fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'accessRoadConditions'), dictionary);
  const fitOutOptions = dictionaryVocabularyOptions(dictionary, 'fitOutValues', dictionary?.fields.find((field) => field.key === 'fitOut'));
  const listingKindOptions = fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'listingKind'), dictionary);
  const advertiserDisplayOptions = fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'advertiserDisplay'), dictionary);
  const amenityGroups = amenityGroupsForField(dictionary, dictionary?.fields.find((field) => field.key === 'unitFeatures') ?? null);
  const parsedPrice = Number(price) || 0;
  const initialPrice = Number(initialData?.price ?? 0);
  const priceChanged = mode === 'edit' && Number.isFinite(parsedPrice) && initialPrice > 0 && parsedPrice !== initialPrice;
  const isCommercial = /commercial|mixed.use/i.test(categoryOptions.find((option) => option.value === category)?.label ?? category) ||
    /commercial|mixed.use/i.test(allPropertyTypeOptions.find((option) => option.value === propertyType)?.category ?? '');
  const furnishingValues: Record<string, string> = { furnished: 'Furnished', semi_furnished: 'Semi-Furnished', unfurnished: 'Unfurnished' };
  const styleOptions = fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'architecturalStyle'), dictionary);
  const legacyStyle = structuredFacts.architecturalStyle;
  const matchedStyle = styleOptions.find((option) => option.value.toLowerCase() === legacyStyle?.toLowerCase() || option.label.toLowerCase() === legacyStyle?.toLowerCase());
  const detailFallback: Record<string, unknown> = {
    parkingSpaces: structuredFacts.parkingSpaces,
    terraceFloors: structuredFacts.floors,
    furnishing: furnishingValues[structuredFacts.furnishing ?? ''],
    architecturalStyle: matchedStyle?.value,
    architecturalStyleOther: legacyStyle && !matchedStyle ? legacyStyle : undefined,
  };
  const detailValue = (key: string) => {
    const draft = canonicalMutationDrafts.find((item) => item.field === key);
    return draft ? draft.operation === 'set' ? draft.rawValue : '' : String(initialCanonical?.[key] ?? detailFallback[key] ?? '');
  };
  const detailSections = projectUnit ? [] : propertyDetailSections({
    category: selectedCategoryKey, propertyType, stage: completionStage, bedrooms,
    completedBeforeHandover: detailValue('completedBeforeHandover') === 'true',
    hasArchitecturalStyle: Boolean(detailValue('architecturalStyle')),
  });
  const visibleDetailKeys = new Set(detailSections.flatMap((section) => section.fields.map((field) => field.key)));
  const retainedDetailDrafts = canonicalMutationDrafts.filter((draft) =>
    (!commercialExtraFields.includes(draft.field) || isCommercial || draft.operation === 'unset') &&
    (!propertyDetailKeys.has(draft.field) || visibleDetailKeys.has(draft.field) || draft.operation === 'unset'));
  const previousDetailDrafts = canonicalMutationDrafts.filter((draft) => !propertyDetailKeys.has(draft.field) && !commercialExtraFields.includes(draft.field));
  const incompleteCanonicalIntake = [
    !title.trim() && 'headline',
    !description.trim() && 'description',
    !locationSelection.state && 'state',
    !locationSelection.lga && 'Local Government Area',
    !locationLabels.area?.trim() && 'area',
    (!coordinatesLat.trim() || !coordinatesLng.trim()) && 'map pin',
    !accessRoadConditions.length && 'access road conditions',
    !listingKind && 'listing kind',
    gatedEstate === '' && 'gated-estate selection',
    gatedEstate === 'true' && !estateName.trim() && 'estate name',
    gatedEstate === 'true' && !estateAccessStreet.trim() && 'estate access street',
    gatedEstate === 'true' && !estateHouseUnitNumber.trim() && 'estate house/unit number',
    gatedEstate === 'false' && !streetAddress.trim() && 'street address',
    gatedEstate === 'false' && !houseNumber.trim() && 'house number',
    isCommercial && loadingVehicleAccess === 'true' && !loadingVehicleAccessType.trim() && 'loading access type',
    !media.length && 'property photos',
  ].filter((item): item is string => Boolean(item));

  useEffect(() => {
    setProjectsLoading(true);
    projectService
      .listMyProjects({ page: 1, limit: 100 })
      .then((response) => setProjects(response.projects ?? []))
      .catch(() => undefined)
      .finally(() => setProjectsLoading(false));
  }, []);

  useEffect(() => {
    if (!projectId) { setProjectUnitTypes([]); setUnitTypesLoading(false); setUnitTypesError(null); return; }
    let current = true;
    setUnitTypesLoading(true);
    setUnitTypesError(null);
    projectService.listUnitTypes(projectId)
      .then((response) => { if (current) setProjectUnitTypes(response.unitTypes ?? []); })
      .catch((raw: unknown) => { if (current) { setProjectUnitTypes([]); setUnitTypesError(raw instanceof Error ? raw.message : 'Unable to load this project’s unit types. Retry before creating a project unit.'); } })
      .finally(() => { if (current) setUnitTypesLoading(false); });
    return () => { current = false; };
  }, [projectId, initialData?.canonicalUnitTypeId, initialData?.project?._id]);

  useEffect(() => {
    setInheritedProjectAddress('');
    if (!projectUnit || !projectId) return;
    let current = true;
    void Promise.resolve().then(() => projectService.getProjectManage(projectId)).then(({ project }) => {
      if (!current) return;
      setInheritedProjectAddress(addressFromCanonicalFields(project.canonicalEffectiveFields ?? project.canonicalFields) || project.address || '');
    }).catch(() => { /* The project remains authoritative when its preview is unavailable. */ });
    return () => { current = false; };
  }, [projectId, projectUnit]);

  const togglePaymentType = (type: PropertyPaymentType) => {
    setPaymentTypes((current) => {
      const selected = current.includes(type)
        ? current.filter((item) => item !== type)
        : [...current, type];
      return normalizePaymentTypesForForm(parsedPrice, selected);
    });
    setErrors((current) => ({ ...current, paymentTypes: '' }));
  };

  const handleSubmit = async (e: { preventDefault: () => void }, requested: 'save_draft' | 'submit_for_review') => {
    e.preventDefault();
    if (saving || submissionBlocked || titleUploadBusy || mediaUploadBusy) return;
    if (mediaUploadPending) {
      setErrors({ media: 'Retry or remove the files that did not finish uploading before saving.' });
      return;
    }

    const canSubmitForReview = allowSubmitForReview && !projectId && !projectUnit;
    const submittingForReview = canSubmitForReview && requested === 'submit_for_review';
    const requestedAction = submittingForReview ? 'submit_for_review' : 'save_draft';
    if (mode === 'edit' && submittingForReview && !initialData?.project && !isTransactionFeePayer(transactionFeePayer)) {
      setErrors({ transactionFeePayer: 'Choose who pays the transaction fee before submitting.' });
      return;
    }

    if (submittingForReview && !priceOnApplication && price.trim() === '') {
      setErrors((current) => ({ ...current, price: 'Enter an asking price, including 0 when explicitly intended.' }));
      return;
    }

    if (!projectUnit && (['state', 'lga'] as const).some((level) => Boolean(locationLabels[level]?.trim()) && !locationSelection[level])) {
      setErrors((current) => ({ ...current, locationDirectory: 'Choose each place from the suggestions. Typing a name alone does not select it.' }));
      return;
    }
    if (mode === 'edit' && ['state', 'lga'].some((level) => Object.prototype.hasOwnProperty.call(initialCanonical ?? {}, level) && initialCanonical?.[level] !== null && initialCanonical?.[level] !== '' && !locationSelection[level as LocationSuggestionLevel])) {
      setErrors((current) => ({ ...current, locationDirectory: 'The saved location has not been confirmed against the active directory. Wait for resolution or choose it again before saving.' }));
      return;
    }
    let resolvedLocations: LocationCascadeSelection;
    try {
      resolvedLocations = projectUnit ? {} : await resolveCurrentLocationCascade(locationSelection);
    } catch (raw: unknown) {
      setErrors((current) => ({ ...current, locationDirectory: raw instanceof Error ? raw.message : 'The current location directory could not confirm this selection.' }));
      return;
    }
    if (!projectUnit && gatedEstate === 'true' && !estateName.trim()) {
      setErrors((current) => ({ ...current, locationDirectory: 'Enter the estate name.' }));
      return;
    }

    const canonicalInputs: Record<string, string> = {
      headline: title,
      description,
      otherAmenity,
      ...(!projectUnit ? { gatedEstate } : {}),
      ...(!projectUnit && gatedEstate !== 'true' ? { unitOrFlatNumber } : {}),
      listingKind,
      advertiserDisplay,
      propertyLiveVideo,
      ...(!projectUnit && gatedEstate === 'true' ? {
        estateName,
        estateAccessStreet,
        estateInternalStreet,
        estateHouseUnitNumber,
      } : !projectUnit && gatedEstate === 'false' ? {
        streetAddress,
        houseNumber,
      } : {}),
      ...(isCommercial ? {
        commercialFrontage,
        commercialFloorsOrUnits,
        loadingVehicleAccess,
        ...(loadingVehicleAccess === 'true' ? { loadingVehicleAccessType } : {}),
        liftCount,
        fitOut,
      } : {}),
    };
    if (mode === 'edit' && !Object.prototype.hasOwnProperty.call(initialCanonical ?? {}, 'headline') && title === (initialData?.title ?? '')) delete canonicalInputs.headline;
    if (mode === 'edit' && !Object.prototype.hasOwnProperty.call(initialCanonical ?? {}, 'description') && description === (initialData?.description ?? '')) delete canonicalInputs.description;
    const canonicalErrors: Record<string, string> = {};
    const canonicalDraft: Record<string, unknown> = {};
    if (!projectUnit) {
      if (!initialData?.project && isTransactionFeePayer(transactionFeePayer) && transactionFeePayer !== initialTransactionFeePayer)
        canonicalDraft.transactionFeePayer = transactionFeePayer;
      if (!initialData?.project && bathrooms.trim() !== '' && !isCommercial && (!Number.isInteger(Number(bathrooms)) || Number(bathrooms) < 0)) {
        setErrors({ bathrooms: 'Bathrooms must be a non-negative whole number.' }); return;
      }
      if (!initialData?.project && bathrooms.trim() !== '' && !isCommercial && Number(bathrooms) !== initialCanonical?.fullBathrooms)
        canonicalDraft.fullBathrooms = Number(bathrooms);
    }
    const hasCanonicalValue = (key: string) => Object.prototype.hasOwnProperty.call(initialCanonical ?? {}, key) && initialCanonical?.[key] !== null && initialCanonical?.[key] !== '';
    const oldEstatePathKeys = ['estateName', 'estateAccessStreet', 'estateInternalStreet', 'estateHouseUnitNumber'];
    const oldStandardPathKeys = ['streetAddress', 'houseNumber'];
    if (mode === 'edit' && initialCanonical?.gatedEstate !== undefined && gatedEstate !== '' && initialCanonical.gatedEstate !== (gatedEstate === 'true')) {
      const fieldsToClear = gatedEstate === 'true' ? oldStandardPathKeys : oldEstatePathKeys;
      if (fieldsToClear.some(hasCanonicalValue)) canonicalErrors.gatedEstate = 'Changing the address type would leave saved details in the other address. Keep those details or restore the address before continuing.';
    }
    for (const level of ['state', 'lga'] as const) {
      const selected = resolvedLocations[level];
      if (selected && (!Object.prototype.hasOwnProperty.call(initialCanonical ?? {}, level) || initialCanonical?.[level] !== selected.id)) canonicalDraft[level] = selected.id;
    }
    if (!projectUnit && locationLabels.area?.trim() && initialCanonical?.area !== locationLabels.area.trim()) canonicalDraft.area = locationLabels.area.trim();
    if (mode === 'edit' && hasCanonicalValue('area') && !locationLabels.area?.trim()) canonicalErrors.area = 'Keep an area name or restore the saved value.';
    if (mode === 'edit' && loadingVehicleAccess === 'false' && hasCanonicalValue('loadingVehicleAccessType')) {
      canonicalErrors.loadingVehicleAccess = 'The saved loading access type cannot be cleared here. Keep it or choose another supported value.';
    }
    for (const [key, value] of Object.entries(canonicalInputs)) {
      const currentValue = initialCanonical?.[key];
      if (
        mode === 'edit' &&
        Object.prototype.hasOwnProperty.call(initialCanonical ?? {}, key) &&
        (typeof currentValue === 'string' || typeof currentValue === 'number' || typeof currentValue === 'boolean') &&
        String(currentValue) === value
      ) continue;
      if (value.trim() === '' && initialCanonical?.[key] !== undefined && initialCanonical[key] !== null && initialCanonical[key] !== '') {
        canonicalErrors[key] = 'This saved detail cannot be cleared here. Keep it or choose another supported value.';
        continue;
      }
      if (value.trim() === '') continue;
      const definition = canonicalFieldDefinitions.find((field) => field.key === key);
      const addressKey = ['streetAddress', 'houseNumber', 'unitOrFlatNumber', 'estateAccessStreet', 'estateInternalStreet', 'estateHouseUnitNumber'].includes(key);
      const parsed = definition ? parseCanonicalInput(definition, addressKey ? value.trim() : value) : null;
      if (!parsed || !parsed.ok) canonicalErrors[key] = parsed && !parsed.ok ? parsed.error : 'This detail cannot be changed here right now.';
      else canonicalDraft[key] = parsed.value;
    }
    if (accessRoadTouched) {
      const definition = canonicalFieldDefinitions.find((field) => field.key === 'accessRoadConditions');
      if (!accessRoadConditions.length) canonicalErrors.accessRoadConditions = 'Choose at least one access road condition. Keep a saved condition or choose another one before continuing.';
      else if (!definition?.options || accessRoadConditions.some((item) => !definition.options?.includes(item))) canonicalErrors.accessRoadConditions = 'Choose an access road condition from the available choices.';
      else canonicalDraft.accessRoadConditions = [...accessRoadConditions];
    }
    if (Boolean(coordinatesLat.trim()) !== Boolean(coordinatesLng.trim())) canonicalErrors.projectPin = 'Enter both coordinates to set a map pin.';
    const hasSavedPin = hasCanonicalValue('projectPin') || Boolean(initialData?.coordinates);
    const pinResetRequested = canonicalMutationDrafts.some((draft) => draft.field === 'projectPin' && draft.operation !== 'set');
    if (mode === 'edit' && hasSavedPin && !coordinatesLat.trim() && !coordinatesLng.trim() && !pinResetRequested) canonicalErrors.projectPin = 'Leaving both coordinates blank will not remove the saved map pin. Enter a new location or keep the current pin.';
    if (internalFloorArea.trim() !== '') {
      const definition = canonicalFieldDefinitions.find((field) => field.key === 'internalFloorArea');
      const parsed = definition ? parseCanonicalInput(definition, internalFloorArea) : null;
      if (!parsed || !parsed.ok) canonicalErrors.internalFloorArea = parsed && !parsed.ok ? parsed.error : 'Floor area is not available for this property type right now.';
      else canonicalDraft.internalFloorArea = parsed.value;
    }
    const baselineValue = (key: string, fallback: unknown): unknown =>
      Object.prototype.hasOwnProperty.call(initialCanonical ?? {}, key) ? initialCanonical?.[key] : fallback;
    if (category && category !== baselineValue('category', initialData?.category)) canonicalDraft.category = category;
    if (propertyType && propertyType !== baselineValue('propertyType', initialData?.propertyType)) canonicalDraft.propertyType = propertyType;
    if (completionStage) {
      const definition = canonicalFieldDefinitions.find((field) => field.key === 'buildStage');
      const parsed = definition ? parseCanonicalInput(definition, completionStage) : null;
      if (!parsed || !parsed.ok) canonicalErrors.buildStage = parsed && !parsed.ok ? parsed.error : 'Choose a build stage from the current dictionary.';
      else if (parsed.value !== baselineValue('buildStage', initialData?.completionStage)) canonicalDraft.buildStage = parsed.value;
    }
    if (currency) {
      const definition = canonicalFieldDefinitions.find((field) => field.key === 'currency');
      const canonicalCurrency = currencyOptions.find((option) => option.value.toUpperCase() === currency)?.value;
      const parsed = definition && canonicalCurrency ? parseCanonicalInput(definition, canonicalCurrency) : null;
      if (!parsed || !parsed.ok) canonicalErrors.currency = parsed && !parsed.ok ? parsed.error : 'Choose one of the available currencies.';
      else if (String(parsed.value).toUpperCase() !== String(baselineValue('currency', initialData?.currency) ?? '').toUpperCase()) canonicalDraft.currency = parsed.value;
    }
    if (!priceOnApplication && price.trim() !== '') {
      const definition = canonicalFieldDefinitions.find((field) => field.key === 'askingPrice');
      const parsed = definition ? parseCanonicalInput(definition, price) : null;
      if (!parsed || !parsed.ok) canonicalErrors.price = parsed && !parsed.ok ? parsed.error : 'Price details are unavailable for this property right now.';
      else if (parsed.value !== baselineValue('askingPrice', initialData?.price)) canonicalDraft.askingPrice = parsed.value;
    }
    if (secondAskingPrice.trim() !== '') {
      const definition = canonicalFieldDefinitions.find((field) => field.key === 'secondAskingPrice');
      const parsed = definition ? parseCanonicalInput(definition, secondAskingPrice) : null;
      if (!parsed || !parsed.ok) canonicalErrors.secondAskingPrice = parsed && !parsed.ok ? parsed.error : 'The optional second price is unavailable right now.';
      else if (mode !== 'edit' || initialCanonical?.secondAskingPrice !== parsed.value) canonicalDraft.secondAskingPrice = parsed.value;
    }
    if (priceOnApplication) canonicalDraft.priceOnApplication = true;
    else if (mode === 'edit' && initialCanonical?.priceOnApplication === true) canonicalDraft.priceOnApplication = false;
    if (paymentOptionsTouched) {
      if (!paymentOptionField || !paymentOptionValues.length) canonicalErrors.paymentOptions = 'Payment options are unavailable right now. Please try again later.';
      else if (paymentOptions.some((item) => !paymentOptionValues.some((option) => option.value === item))) canonicalErrors.paymentOptions = 'Choose payment options from the list.';
      else if (!mortgageEnabled && paymentOptions.includes('Mortgage Accepted')) canonicalErrors.paymentOptions = 'Mortgage payments are not available yet. Remove this saved choice before saving.';
      else {
        const definition = canonicalFieldDefinitions.find((field) => field.key === 'paymentOptions');
        const parsed = definition ? parseCanonicalInput(definition, JSON.stringify(paymentOptions)) : null;
        if (!parsed || !parsed.ok) canonicalErrors.paymentOptions = parsed && !parsed.ok ? parsed.error : 'Payment options are unavailable right now.';
        else canonicalDraft.paymentOptions = parsed.value;
      }
    }
    if (coordinatesLat.trim() !== '' && coordinatesLng.trim() !== '') {
      canonicalDraft.projectPin = { latitude: Number(coordinatesLat), longitude: Number(coordinatesLng) };
    }
    if (mode === 'create' && initialProjectId && !projectId) canonicalErrors.projectId = 'Choose the project for this unit.';
    if (mode === 'create' && projectId) {
      if (!canonicalUnitTypeId || !projectUnitTypes.some((unitType) => unitType.id === canonicalUnitTypeId)) canonicalErrors.canonicalUnitTypeId = unitTypesError ? 'We could not load the unit types for this project. Refresh the list before creating a unit.' : 'Choose one of this project’s available unit types.';
      if (!unitNumber.trim()) canonicalErrors.unitNumber = 'Enter a unique unit number for this project.';
      else canonicalDraft.unitIdentifier = unitNumber.trim();
    }
    if (Object.keys(canonicalErrors).length) {
      setErrors(canonicalErrors);
      return;
    }
    const canonicalFields = serializeCanonicalChanges(initialCanonical, canonicalDraft);
    let canonicalFieldMutations: CreatePropertyPayload['canonicalFieldMutations'] = [];
    if (retainedDetailDrafts.length) {
      if (!dictionary) { setErrors({ canonicalFields: 'Property detail choices are unavailable. Refresh the form and try again.' }); return; }
      const serialized = serializeCanonicalMutationDrafts(retainedDetailDrafts, canonicalFieldDefinitions, 'property');
      if (Object.keys(serialized.errors).length) { setErrors(serialized.errors); return; }
      if (mode === 'edit') canonicalFieldMutations = serialized.mutations;
      else Object.assign(canonicalFields, Object.fromEntries(serialized.mutations.filter((item) => item.operation === 'set').map((item) => [item.field, item.value])));
    }
    // Older drafts may contain structured versions of these same facts. Carry them
    // into the listing fields when creating, and keep legacy projections aligned on edits.
    if (mode === 'create') {
      for (const [key, value] of Object.entries(detailFallback)) {
        if (visibleDetailKeys.has(key) && value != null && !canonicalMutationDrafts.some((draft) => draft.field === key) && !Object.prototype.hasOwnProperty.call(canonicalFields, key)) canonicalFields[key] = value;
      }
    }
    let syncedFacts = structuredFacts;
    let sharedFactsChanged = false;
    const sharedValues: Record<string, unknown> = { ...canonicalFields };
    for (const mutation of canonicalFieldMutations ?? []) sharedValues[mutation.field] = mutation.operation === 'set' ? mutation.value : undefined;
    if (mode === 'create') for (const draft of retainedDetailDrafts) {
      if (draft.operation === 'unset') sharedValues[draft.field] = undefined;
    }
    if (!internalFloorArea.trim() && (initialCanonical?.internalFloorArea != null || initialData?.structuredFacts?.areas?.buildingSquareMetres != null)) {
      sharedValues.internalFloorArea = undefined;
      if (mode === 'edit' && initialCanonical?.internalFloorArea != null) {
        const definition = canonicalFieldDefinitions.find((field) => field.key === 'internalFloorArea');
        if (canonicalMutationAllowed(definition, 'property', 'unset')) canonicalFieldMutations = [...(canonicalFieldMutations ?? []), { field: 'internalFloorArea', operation: 'unset' }];
      }
    }
    if ('internalFloorArea' in sharedValues && sharedValues.internalFloorArea !== structuredFacts.areas?.buildingSquareMetres) {
      syncedFacts = { ...syncedFacts, areas: { ...syncedFacts.areas, buildingSquareMetres: sharedValues.internalFloorArea as number | undefined } };
      sharedFactsChanged = true;
    }
    if ('parkingSpaces' in sharedValues && sharedValues.parkingSpaces !== structuredFacts.parkingSpaces) {
      syncedFacts = { ...syncedFacts, parkingSpaces: sharedValues.parkingSpaces as number | undefined };
      sharedFactsChanged = true;
    }
    if ('terraceFloors' in sharedValues && sharedValues.terraceFloors !== structuredFacts.floors) {
      syncedFacts = { ...syncedFacts, floors: sharedValues.terraceFloors as number | undefined }; sharedFactsChanged = true;
    }
    if ('furnishing' in sharedValues) {
      const furnishing = (Object.entries(furnishingValues).find(([, label]) => label === sharedValues.furnishing)?.[0] ?? undefined) as StructuredPropertyFacts['furnishing'];
      if (furnishing !== structuredFacts.furnishing) { syncedFacts = { ...syncedFacts, furnishing }; sharedFactsChanged = true; }
    }
    if ('architecturalStyle' in sharedValues || 'architecturalStyleOther' in sharedValues) {
      const style = sharedValues.architecturalStyle ?? sharedValues.architecturalStyleOther;
      const label = styleOptions.find((option) => option.value === style)?.label ?? (typeof style === 'string' ? style : undefined);
      if (label !== structuredFacts.architecturalStyle) { syncedFacts = { ...syncedFacts, architecturalStyle: label }; sharedFactsChanged = true; }
    }
    if (mode === 'edit' && priceOnApplication && (Object.prototype.hasOwnProperty.call(initialCanonical ?? {}, 'askingPrice') || typeof initialData?.price === 'number')) {
      const askingPriceField = dictionary ? reconcileCanonicalFieldRegistry(dictionary).find((field) => field.key === 'askingPrice') : undefined;
      if (!askingPriceField || !canonicalMutationAllowed(askingPriceField, 'property', 'unset')) {
        setErrors({ askingPrice: 'We could not save this listing as Price on Application because the current asking price could not be cleared. Remove the saved amount or contact support.' });
        return;
      }
      canonicalFieldMutations = [...canonicalFieldMutations, { field: 'askingPrice', operation: 'unset' }];
    }
    const duplicateCanonicalField = canonicalFieldMutations.find((mutation) => Object.prototype.hasOwnProperty.call(canonicalFields, mutation.field));
    if (duplicateCanonicalField) {
      setErrors({ canonicalFields: `${duplicateCanonicalField.field} is already changed above. Remove the duplicate entry from Additional property details.` });
      return;
    }

    const latProvided = coordinatesLat.trim() !== '';
    const lngProvided = coordinatesLng.trim() !== '';
    const basePayload: PropertyFormPayload & { status?: string } = {
      ...(title.trim() ? { title: mode === 'edit' && title === initialFormTitle ? initialData?.title ?? title.trim() : title.trim() } : {}),
      ...(!priceOnApplication && price.trim() !== '' ? { price: Number(price) } : {}),
      ...(paymentTypes.length || (mode === 'edit' && Boolean(initialData?.paymentTypes?.length)) ? { paymentTypes: normalizePaymentTypesForForm(parsedPrice, paymentTypes) } : {}),
      ...(!projectUnit && location.trim() && (mode === 'edit' || !addressPreview) ? { location: location.trim() } : {}),
      ...(propertyType ? { propertyType } : {}),
      ...(mode === 'create' || structuredFactsTouched || sharedFactsChanged ? { structuredFacts: sellerStructuredFacts(syncedFacts) } : {}),
      ...(description.trim() ? { description: mode === 'edit' && description === initialFormDescription ? initialData?.description ?? description.trim() : description.trim() } : {}),
      ...(amenities.length ? { amenities } : {}),
      ...(media.length || (mode === 'edit' && Boolean(initialData?.media?.length)) ? { media } : {}),
      ...(category ? { category } : {}),
      ...(['NGN', 'USD'].includes(currency.toUpperCase()) ? { currency: currency.toUpperCase() } : {}),
      ...(mode === 'create' || Object.keys(canonicalFields).length ? { canonicalFields } : {}),
      ...(canonicalFieldMutations.length ? { canonicalFieldMutations } : {}),
      coordinates:
        latProvided && lngProvided
          ? { lat: Number(coordinatesLat), lng: Number(coordinatesLng) }
          : undefined,
      bedrooms: isCommercial || bedrooms.trim() === '' ? undefined : Number(bedrooms),
      bathrooms: undefined,
      ...(priceChanged && priceChangeReason.trim() ? { priceChangeReason: priceChangeReason.trim().slice(0, 500) } : {}),
      ...(mode === 'create' && projectId ? {
        publicationAction: 'save_draft' as const,
        projectId,
        canonicalUnitTypeId,
        projectUnit: { unitNumber: unitNumber.trim() },
      } : mode === 'create' && requestedAction === 'save_draft'
        ? { publicationAction: 'save_draft' as const }
        : mode === 'edit' && !projectId ? { publicationAction: requestedAction } : {}),
      ...(listingType ? { listingType } : {}),
      ...(listingType === 'off_plan' && (mode === 'create' || offPlanTouched) ? {
        offPlan: {
          developmentStatus,
          constructionProgress: Number(constructionProgress || 0),
          expectedCompletionDate: expectedCompletionDate || undefined,
          constructionStartDate: constructionStartDate || undefined,
          handoverDate: handoverDate || undefined,
          reservationAmount: reservationAmount ? Number(reservationAmount) : undefined,
          minimumInitialDeposit: minimumInitialDeposit ? Number(minimumInitialDeposit) : undefined,
          installmentAvailable: offPlanInstallmentAvailable,
          installmentDurationMonths: installmentDurationMonths ? Number(installmentDurationMonths) : undefined,
          paymentPlanDescription: paymentPlanDescription.trim() || undefined,
          paymentMilestones: milestones,
          totalUnitsPlanned: totalUnitsPlanned ? Number(totalUnitsPlanned) : undefined,
          unitsAvailable: unitsAvailable ? Number(unitsAvailable) : undefined,
          unitType: unitType.trim() || undefined,
          floorPlanAvailable,
          showUnitAvailable,
          developerGuaranteeInformation: developerGuaranteeInformation.trim() || undefined,
          refundPolicy: refundPolicy.trim() || undefined,
          riskDisclosure: riskDisclosure.trim() || undefined,
        },
      } : {}),
    };
    if (latProvided !== lngProvided) {
      setErrors({
        coordinatesLat: latProvided ? '' : 'Latitude is required when longitude is provided',
        coordinatesLng: lngProvided ? '' : 'Longitude is required when latitude is provided',
      });
      return;
    }
    if (mode === 'create' && dictionaryLoading) { setErrors({ dictionary: 'Wait for the current property vocabulary to load before creating a listing.' }); return; }
    if (submittingForReview && !category) canonicalErrors.category = 'Choose an available property category.';
    if (category && !categoryOptions.some((option) => option.value === category)) canonicalErrors.category = 'Choose a category from the current backend dictionary.';
    if (submittingForReview && !propertyType) canonicalErrors.propertyType = 'Choose a property type from the selected category.';
    if (propertyType && !propertyTypeOptions.some((option) => option.value === propertyType)) canonicalErrors.propertyType = 'Choose a property type from the selected category.';
    if (submittingForReview && dictionary && dictionary.fields.some((field) => field.key === 'buildStage' && field.requiredness === 'required') && !completionStage) canonicalErrors.buildStage = 'Choose a build stage.';
    if (!priceOnApplication && price.trim() !== '' && (!Number.isInteger(Number(price)) || !Number.isFinite(Number(price)))) canonicalErrors.price = 'Asking price must be a whole-number amount.';
    if (Object.keys(canonicalErrors).length) { setErrors(canonicalErrors); return; }
    const errs = { ...validate(basePayload, mode, Boolean(initialData?.paymentTypes?.length), priceOnApplication, submittingForReview), ...validateStructuredFacts(basePayload.structuredFacts) };
    if (submittingForReview && !initialData?.project) {
      if (!isTransactionFeePayer(transactionFeePayer)) errs.transactionFeePayer = 'Choose who pays the transaction fee before submitting.';
      if (['houses', 'flats_apartments'].includes(category)) {
        if (!bedrooms.trim()) errs.bedrooms = 'Enter the number of bedrooms.';
        if (!bathrooms.trim()) errs.bathrooms = 'Enter the number of full bathrooms.';
      }
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setErrors({});

    if (titleDocumentsPending) {
      setErrors({ titleDocuments: 'Stage each selected document securely or remove it before saving.' });
      return;
    }
    const payload = titleDocuments.length ? { ...basePayload, titleDocuments } : basePayload;
    if (media.length) {
      try {
        assertMediaProfile(media, localStorage.getItem('activeProfileId'), mode === 'create');
        if (mode === 'create') listingMediaReferences(media);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Please check the uploaded media.';
        setErrors({ media: message });
        const index = /^Media (\d+)/.exec(message);
        if (index) setMediaItemErrors({ [Number(index[1]) - 1]: message });
        return;
      }
    }
    setSubmittedAction(requestedAction);
    setSubmitting(true);
    try {
      const savedProperty = await onSubmit(payload);
      if (savedProperty && localDraftScope) { finished.current = true; clearPropertyWizardDraft(localDraftScope); }
      if (savedProperty?.paymentTypes) {
        setPaymentTypes(normalizePaymentTypesForForm(savedProperty.price, savedProperty.paymentTypes));
      }
    } catch (raw) {
      const message = raw instanceof Error ? raw.message : 'Unable to create the property.';
      if (raw instanceof ApiRequestError) {
        const blockers = listingBlockers(raw);
        if (blockers.length) setErrors(current => ({ ...current, ...listingBlockerErrors(blockers) }));
        else if (raw.code === 'LISTING_RESERVE_EXCEEDS_ASKING' || raw.code === 'DECISION_POA_RESERVE_BOUND_REQUIRED')
          setErrors(current => ({ ...current, ...listingBlockerErrors([{ field: 'reservePrice', code: raw.code }]) }));
        const issues = listingMediaIssueMessages(raw.invalidFieldIssues);
        if (Object.keys(issues).length) {
          setMediaItemErrors(issues);
          setErrors(current => ({ ...current, media: 'Check the highlighted media files before saving.' }));
        }
      }
      if (raw instanceof ApiRequestError && raw.fieldErrors?.length) {
        const serverErrors: Record<string, string> = {};
        for (const item of raw.fieldErrors) {
          if (!item.path || !item.msg) continue;
          const field = item.path.replace(/^(?:body\.)?canonicalFields\./, '');
          const control = ({ headline: 'title', askingPrice: 'price' } as Record<string, string>)[field] ?? field;
          serverErrors[control] = item.msg;
        }
        setErrors((current) => ({ ...current, ...serverErrors }));
      }
      if (
        raw instanceof ApiRequestError &&
        (
          raw.fieldErrors?.some((item) => item.path?.startsWith('paymentTypes')) ||
          /payment type/i.test(message)
        )
      ) {
        const fieldMessage = raw.fieldErrors
          ?.find((item) => item.path?.startsWith('paymentTypes'))
          ?.msg;
        setErrors((current) => ({ ...current, paymentTypes: fieldMessage || message }));
      }
      toast.error(message, { id: 'property-validation' });
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    const messages = Object.values(validationErrors).filter(Boolean);
    if (!messages.length) return;
    toast.error([...new Set(messages)].join(' '), { id: 'property-validation' });
    if (wizard) {
      const keys = Object.keys(validationErrors).filter(key => validationErrors[key]);
      setStep(Math.min(...keys.map(propertyStepForError)));
    }
  }, [validationErrors, wizard]);

  useEffect(() => {
    const key = Object.keys(validationErrors).find(item => validationErrors[item]);
    if (!key) return;
    const frame = requestAnimationFrame(() => {
      const ids: Record<string, string> = { titleDocuments: 'title-document-staging', transactionFeePayer: 'property-transaction-fee-payer', bedrooms: 'property-bedrooms', bathrooms: 'property-bathrooms', reservePrice: 'property-detail-reservePrice', price: 'property-price', title: 'property-title', propertyType: 'property-type' };
      const control = document.getElementById(ids[key] ?? 'property-detail-' + key);
      if (control && !control.closest('[hidden]')) { control.focus(); control.scrollIntoView?.({ block: 'center' }); }
    });
    return () => cancelAnimationFrame(frame);
  }, [validationErrors, step]);

  const updateMilestone = (index: number, patch: Partial<OffPlanPaymentMilestone>) => {
    setMilestones((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  };

  if (wizard && !hydrated) return <p role="status">Loading property form…</p>;

  return (
    <form ref={formRef} onSubmit={(e) => e.preventDefault()} className="space-y-8 scroll-mt-24" style={{ fontFamily: 'Inter, sans-serif' }}>
      {Object.entries(validationErrors).filter(([, message]) => Boolean(message)).map(([key, message]) => <span key={key} id={`form-validation-${key}`} className="sr-only">{message}</span>)}
      {wizard ? <section aria-label="Property creation progress" className="rounded-2xl border border-outline-variant/20 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-widest text-secondary">Step {step + 1} of 6</p>
          <span className="text-sm font-semibold text-on-surface">{Math.round((step + 1) / 6 * 100)}% complete</span>
        </div>
        <div role="progressbar" aria-label="Property form progress" aria-valuemin={0} aria-valuemax={6} aria-valuenow={step + 1} className="mt-3 h-2 overflow-hidden rounded-full bg-surface-container-low">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: ((step + 1) / 6 * 100) + '%' }} />
        </div>
        <ol className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {['Listing basics', 'Location', 'Property details', 'Payments & amenities', 'Media & documents', 'Review'].map((label, index) =>
            <li key={label}><button type="button" aria-current={step === index ? 'step' : undefined} onClick={() => goToStep(index)}
              className={'w-full rounded-lg px-3 py-2 text-left text-xs font-semibold ' + (step === index ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-secondary')}>
              {index + 1}. {label}
            </button></li>)}
        </ol>
        <p className="mt-4 text-xs text-secondary">Next keeps your progress on this device. Save as draft sends the current listing to REALTIQ.</p>
        {localDraftScope ? <div className="mt-3">
          {confirmClearLocal ? <div role="alert" className="rounded-lg border border-outline-variant/30 p-3 text-sm">
            <p>Clear this form and its progress on this device? Saved listings on REALTIQ will remain.</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" className="font-bold text-error" onClick={() => {
                finished.current = true;
                clearPropertyWizardDraft(localDraftScope);
                onClearLocalDraft();
                toast.success('Local listing progress cleared.');
              }}>Clear local progress</button>
              <button type="button" className="font-semibold text-secondary" onClick={() => setConfirmClearLocal(false)}>Cancel</button>
            </div>
          </div> : <button type="button" disabled={saving || mediaUploadBusy || titleUploadBusy} className="text-xs font-bold text-primary underline disabled:opacity-50" onClick={() => setConfirmClearLocal(true)}>Clear local progress</button>}
        </div> : null}
      </section> : null}
      <NotificationMessage kind="warning" message={wizard && localStorageUnavailable ? 'Local progress could not be saved on this device. Use Save as draft to keep your work on the server.' : null} />
      <NotificationMessage kind="success" message={wizard && restoredNotice ? `Your local progress was restored. ${privateFilesNotice ? 'Private title documents may need to be selected or staged again.' : ''}`.trim() : null} />
      {mode === 'create' && allowSubmitForReview && !projectUnit ? <fieldset className="rounded-xl border border-outline-variant/20 p-4">
        <legend className="px-1 text-sm font-bold">Choose an action</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2"><input type="radio" name="property-action" value="save_draft" checked={action === 'save_draft'} onChange={() => setAction('save_draft')} /> Save draft</label>
          <label className="flex items-center gap-2"><input type="radio" name="property-action" value="submit_for_review" checked={action === 'submit_for_review'} onChange={() => setAction('submit_for_review')} /> Submit for review</label>
        </div>
        {reviewRequired ? <p className="mt-2 text-xs text-secondary">* Required to submit for review.</p> : <p className="mt-2 text-xs text-secondary">You can save an incomplete draft.</p>}
      </fieldset> : null}
      {projectUnit ? <p className="text-xs text-secondary">* Required to create a project unit.</p> : null}
      {dictionaryLoading ? <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm text-secondary">Loading available property choices…</p> : null}
      <NotificationMessage kind="warning" message={dictionaryError ? 'We couldn’t load the available property choices. New category, type and option selections are unavailable right now.' : null} actionLabel="Try again" onAction={refreshDictionary} />
      <div hidden={wizard && step !== 0} className="space-y-6">
      <div className="bg-white rounded-2xl p-6 space-y-5 border border-outline-variant/10">
        <h2 className="text-base font-black text-on-surface tracking-tight" style={{ fontFamily: 'Manrope, sans-serif' }}>
          Project and listing mode
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="canonical-listing-kind" className={labelClass}>Listing kind</label>
            <select id="canonical-listing-kind" value={listingKind} onChange={(event) => setListingKind(event.target.value)} className={inputClass}>
              <option value="">Not specified</option>{listingKindOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            {errors.listingKind && <p className={errorClass}>{errors.listingKind}</p>}
          </div>
          <div>
            <label htmlFor="canonical-advertiser-display" className={labelClass}>Advertiser display preference</label>
            <select id="canonical-advertiser-display" value={advertiserDisplay} onChange={(event) => setAdvertiserDisplay(event.target.value)} className={inputClass}>
              <option value="">No preference supplied</option>{advertiserDisplayOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            {errors.advertiserDisplay && <p className={errorClass}>{errors.advertiserDisplay}</p>}
          </div>
          <div>
            <label htmlFor="canonical-live-video" className={labelClass}>Live video available</label>
            <select id="canonical-live-video" value={propertyLiveVideo} onChange={(event) => setPropertyLiveVideo(event.target.value)} className={inputClass}>
              <option value="">Not specified</option><option value="true">Yes</option><option value="false">No</option>
            </select>
            {errors.propertyLiveVideo && <p className={errorClass}>{errors.propertyLiveVideo}</p>}
          </div>
          <div>
            <label htmlFor="property-listing-type" className={labelClass}>Listing type</label>
            <select id="property-listing-type" value={listingType} onChange={(event) => { setListingType(event.target.value as ListingType | ''); setOffPlanTouched(true); }} className={inputClass}>
              {mode === 'edit' ? <option value="">Unanswered</option> : null}
              {LISTING_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="property-project" className={labelClass}>Project<RequiredMark show={projectUnit} /></label>
            <select id="property-project" aria-required={projectUnit || undefined} aria-describedby={errors.projectId ? "project-error" : undefined} value={projectId} onChange={(event) => { setProjectId(event.target.value); setCanonicalUnitTypeId(''); }} className={inputClass} disabled={projectsLoading}>
              <option value="">{projectsLoading ? 'Loading projects...' : 'Standalone property'}</option>
              {projects.map((project) => (
                <option key={project._id} value={project._id}>{project.name}</option>
              ))}
            </select>
            <FieldError id="project-error" message={errors.projectId} />
          </div>
          {projectId ? (
            <>
              <div>
                <label htmlFor="property-unit-type" className={labelClass}>Project unit type<RequiredMark show={projectUnit} /></label>
                <select id="property-unit-type" aria-required={projectUnit || undefined} aria-describedby={errors.canonicalUnitTypeId ? "unit-type-error" : undefined} value={canonicalUnitTypeId} onChange={(event) => setCanonicalUnitTypeId(event.target.value)} className={inputClass} disabled={mode === 'edit' || unitTypesLoading}>
                  <option value="">{unitTypesLoading ? 'Loading unit types…' : 'Choose a unit type'}</option>
                  {projectUnitTypes.map((unitType) => <option key={unitType.id} value={unitType.id}>{String(unitType.canonicalFields.unitTypeName ?? unitType.id)}</option>)}
                </select>
                {mode === 'create' && !projectUnitTypes.length && !unitTypesLoading ? <p className="mt-1 text-xs text-amber-800">Configure a unit type on the project before adding units.</p> : null}
                <NotificationMessage message={unitTypesError ? `Could not load the project unit types: ${unitTypesError}` : null} actionLabel="Retry" onAction={() => { const requestedProjectId = projectId; setUnitTypesLoading(true); setUnitTypesError(null); void projectService.listUnitTypes(requestedProjectId).then((response) => setProjectUnitTypes(response.unitTypes ?? [])).catch((raw: unknown) => setUnitTypesError(raw instanceof Error ? raw.message : 'Unable to load unit types.')).finally(() => setUnitTypesLoading(false)); }} />
                <FieldError id="unit-type-error" message={errors.canonicalUnitTypeId} />
              </div>
              <div>
                <label htmlFor="property-project-unit-number" className={labelClass}>Unit number<RequiredMark show={projectUnit} /></label>
                <input id="property-project-unit-number" aria-required={projectUnit || undefined} aria-describedby={errors.unitNumber ? "unit-number-error" : undefined} value={unitNumber} onChange={(event) => setUnitNumber(event.target.value)} placeholder="e.g. B12" className={inputClass} />
                <FieldError id="unit-number-error" message={errors.unitNumber} />
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="bg-white rounded-2xl p-6 space-y-5 border border-outline-variant/10">
        <h2 className="text-base font-black text-on-surface tracking-tight" style={{ fontFamily: 'Manrope, sans-serif' }}>
          {wizard ? 'Listing basics' : 'Property Details'}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="md:col-span-2">
            <label htmlFor="property-title" className={labelClass}>Title<RequiredMark show={reviewRequired} /></label>
            <input
              id="property-title" aria-required={reviewRequired || undefined} {...validationProps('title')}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. 3 Bedroom Flat in Lekki"
              className={inputClass}
            />
            <FieldError id="property-title-error" message={errors.title} />
          </div>

          <div>
            <label htmlFor="property-category" className={labelClass}>Category</label>
            <select id="property-category" {...validationProps('category')} value={category} onChange={(e) => { setCategory(e.target.value); setPropertyType(''); }} className={inputClass} disabled={!dictionary || categoryOptions.length === 0}>
              <option value="">Choose a category</option>
              {category && !categoryOptions.some((option) => option.value === category) ? <option value={category}>Unavailable option: {category}</option> : null}
              {categoryOptions.map((option) => <option key={option.key ?? option.value} value={option.value}>{option.label}</option>)}
            </select>
            {errors.category && <p className={errorClass}>{errors.category}</p>}
          </div>

          <div>
            <label htmlFor="property-type" className={labelClass}>Property Type<RequiredMark show={reviewRequired} /></label>
            <select id="property-type" aria-required={reviewRequired || undefined} {...validationProps('propertyType')} value={propertyType} onChange={(e) => setPropertyType(e.target.value)} className={inputClass} disabled={!dictionary || propertyTypeOptions.length === 0}>
              <option value="">Choose a property type</option>
              {propertyType && !propertyTypeOptions.some((option) => option.value === propertyType) ? <option value={propertyType}>Unavailable option: {propertyType}</option> : null}
              {propertyTypeOptions.map((option) => (
                <option key={option.key ?? option.value} value={option.value} title={option.definition}>
                  {option.label}
                </option>
              ))}
            </select>
            {propertyTypeOptions.find((option) => option.value === propertyType)?.definition ? <p className="mt-1 text-xs text-secondary">{propertyTypeOptions.find((option) => option.value === propertyType)?.definition}</p> : null}
            <FieldError id="property-type-error" message={errors.propertyType} />
          </div>

          <div>
            <label htmlFor="property-currency" className={labelClass}>Currency</label>
            <select id="property-currency" {...validationProps('currency')} value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass} disabled={!dictionary || currencyOptions.length === 0}>
              <option value="">Choose a currency</option>
              {currency && !currencyOptions.some((option) => option.value.toUpperCase() === currency) ? <option value={currency}>Unavailable option: {currency}</option> : null}
              {currencyOptions.map((option) => <option key={option.key ?? option.value} value={option.value.toUpperCase()}>{option.label}</option>)}
            </select>
            {errors.currency && <p className={errorClass}>{errors.currency}</p>}
          </div>

          <label className="flex items-center gap-2 rounded-lg border border-outline-variant/20 p-3 text-sm font-semibold"><input type="checkbox" aria-required={(reviewRequired && priceOnApplication) || undefined} checked={priceOnApplication} onChange={(event) => { const checked = event.target.checked; setPriceOnApplication(checked); if (checked) setPrice(''); }} />Price on application<RequiredMark show={reviewRequired && priceOnApplication} /></label>

          <div>
            <label htmlFor="property-price" className={labelClass}>Asking price<RequiredMark show={reviewRequired && !priceOnApplication} /></label>
            <input
              id="property-price" aria-required={(reviewRequired && !priceOnApplication) || undefined} {...validationProps('price')}
              type="number"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder={priceOnApplication ? 'Not used while price on application is selected' : 'Enter the whole-number price'}
              min={0}
              step={1}
              disabled={priceOnApplication}
              className={inputClass}
            />
            <FieldError id="property-price-error" message={errors.price} />
          </div>

          {priceChanged ? (
            <div>
              <label className={labelClass}>Reason for price change</label>
              <textarea
                value={priceChangeReason}
                onChange={(e) => setPriceChangeReason(e.target.value.slice(0, 500))}
                rows={3}
                maxLength={500}
                placeholder="Optional note for the price-history record"
                className={`${inputClass} resize-none`}
              />
              <p className="mt-1 text-xs text-secondary">{priceChangeReason.length}/500 characters</p>
              {errors.priceChangeReason && <p className={errorClass}>{errors.priceChangeReason}</p>}
            </div>
          ) : null}

          <div>
            <label htmlFor="property-alternate-price" className={labelClass}>Optional alternate asking price ({currency.toUpperCase() === 'NGN' ? 'USD' : currency.toUpperCase() === 'USD' ? 'NGN' : 'other currency'})</label>
            <input id="property-alternate-price" type="number" min={0} step={1} value={secondAskingPrice} onChange={(event) => setSecondAskingPrice(event.target.value)} disabled={!currency} className={inputClass} placeholder={currency ? 'Seller-stated amount; no conversion is performed' : 'Select the primary currency first'} />
            <p className="mt-1 text-xs text-secondary">The other currency is determined by the primary currency. This is a seller-stated amount, not an exchange-rate calculation.</p>
            {errors.secondAskingPrice && <p className={errorClass}>{errors.secondAskingPrice}</p>}
          </div>

          {!projectUnit && <div className="md:col-span-2">
            <label htmlFor="property-location" className={labelClass}>Location<RequiredMark show={locationRequired} /></label>
            <input
              id="property-location" aria-required={locationRequired || undefined} aria-invalid={Boolean(validationErrors.location) || undefined} aria-describedby={validationErrors.location ? "property-location-validation" : undefined}
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Lekki, Lagos"
              className={inputClass}
            />
            <FieldError id="property-location-error" message={errors.location} />
            {validationErrors.location && <span id="property-location-validation" className="sr-only">{validationErrors.location}</span>}
            <p className="mt-1 text-xs text-secondary">Legacy location fallback, used when street details are empty.</p>
          </div>}

          {!isCommercial ? <>
            <div>
              <label htmlFor="property-bedrooms" className={labelClass}>Bedrooms</label>
              <input id="property-bedrooms" type="number" value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} min={0} className={inputClass} {...validationProps('bedrooms')} />
              {errors.bedrooms && <p className={errorClass}>{errors.bedrooms}</p>}
            </div>
            <div>
              <label htmlFor="property-bathrooms" className={labelClass}>Bathrooms</label>
              <input id="property-bathrooms" type="number" value={bathrooms} onChange={(e) => setBathrooms(e.target.value)} min={0} className={inputClass} {...validationProps('bathrooms')} />
              {errors.bathrooms && <p className={errorClass}>{errors.bathrooms}</p>}
            </div>
          </> : null}

          <div>
            <label className={labelClass}>Internal floor area (m²)</label>
            <input
              aria-label="Internal floor area (m²)"
              type="number"
              value={internalFloorArea}
              onChange={(e) => setInternalFloorArea(e.target.value)}
              placeholder="Enter area in square metres"
              min={0}
              step="any"
              className={inputClass}
            />
            <p className="mt-1 text-xs text-secondary">Enter area in square metres (m²) and use a value greater than zero.</p>
            {errors.internalFloorArea && <p className={errorClass}>{errors.internalFloorArea}</p>}
          </div>

          <div>
            <label className={labelClass}>Build stage</label>
            <select value={completionStage} onChange={(e) => setCompletionStage(e.target.value)} className={inputClass} disabled={!dictionary || buildStageOptions.length === 0}>
              <option value="">Choose a build stage</option>
              {completionStage && !buildStageOptions.some((option) => option.value === completionStage) ? <option value={completionStage}>Unavailable option: {completionStage}</option> : null}
              {buildStageOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            {errors.buildStage && <p className={errorClass}>{errors.buildStage}</p>}
          </div>

          <div>
            <label className={labelClass}>Latitude</label>
            <input
              type="number"
              step="any"
              value={coordinatesLat}
              onChange={(e) => setCoordinatesLat(e.target.value)}
              placeholder="6.45"
              className={inputClass}
            />
            {errors.coordinatesLat && <p className={errorClass}>{errors.coordinatesLat}</p>}
          </div>

          <div>
            <label className={labelClass}>Longitude</label>
            <input
              type="number"
              step="any"
              value={coordinatesLng}
              onChange={(e) => setCoordinatesLng(e.target.value)}
              placeholder="3.39"
              className={inputClass}
            />
            {errors.coordinatesLng && <p className={errorClass}>{errors.coordinatesLng}</p>}
          </div>

          {mode === 'edit' && (
            <div>
              <label className={labelClass}>Current listing status</label>
              <p className="mt-1 rounded-lg bg-surface-container-low px-4 py-3 text-sm capitalize">{initialData?.status ?? 'not provided'}</p>
              <p className="mt-1 text-xs text-secondary">Sale and publication state change through their authorized workflows.</p>
            </div>
          )}

          <div className="md:col-span-2">
            <label className={labelClass}>Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="Describe the property..."
              className={`${inputClass} resize-none`}
            />
            {errors.description && <p className={errorClass}>{errors.description}</p>}
          </div>
        </div>
      </div>

      </div>

      <div hidden={wizard && step !== 1} className="space-y-6">
      <div className="bg-white rounded-2xl p-6 space-y-5 border border-outline-variant/10">
        <div>
          <h2 className="text-base font-black text-on-surface tracking-tight" style={{ fontFamily: 'Manrope, sans-serif' }}>Property address</h2>
          <p className="mt-1 text-xs text-secondary">Leave details blank when you do not know them. “No” and “0” are saved as different answers. Only changed details will be updated.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {projectUnit ? <div className="md:col-span-2 rounded-lg bg-surface-container-low p-4 text-sm"><p className="font-bold">Inherited project address</p><p className="mt-1 text-secondary">{projectAddressPreview || 'The selected project supplies the address.'}</p></div> : <>
          <div>
            <label className={labelClass}>Gated estate</label>
            <select aria-label="Gated estate" value={gatedEstate} onChange={(e) => { const next = e.target.value; setGatedEstate(next); if (next !== 'true') { setLocationSelection((current) => { const selected = { ...current }; delete selected.estate; return selected; }); setLocationLabels((current) => { const selected = { ...current }; delete selected.estate; return selected; }); setEstateName(''); } }} className={inputClass}>
              <option value="">Unanswered</option><option value="true">Yes</option><option value="false">No</option>
            </select>
            {errors.gatedEstate && <p className={errorClass}>{errors.gatedEstate}</p>}
          </div>
          <LocationCascadeFields
            className="md:col-span-2"
            includeEstate={gatedEstate === 'true'}
            initialIds={{ state: locationSelection.state?.id || canonicalText(initialCanonical, 'state'), lga: locationSelection.lga?.id || canonicalText(initialCanonical, 'lga') }}
            initialLabels={{ ...locationLabels, area: locationLabels.area || (/^[a-f\d]{24}$/i.test(canonicalText(initialCanonical, 'area')) ? '' : canonicalText(initialCanonical, 'area')), ...(gatedEstate === 'true' ? { estate: estateName } : {}) }}
            onChange={(selection, labels) => {
              setLocationSelection(selection);
              setLocationLabels(labels);
              setEstateName(labels.estate ?? '');
              setErrors((current) => ({ ...current, locationDirectory: '' }));
            }}
          />
          {errors.locationDirectory ? <p role="alert" className={`${errorClass} md:col-span-2`}>{errors.locationDirectory}</p> : null}
          {gatedEstate === 'true' ? <>
            <div>
              <label htmlFor="property-estate-street" className={labelClass}>Estate access street<RequiredMark show={addressRequired && gatedEstate === "true"} /></label>
              <input id="property-estate-street" aria-required={(addressRequired && gatedEstate === "true") || undefined} aria-invalid={Boolean(validationErrors.estateAccessStreet) || undefined} aria-describedby={validationErrors.estateAccessStreet ? 'estate-access-validation' : undefined} value={estateAccessStreet} onChange={(e) => setEstateAccessStreet(e.target.value)} className={inputClass} />
              {validationErrors.estateAccessStreet && <span id="estate-access-validation" className="sr-only">{validationErrors.estateAccessStreet}</span>}
              <FieldError id="estate-street-error" message={errors.estateAccessStreet} />
            </div>
            <div>
              <label htmlFor="property-estate-internal" className={labelClass}>Estate internal street <span className="normal-case tracking-normal">(optional)</span></label>
              <input id="property-estate-internal" aria-invalid={Boolean(validationErrors.estateInternalStreet) || undefined} aria-describedby={validationErrors.estateInternalStreet ? 'address-validation-estateInternalStreet' : undefined} value={estateInternalStreet} onChange={(e) => setEstateInternalStreet(e.target.value)} className={inputClass} />
              <AddressFieldFeedback field="estateInternalStreet" message={validationErrors.estateInternalStreet} />
              {errors.estateInternalStreet && <p className={errorClass}>{errors.estateInternalStreet}</p>}
            </div>
            <div>
              <label htmlFor="property-estate-unit" className={labelClass}>Estate house or unit number</label>
              <input id="property-estate-unit" aria-invalid={Boolean(validationErrors.estateHouseUnitNumber) || undefined} aria-describedby={validationErrors.estateHouseUnitNumber ? 'address-validation-estateHouseUnitNumber' : undefined} value={estateHouseUnitNumber} onChange={(e) => setEstateHouseUnitNumber(e.target.value)} className={inputClass} />
              <AddressFieldFeedback field="estateHouseUnitNumber" message={validationErrors.estateHouseUnitNumber} />
              {errors.estateHouseUnitNumber && <p className={errorClass}>{errors.estateHouseUnitNumber}</p>}
            </div>
          </> : gatedEstate === 'false' ? <>
            <div>
              <label htmlFor="property-street" className={labelClass}>Street address<RequiredMark show={addressRequired && gatedEstate === "false"} /></label>
              <input id="property-street" aria-required={(addressRequired && gatedEstate === "false") || undefined} aria-invalid={Boolean(validationErrors.streetAddress) || undefined} aria-describedby={validationErrors.streetAddress ? 'street-address-validation' : undefined} value={streetAddress} onChange={(e) => setStreetAddress(e.target.value)} className={inputClass} />
              {validationErrors.streetAddress && <span id="street-address-validation" className="sr-only">{validationErrors.streetAddress}</span>}
              <FieldError id="street-address-error" message={errors.streetAddress} />
            </div>
            <div>
              <label htmlFor="property-house-number" className={labelClass}>House number</label>
              <input id="property-house-number" aria-invalid={Boolean(validationErrors.houseNumber) || undefined} aria-describedby={validationErrors.houseNumber ? 'address-validation-houseNumber' : undefined} value={houseNumber} onChange={(e) => setHouseNumber(e.target.value)} className={inputClass} />
              <AddressFieldFeedback field="houseNumber" message={validationErrors.houseNumber} />
              {errors.houseNumber && <p className={errorClass}>{errors.houseNumber}</p>}
            </div>
          </> : <p className="text-xs text-secondary md:col-span-2">Choose Yes or No to enter the corresponding address path.</p>}
          {gatedEstate !== 'true' && <div>
            <label htmlFor="property-unit-number" className={labelClass}>Unit or flat number <span className="normal-case tracking-normal">(optional)</span></label>
            <input id="property-unit-number" aria-invalid={Boolean(validationErrors.unitOrFlatNumber) || undefined} aria-describedby={validationErrors.unitOrFlatNumber ? 'address-validation-unitOrFlatNumber' : undefined} value={unitOrFlatNumber} onChange={(e) => setUnitOrFlatNumber(e.target.value)} className={inputClass} />
            <AddressFieldFeedback field="unitOrFlatNumber" message={validationErrors.unitOrFlatNumber} />
            {errors.unitOrFlatNumber && <p className={errorClass}>{errors.unitOrFlatNumber}</p>}
          </div>}
          {addressPreview && <div className="md:col-span-2 rounded-lg bg-surface-container-low p-4 text-sm"><p className="font-bold">Address preview</p><p className="mt-1 text-secondary">{addressPreview}</p></div>}
          </>}
          <fieldset className="md:col-span-2">
            <legend className={labelClass}>Access road conditions <span className="normal-case tracking-normal">(select every applicable condition)</span></legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {accessRoadOptions.map((option) => <label key={option.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={accessRoadConditions.includes(option.value)} onChange={(event) => { setAccessRoadTouched(true); setAccessRoadConditions((current) => event.target.checked ? [...current, option.value] : current.filter((item) => item !== option.value)); }} />{option.label}</label>)}
            </div>
            {errors.accessRoadConditions && <p className={errorClass}>{errors.accessRoadConditions}</p>}
            {!accessRoadConditions.length ? <p className="mt-1 text-xs text-secondary">No condition selected yet. The dictionary requires at least one for complete intake.</p> : null}
          </fieldset>
        </div>
        {!projectUnit && gatedEstate === 'true' && (!estateName.trim() || !estateAccessStreet.trim() || !estateHouseUnitNumber.trim()) ?
          <p className="text-xs text-amber-800">Add the full estate address before submitting this listing for review.</p> : null}
        {!projectUnit && gatedEstate === 'false' && (!streetAddress.trim() || !houseNumber.trim()) ?
          <p className="text-xs text-amber-800">Add the full street address before submitting this listing for review.</p> : null}
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          {incompleteCanonicalIntake.length
            ? `Listing details still to complete: ${incompleteCanonicalIntake.join(', ')}. We’ll check whether the listing is ready to submit.`
            : 'The visible listing details are filled in. We’ll check whether the draft is ready to submit.'}
        </p>
        {mode === 'edit' ? <details className="rounded-lg bg-surface-container-low p-3 text-xs text-secondary">
          <summary className="cursor-pointer font-bold">Saved property details</summary>
          {initialCanonical ? <>
            <p className="mt-2">Saved details and the values currently used are shown separately.</p>
            <dl className="mt-3 grid gap-2 sm:grid-cols-2">{Object.entries(initialData.effectiveCanonicalFields ?? {}).map(([key, value]) => <div key={`effective:${key}`}><dt className="font-semibold">{displayDictionaryLabel(key)} · currently used</dt><dd>{savedCanonicalValue({ [key]: value }, key)}</dd></div>)}</dl>
            <dl className="mt-3 grid gap-2 sm:grid-cols-2">{savedCanonicalFields.map(([key, label]) => <div key={key}><dt className="font-semibold">{label}</dt><dd>{savedCanonicalValue(initialCanonical, key)}</dd></div>)}</dl>
          </> : <p className="mt-2">Some saved details could not be loaded. Existing values will stay unchanged unless you edit them here.</p>}
        </details> : null}
      </div>

      </div>

      <div hidden={wizard && step !== 2} className="space-y-6">
      {!projectUnit && <PropertyListingDetails sections={detailSections} definitions={canonicalFieldDefinitions}
        dictionary={dictionary} initial={initialCanonical} fallback={detailFallback} drafts={canonicalMutationDrafts}
        setDrafts={setCanonicalMutationDrafts} errors={validationErrors} reviewRequired={reviewRequired} />}
      {previousDetailDrafts.length > 0 && <section className="space-y-3 rounded-xl border p-4">
        <h2 className="font-bold">Previously added details</h2>
        <p className="text-sm text-secondary">These details were added in an earlier draft.</p>
        {previousDetailDrafts.map((draft) => <div key={draft.field} className="flex items-center justify-between gap-3 text-sm">
          <span>{canonicalFieldDefinitions.find((field) => field.key === draft.field)?.label ?? draft.field}</span>
          <button type="button" className="font-bold text-primary" onClick={() => setCanonicalMutationDrafts((current) => current.filter((item) => item.field !== draft.field))}>Remove change</button>
        </div>)}
      </section>}

      {isCommercial ? <div className="bg-white rounded-2xl p-6 space-y-5 border border-outline-variant/10">
        <h2 className="text-base font-black text-on-surface tracking-tight" style={{ fontFamily: 'Manrope, sans-serif' }}>Commercial details</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div><label className={labelClass}>Frontage (m)</label><input aria-label="Commercial frontage in metres" type="number" min={0} step="any" value={commercialFrontage} onChange={(e) => setCommercialFrontage(e.target.value)} className={inputClass} />{errors.commercialFrontage && <p className={errorClass}>{errors.commercialFrontage}</p>}</div>
          <div><label className={labelClass}>Floors or units</label><input type="number" min={0} step={1} value={commercialFloorsOrUnits} onChange={(e) => setCommercialFloorsOrUnits(e.target.value)} className={inputClass} />{errors.commercialFloorsOrUnits && <p className={errorClass}>{errors.commercialFloorsOrUnits}</p>}</div>
          <div><label className={labelClass}>Loading vehicle access</label><select value={loadingVehicleAccess} onChange={(e) => setLoadingVehicleAccess(e.target.value)} className={inputClass}><option value="">Unanswered</option><option value="true">Yes</option><option value="false">No</option></select>{errors.loadingVehicleAccess && <p className={errorClass}>{errors.loadingVehicleAccess}</p>}</div>
          {loadingVehicleAccess === 'true' ? <div><label className={labelClass}>Loading access type</label><input value={loadingVehicleAccessType} onChange={(e) => setLoadingVehicleAccessType(e.target.value)} className={inputClass} />{errors.loadingVehicleAccessType && <p className={errorClass}>{errors.loadingVehicleAccessType}</p>}</div> : null}
          <div><label className={labelClass}>Lift count</label><input type="number" min={0} step={1} value={liftCount} onChange={(e) => setLiftCount(e.target.value)} className={inputClass} />{errors.liftCount && <p className={errorClass}>{errors.liftCount}</p>}</div>
          <div><label className={labelClass}>Fit-out</label><select value={fitOut} onChange={(e) => setFitOut(e.target.value)} className={inputClass} disabled={!dictionary || fitOutOptions.length === 0}><option value="">Unanswered</option>{fitOutOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>{errors.fitOut && <p className={errorClass}>{errors.fitOut}</p>}</div>
        </div>
        {!projectUnit && <CanonicalFieldMutationsEditor target="property" title="Commercial use and power" include={commercialExtraFields}
          value={canonicalMutationDrafts.filter((draft) => commercialExtraFields.includes(draft.field))}
          onChange={(next) => setCanonicalMutationDrafts((current) => [...current.filter((draft) => !commercialExtraFields.includes(draft.field)), ...next])}
          canonicalFields={initialCanonical} createMode={mode === 'create'} />}
      </div> : null}

      {listingType === 'off_plan' ? (
        <div onChange={() => setOffPlanTouched(true)} className="bg-white rounded-2xl p-6 space-y-5 border border-outline-variant/10">
          <h2 className="text-base font-black text-on-surface tracking-tight" style={{ fontFamily: 'Manrope, sans-serif' }}>
            Off-plan terms
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <label className={labelClass}>Development status</label>
              <select value={developmentStatus} onChange={(event) => setDevelopmentStatus(event.target.value as OffPlanDevelopmentStatus)} className={inputClass}>
                {DEVELOPMENT_STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>Progress %</label>
              <input type="number" min={0} max={100} value={constructionProgress} onChange={(event) => setConstructionProgress(event.target.value)} className={inputClass} />
              {errors.constructionProgress ? <p className={errorClass}>{errors.constructionProgress}</p> : null}
            </div>
            <div>
              <label className={labelClass}>Expected completion</label>
              <input type="date" value={expectedCompletionDate} onChange={(event) => setExpectedCompletionDate(event.target.value)} className={inputClass} />
              {errors.expectedCompletionDate ? <p className={errorClass}>{errors.expectedCompletionDate}</p> : null}
            </div>
            <div>
              <label className={labelClass}>Construction start</label>
              <input type="date" value={constructionStartDate} onChange={(event) => setConstructionStartDate(event.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Handover date</label>
              <input type="date" value={handoverDate} onChange={(event) => setHandoverDate(event.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Unit type</label>
              <input value={unitType} onChange={(event) => setUnitType(event.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Reservation amount</label>
              <input type="number" min={0} value={reservationAmount} onChange={(event) => setReservationAmount(event.target.value)} className={inputClass} />
              {errors.reservationAmount ? <p className={errorClass}>{errors.reservationAmount}</p> : null}
            </div>
            <div>
              <label className={labelClass}>Minimum deposit</label>
              <input type="number" min={0} value={minimumInitialDeposit} onChange={(event) => setMinimumInitialDeposit(event.target.value)} className={inputClass} />
              {errors.minimumInitialDeposit ? <p className={errorClass}>{errors.minimumInitialDeposit}</p> : null}
            </div>
            <div>
              <label className={labelClass}>Total units planned</label>
              <input type="number" min={0} value={totalUnitsPlanned} onChange={(event) => setTotalUnitsPlanned(event.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Units available</label>
              <input type="number" min={0} value={unitsAvailable} onChange={(event) => setUnitsAvailable(event.target.value)} className={inputClass} />
              {errors.unitsAvailable ? <p className={errorClass}>{errors.unitsAvailable}</p> : null}
            </div>
            <label className="flex items-center gap-2 rounded-lg bg-surface-container-low px-4 py-3 text-sm font-bold">
              <input type="checkbox" checked={offPlanInstallmentAvailable} onChange={(event) => setOffPlanInstallmentAvailable(event.target.checked)} />
              Installment available
            </label>
            <div>
              <label className={labelClass}>Installment duration months</label>
              <input type="number" min={0} value={installmentDurationMonths} onChange={(event) => setInstallmentDurationMonths(event.target.value)} className={inputClass} />
            </div>
            <label className="flex items-center gap-2 rounded-lg bg-surface-container-low px-4 py-3 text-sm font-bold">
              <input type="checkbox" checked={floorPlanAvailable} onChange={(event) => setFloorPlanAvailable(event.target.checked)} />
              Floor plan available
            </label>
            <label className="flex items-center gap-2 rounded-lg bg-surface-container-low px-4 py-3 text-sm font-bold">
              <input type="checkbox" checked={showUnitAvailable} onChange={(event) => setShowUnitAvailable(event.target.checked)} />
              Show unit availability
            </label>
            <textarea value={paymentPlanDescription} onChange={(event) => setPaymentPlanDescription(event.target.value)} rows={3} placeholder="Payment plan description" className={`${inputClass} md:col-span-3 resize-none`} />
            <textarea value={developerGuaranteeInformation} onChange={(event) => setDeveloperGuaranteeInformation(event.target.value)} rows={3} placeholder="Developer guarantee information" className={`${inputClass} md:col-span-3 resize-none`} />
            <textarea value={refundPolicy} onChange={(event) => setRefundPolicy(event.target.value)} rows={3} placeholder="Refund policy" className={`${inputClass} md:col-span-3 resize-none`} />
            <div className="md:col-span-3">
              <textarea value={riskDisclosure} onChange={(event) => setRiskDisclosure(event.target.value)} rows={4} placeholder="Risk disclosure (required)" className={`${inputClass} resize-none`} />
              {errors.riskDisclosure ? <p className={errorClass}>{errors.riskDisclosure}</p> : null}
            </div>
          </div>
          <div className="rounded-xl border border-outline-variant/10 p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-black">Payment milestones</h3>
              <button type="button" onClick={() => { setOffPlanTouched(true); setMilestones((current) => [...current, { sequence: current.length + 1, title: '' }]); }} className="rounded-lg bg-surface-container-low px-3 py-2 text-xs font-bold">
                Add milestone
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {milestones.map((milestone, index) => (
                <div key={index} className="grid gap-2 rounded-lg bg-surface-container-low p-3 md:grid-cols-5">
                  <input type="number" value={milestone.sequence} onChange={(event) => updateMilestone(index, { sequence: Number(event.target.value) })} className={inputClass} />
                  <input value={milestone.title ?? ''} onChange={(event) => updateMilestone(index, { title: event.target.value })} placeholder="Title" className={inputClass} />
                  <input type="number" value={milestone.percentage ?? ''} onChange={(event) => updateMilestone(index, { percentage: event.target.value ? Number(event.target.value) : undefined })} placeholder="%" className={inputClass} />
                  <input type="number" value={milestone.amount ?? ''} onChange={(event) => updateMilestone(index, { amount: event.target.value ? Number(event.target.value) : undefined })} placeholder="Amount" className={inputClass} />
                  <button type="button" onClick={() => { setOffPlanTouched(true); setMilestones((current) => current.filter((_, itemIndex) => itemIndex !== index)); }} className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-error">
                    Remove
                  </button>
                </div>
              ))}
            </div>
            {errors.paymentMilestones ? <p className={errorClass}>{errors.paymentMilestones}</p> : null}
          </div>
        </div>
      ) : null}

      <StructuredFactsFields value={structuredFacts} onChange={(facts) => { setStructuredFacts(facts); setStructuredFactsTouched(true); }} errors={errors} sellerMode hideFloors={visibleDetailKeys.has('terraceFloors')} />

      </div>

      <div hidden={wizard && step !== 3} className="space-y-6">
      {!projectUnit && !initialData?.project ? <fieldset className="rounded-2xl border border-outline-variant/10 bg-white p-6">
        <legend className="px-1 text-base font-black text-on-surface">Transaction terms</legend>
        <label htmlFor="property-transaction-fee-payer" className={labelClass}>Transaction fee payer<RequiredMark show={reviewRequired || mode === 'edit'} /></label>
        <select id="property-transaction-fee-payer" className={inputClass} value={transactionFeePayer}
          aria-required={reviewRequired || mode === 'edit' || undefined} {...validationProps('transactionFeePayer')}
          onChange={event => { setTransactionFeePayer(isTransactionFeePayer(event.target.value) ? event.target.value : ''); setErrors(current => ({ ...current, transactionFeePayer: '' })); }}>
          <option value="">Choose a payer</option>
          {transactionFeePayers.map(payer => <option key={payer} value={payer}>{payer === 'buyer' ? 'Buyer' : payer === 'seller' ? 'Seller' : 'Split between buyer and seller'}</option>)}
        </select>
        <p className="mt-2 text-xs text-secondary">A split defaults to 50/50 unless the locked transaction terms specify another ratio.</p>
        {validationErrors.transactionFeePayer ? <p className={errorClass}>{validationErrors.transactionFeePayer}</p> : null}
      </fieldset> : <p className="rounded-lg bg-surface-container-low p-4 text-sm text-secondary">Transaction fee payer is inherited from the project or unit type. Edit the owning project or unit type to change it.</p>}
      <fieldset
        aria-describedby={validationErrors.paymentTypes ? 'form-validation-paymentTypes' : 'payment-types-help'}
        className="rounded-2xl border border-outline-variant/10 bg-white p-6"
      >
        <legend className="px-1 text-base font-black text-on-surface">Payment options</legend>
        <p id="payment-types-help" className="mt-1 text-xs text-secondary">
          Select every payment method buyers may use. Offering a method does not create or approve a payment plan.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {PROPERTY_PAYMENT_TYPE_ORDER.map((type) => {
            const checked = paymentTypes.includes(type);
            return (
              <label
                key={type}
                className={`flex items-start gap-3 rounded-xl border p-4 ${
                  checked ? 'border-primary bg-primary/5' : 'border-outline-variant/20'
                } cursor-pointer`}
              >
                <input
                  type="checkbox"
                  name="paymentTypes"
                  value={type}
                  checked={checked}
                  aria-invalid={Boolean(validationErrors.paymentTypes) || undefined}
                  aria-describedby={validationErrors.paymentTypes ? 'form-validation-paymentTypes' : undefined}
                  onChange={() => togglePaymentType(type)}
                  className="mt-1"
                />
                <span>
                  <span className="flex items-center gap-1.5 text-sm font-bold">
                    <span aria-hidden="true" className="material-symbols-outlined text-lg">{propertyPaymentTypeIcons[type]}</span>
                    {type === 'installment' ? 'Installment plan' : propertyPaymentTypeLabels[type]}
                  </span>
                  <span className="mt-1 block text-xs text-secondary">
                    {type === 'outright'
                      ? 'Buyer can use the approved outright checkout when available'
                      : type === 'installment'
                        ? 'Buyer can create an installment plan'
                        : 'Buyer can create a protected escrow'}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        {errors.paymentTypes ? <p id="payment-types-error" role="alert" className={errorClass}>{errors.paymentTypes}</p> : null}
      </fieldset>

      <fieldset id="property-payment-options" tabIndex={-1} className="rounded-2xl border border-outline-variant/10 bg-white p-6" aria-describedby={validationErrors.paymentOptions ? 'payment-options-error' : undefined}>
        <legend className="px-1 text-base font-black text-on-surface">Published payment options</legend>
        <p className="mt-1 text-xs text-secondary">Choose from the options shown. Available choices may depend on the property type.</p>
        {paymentOptions.includes('Mortgage Accepted') && !mortgageEnabled ? <label className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><input type="checkbox" checked onChange={() => { setPaymentOptionsTouched(true); setPaymentOptions((current) => current.filter((item) => item !== 'Mortgage Accepted')); }} /><span>Mortgage Accepted is no longer available. Clear this saved option before saving changes.</span></label> : null}
        {!paymentOptionValues.length ? <p role="status" className="mt-3 text-sm text-secondary">Payment options are unavailable right now. Please try again later.</p> : <div className="mt-3 grid gap-2 sm:grid-cols-2">{paymentOptionValues.filter((option) => option.value !== 'Mortgage Accepted' || mortgageEnabled).map((option) => <label key={option.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={paymentOptions.includes(option.value)} onChange={(event) => { setPaymentOptionsTouched(true); setPaymentOptions((current) => event.target.checked ? [...current, option.value] : current.filter((item) => item !== option.value)); }} />{option.label}</label>)}</div>}
        {!mortgageEnabled ? <p className="mt-2 text-xs text-secondary">Mortgage payments are not available yet.</p> : null}
        {validationErrors.paymentOptions ? <p id="payment-options-error" className={errorClass}>{validationErrors.paymentOptions}</p> : null}
      </fieldset>

      </div>

      <div hidden={wizard && step !== 4} className="space-y-6">
      <div className="bg-white rounded-2xl p-6 space-y-4 border border-outline-variant/10">
        <h2 className="text-base font-black text-on-surface tracking-tight" style={{ fontFamily: 'Manrope, sans-serif' }}>
          Amenities
        </h2>

        {!dictionary ? <p role="status" className="text-sm text-secondary">{dictionaryLoading ? 'Loading amenity choices…' : 'Amenity choices are unavailable right now. Please try again later.'}</p> : null}
        {dictionary && !amenityGroups.length ? <p role="status" className="text-sm text-secondary">Amenities are unavailable right now. Please try again later.</p> : null}
        {amenities.filter((item) => !amenityGroups.some((group) => group.entries.some((entry) => entry.key === item || entry.value === item))).map((stale) => <p key={`stale:${stale}`} role="status" className="text-xs text-amber-800">Previously selected amenity “{stale}” is no longer available. Choose from the current options before changing it.</p>)}
        {amenityGroups.map((group) => <fieldset key={group.label} className="rounded-lg border border-outline-variant/20 p-3">
          <legend className="px-1 text-xs font-bold">{group.label}</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{group.entries.map((amenity) => <label key={amenity.key ?? amenity.value} className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={amenities.some((item) => item === amenity.value || item === amenity.label)} onChange={(event) => setAmenities((current) => {
              const remaining = current.filter((item) => item !== amenity.value && item !== amenity.label);
              return event.target.checked ? [...remaining, amenity.value] : remaining;
            })} />
            <span>{amenity.label}{amenity.priority ? <span className="ml-1 text-xs font-semibold text-secondary">Priority</span> : null}</span>
          </label>)}</div>
        </fieldset>)}
        <div className="mt-4">
          <div>
            <label htmlFor="canonical-other-amenity" className={labelClass}>Other amenity <span className="normal-case tracking-normal">(optional)</span></label>
            <input id="canonical-other-amenity" value={otherAmenity} onChange={(event) => setOtherAmenity(event.target.value)} className={inputClass} />
            {errors.otherAmenity && <p className={errorClass}>{errors.otherAmenity}</p>}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl p-6 space-y-4 border border-outline-variant/10">
        <h2 className="text-base font-black text-on-surface tracking-tight" style={{ fontFamily: 'Manrope, sans-serif' }}>
          Media
        </h2>
        <MediaUploader value={media} onChange={changeMedia} error={errors.media}
          section="Photos" savedMedia={mode === 'edit' ? initialData?.media : undefined}
          itemErrors={mediaItemErrors} onBusyChange={setMediaUploadBusy} onPendingChange={setMediaUploadPending} disabled={saving} />
      </div>

      {(mode === 'create' || initialData?.status !== 'sold') ? <>
        <TitleDocumentStaging recovery={titleStagingRecovery} onChange={updateTitleDocuments} onBusyChange={setTitleUploadBusy} />
        {errors.titleDocuments ? <p role="alert" className={errorClass}>{errors.titleDocuments}</p> : null}
      </> : null}

      </div>

      {!wizard && allowSubmitForReview && !projectId && mode === 'edit' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={(e) => void handleSubmit(e, 'save_draft')} disabled={saving || submissionBlocked || titleUploadBusy} aria-busy={savingDraft || undefined} className="inline-flex items-center justify-center gap-2 rounded-xl border py-4 text-sm font-bold">{savingDraft ? <span aria-hidden="true" className="material-symbols-outlined animate-spin text-base">progress_activity</span> : null}{savingDraft ? 'Saving…' : submitLabel}</button>
          <button type="button" onClick={(e) => void handleSubmit(e, 'submit_for_review')} disabled={saving || submissionBlocked || titleUploadBusy} aria-busy={submittingReview || undefined} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary py-4 text-sm font-bold text-on-primary">{submittingReview ? <span aria-hidden="true" className="material-symbols-outlined animate-spin text-base">progress_activity</span> : null}{submittingReview ? 'Submitting…' : 'Submit changes for review'}</button>
        </div>
      ) : !wizard && allowSubmitForReview && !projectId && !projectUnit ? (
        <div className="space-y-3">
          <button type="button" onClick={(e) => void handleSubmit(e, action)} disabled={saving || submissionBlocked || titleUploadBusy} aria-busy={saving || undefined} className="inline-flex w-full items-center justify-center gap-2 rounded-xl py-4 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60" style={{ background: 'linear-gradient(135deg, #000000 0%, #111c2d 100%)' }}>
            {saving ? <span aria-hidden="true" className="material-symbols-outlined animate-spin text-base">progress_activity</span> : null}
            {savingDraft ? 'Saving…' : submittingReview ? 'Submitting…' : action === 'save_draft' ? submitLabel : mode === 'edit' ? 'Submit changes for review' : 'Submit for review'}
          </button>
          <p className="text-xs text-secondary">Drafts remain private. Submitted listings appear publicly only after approval.</p>
        </div>
      ) : !wizard ? (
        <button
          type="button"
          onClick={(e) => void handleSubmit(e, 'save_draft')}
          disabled={saving || submissionBlocked || titleUploadBusy}
          className="w-full py-4 rounded-xl text-white font-bold text-sm tracking-tight hover:opacity-90 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
          style={{ background: 'linear-gradient(135deg, #000000 0%, #111c2d 100%)' }}
        >
          {savingDraft ? 'Saving...' : submitLabel}
        </button>
      ) : null}
      {wizard ? <>
        <div hidden={step !== 5} className="rounded-2xl border border-outline-variant/20 bg-white p-6">
          <h2 className="text-lg font-bold">Review your listing</h2>
          <p className="mt-2 text-sm text-secondary">Check your details before submitting. You can return to any step to make changes.</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-secondary">Title</dt><dd className="font-semibold">{title || 'Not entered'}</dd></div>
            <div><dt className="text-secondary">Category</dt><dd className="font-semibold">{categoryOptions.find((option) => option.value === category)?.label || 'Not selected'}</dd></div>
            <div><dt className="text-secondary">Property type</dt><dd className="font-semibold">{propertyTypeOptions.find((option) => option.value === propertyType)?.label || 'Not selected'}</dd></div>
            <div><dt className="text-secondary">Location</dt><dd className="font-semibold">{projectUnit ? projectAddressPreview || 'Inherited from project' : addressPreview || location || 'Not entered'}</dd></div>
            <div><dt className="text-secondary">Asking price</dt><dd className="font-semibold">{priceOnApplication ? 'Price on application' : !price.trim() ? 'Not entered' : Number.isFinite(Number(price)) ? Number(price).toLocaleString('en-NG') : price}</dd></div>
            <div><dt className="text-secondary">Media</dt><dd>{media.length} items</dd></div>
            <div><dt className="text-secondary">Staged title documents</dt><dd>{titleDocuments.length}</dd></div>
          </dl>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant/20 bg-white p-4">
          <button type="button" disabled={step === 0 || saving} onClick={() => goToStep(step - 1)} className="rounded-lg border px-4 py-3 text-sm font-bold disabled:opacity-40">Back</button>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={saving || titleUploadBusy} aria-busy={savingDraft || undefined} onClick={(e) => void handleSubmit(e, 'save_draft')} className="inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-3 text-sm font-bold">{savingDraft ? <span aria-hidden="true" className="material-symbols-outlined animate-spin text-base">progress_activity</span> : null}{savingDraft ? 'Saving…' : projectUnit ? 'Save unit' : 'Save as draft'}</button>
            {step < 5 ? <button type="button" disabled={saving} onClick={() => goToStep(step + 1)} className="rounded-lg bg-primary px-5 py-3 text-sm font-bold text-on-primary">Next</button>
              : allowSubmitForReview && !projectUnit && !projectId ? <button type="button" disabled={saving || titleUploadBusy} aria-busy={submittingReview || undefined} onClick={(e) => void handleSubmit(e, 'submit_for_review')} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-bold text-on-primary">{submittingReview ? <span aria-hidden="true" className="material-symbols-outlined animate-spin text-base">progress_activity</span> : null}{submittingReview ? 'Submitting…' : 'Submit for review'}</button> : null}
          </div>
        </div>
      </> : null}
    </form>
  );
};

const PropertyForm = (props: PropertyFormProps) => {
  const [revision, setRevision] = useState(0);
  return <PropertyFormContent key={revision} {...props} onClearLocalDraft={() => setRevision(value => value + 1)} />;
};

export default PropertyForm;
