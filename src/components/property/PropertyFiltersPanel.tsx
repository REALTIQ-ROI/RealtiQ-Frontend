import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import type { PropertyFilters } from '../../types';
import { catalogueQueryForDisplay, type CatalogueQueryChanges } from '../../utils/catalogueQuery';
import { useCanonicalFieldDictionary } from '../../hooks/useCanonicalFieldDictionary';
import { canonicalSearchControls, canonicalSearchQueryValue, canonicalSearchValueFromUrl, type CanonicalSearchControl } from '../../utils/canonicalSearchFilters';
import type { AccountProfileSummary } from '../../services/profileService';
import Button from '../ui/Button';
import FilterDrawer from '../ui/FilterDrawer';
import { catalogueFilterChips } from '../../utils/catalogueFilterChips';
import LocationCascadeFields from './LocationCascadeFields';
import type { LocationCascadeSelection, LocationSuggestionLevel } from '../../services/locationService';
import { dictionaryVocabularyOptions, fieldVocabularyOptions, groupedFieldVocabularyOptions } from '../../utils/propertyVocabulary';

interface PropertyFiltersProps {
  initialFilters?: PropertyFilters;
  initialQuery?: URLSearchParams;
  activeProfile?: AccountProfileSummary | null;
  entityLabel?: 'properties' | 'projects';
  onSaveSearch?: () => void;
  onApply: (changes: CatalogueQueryChanges, clearAll?: boolean, replace?: boolean) => void;
}

const sorts: Array<[NonNullable<PropertyFilters['sort']>, string]> = [
  ['recommended', 'Recommended'], ['newest', 'Newest'], ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'], ['handover_soonest', 'Handover soonest'],
  ['verified_first', 'Verified first'], ['recently_reduced', 'Recently reduced'],
  ['largest_reduction', 'Largest price drop'], ['bedrooms_desc', 'Most bedrooms'],
  ['floor_area_desc', 'Largest floor area'], ['highest_rated', 'Highest rated'],
  ['trust_tier', 'Trust tier'],
];
const isMortgageChoice = (value: string) => value.toLowerCase().replaceAll(/[^a-z]/g, '') === 'mortgageaccepted';
type DynamicFilterGroup = 'rooms' | 'size' | 'build' | 'condition' | 'features' | 'title' | 'trust' | 'media' | 'provenance';
const dynamicFilterGroup = (control: CanonicalSearchControl): DynamicFilterGroup => {
  const subject = `${control.field.key} ${control.label}`.toLowerCase();
  if (/title|deed|legal|document/.test(subject)) return 'title';
  if (/verif|trust/.test(subject)) return 'trust';
  if (/tour|photo|video|drone|floor.?plan|media/.test(subject)) return 'media';
  if (/bedroom|bathroom|powder.?room|en.?suite|toilet/.test(subject)) return 'rooms';
  if (/floor.?area|built.?up|plot|footprint|square.?metre|size/.test(subject)) return 'size';
  if (/milestone|handover|construction|build.?stage|completion/.test(subject)) return 'build';
  if (/furnish|servic|occupan|access.?road|architect|condition|parking|garage/.test(subject)) return 'condition';
  if (/advertis|listed.?by|status|published|recency|source/.test(subject)) return 'provenance';
  return 'features';
};

const PropertyFiltersPanel = ({ initialFilters = {}, initialQuery: initialQueryInput, activeProfile, entityLabel = 'properties', onSaveSearch, onApply }: PropertyFiltersProps) => {
  const initialQuery = useMemo(() => catalogueQueryForDisplay(initialQueryInput ?? new URLSearchParams()), [initialQueryInput]);
  const { dictionary, error: dictionaryError, refresh: refreshDictionary } = useCanonicalFieldDictionary();
  const dynamicControls = useMemo(() => canonicalSearchControls(dictionary).filter(({ field }) => !['projectType', 'availability', 'advertiserType'].includes(field.key)), [dictionary]);
  const dictionaryPropertyTypes = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'propertyType'), dictionary), [dictionary]);
  const dictionaryProjectTypes = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'projectType'), dictionary), [dictionary]);
  const buildStageOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'buildStage'), dictionary), [dictionary]);
  const advertiserField = dictionary?.fields.find((field) => field.key === 'advertiserType');
  const advertiserOptions = useMemo(() => dictionaryVocabularyOptions(dictionary, 'advertiserTypes', advertiserField), [advertiserField, dictionary]);
  const paymentOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'paymentOptions'), dictionary), [dictionary]);
  const furnishingOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'furnishing'), dictionary), [dictionary]);
  const servicedOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'servicedStatus'), dictionary), [dictionary]);
  const occupancyOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'occupancy'), dictionary), [dictionary]);
  const mortgageEnabled = dictionary?.configuration.mortgage?.state === 'enabled';
  const [dynamicValues, setDynamicValues] = useState<Record<string, string | string[]>>({});
  const [dynamicError, setDynamicError] = useState('');
  const dynamicValue = (control: CanonicalSearchControl) => dynamicValues[control.field.key] ?? canonicalSearchValueFromUrl(control, initialQuery ?? new URLSearchParams());
  const setDynamicValue = (control: CanonicalSearchControl, value: string | string[]) => { setDynamicError(''); setDynamicValues((current) => ({ ...current, [control.field.key]: value })); };
  const [values, setValues] = useState({
    search: initialFilters.search ?? '',
    minPrice: initialFilters.minPrice?.toString() ?? '',
    maxPrice: initialFilters.maxPrice?.toString() ?? '',
    propertyType: initialFilters.propertyType ?? '',
    projectType: initialQuery?.get('projectType') ?? '',
    bedrooms: initialFilters.bedrooms?.toString() ?? '',
    bathrooms: initialQuery?.get('exactFullBathrooms') ?? initialQuery?.get('fullBathrooms') ?? initialQuery?.get('bathrooms') ?? initialFilters.bathrooms?.toString() ?? initialFilters.exactFullBathrooms?.toString() ?? '',
    buildStage: initialQuery?.getAll('buildStage') ?? [],
    status: initialQuery?.get('status') ?? initialFilters.status ?? 'available',
    sort: initialFilters.sort ?? 'recommended',
    priceBand: initialQuery?.get('priceBand') ?? '',
    includeUnpriced: initialQuery?.get('includeUnpriced') !== 'false',
    withPhotosOnly: initialQuery?.get('withPhotosOnly') !== 'false',
    includeUnderOffer: initialQuery?.get('includeUnderOffer') === 'true',
    includeSold: initialQuery?.get('includeSold') === 'true',
    platformVerifiedTitleOnly: initialQuery?.get('platformVerifiedTitleOnly') === 'true',
    platformVerifiedListingOnly: initialQuery?.get('platformVerifiedListingOnly') === 'true',
    has3dTour: initialQuery?.get('has3dTour') === 'true',
    hasFloorPlan: initialQuery?.get('hasFloorPlan') === 'true',
    openHouse: initialQuery?.get('openHouse') === 'true',
    reducedSinceListing: initialQuery?.get('reducedSinceListing') === 'true',
    negotiable: initialQuery?.get('negotiable') === 'true',
    serviceCharge: initialQuery?.get('serviceCharge') ?? '',
    paymentOptions: initialQuery?.getAll('paymentOptions') ?? [],
    instalmentDuration: initialQuery?.get('instalmentDuration') ?? '',
    initialDepositCap: initialQuery?.get('initialDepositCap') ?? '',
    escrowAvailable: initialQuery?.get('escrowAvailable') === 'true',
    readyToMoveIn: initialQuery?.get('readyToMoveIn') === 'true',
    furnishing: initialQuery?.get('furnishing') ?? '',
    servicedStatus: initialQuery?.get('servicedStatus') ?? '',
    parkingSpaces: initialQuery?.get('parkingSpaces') ?? '',
    occupancy: initialQuery?.get('occupancy') ?? '',
    publishedWithin: initialQuery?.get('publishedWithin') ?? '',
    videoTour: initialQuery?.get('videoTour') ?? '',
    hasDroneFlyThrough: initialQuery?.get('hasDroneFlyThrough') === 'true',
    openHouseThisWeekend: initialQuery?.get('openHouseThisWeekend') === 'true',
    privateShowingsByAppointment: initialQuery?.get('privateShowingsByAppointment') === 'true',
    hasShowHome: initialQuery?.get('hasShowHome') === 'true',
    distressSaleOnly: initialQuery?.get('distressSaleOnly') === 'true',
    allBedroomsEnSuite: initialQuery?.get('allBedroomsEnSuite') ?? '',
    minInternalFloorArea: initialQuery?.get('minInternalFloorArea') ?? '',
    maxInternalFloorArea: initialQuery?.get('maxInternalFloorArea') ?? '',
    minBedrooms: initialQuery?.get('minBedrooms') ?? initialQuery?.get('min_beds') ?? '',
    maxBedrooms: initialQuery?.get('maxBedrooms') ?? initialQuery?.get('max_beds') ?? '',
    minFullBathrooms: initialQuery?.get('minFullBathrooms') ?? initialQuery?.get('minBathrooms') ?? '',
    maxFullBathrooms: initialQuery?.get('maxFullBathrooms') ?? initialQuery?.get('maxBathrooms') ?? '',
    exactBedrooms: initialQuery?.get('exactBedrooms') ?? '',
    internalFloorArea: initialQuery?.get('internalFloorArea') ?? '',
    unitFootprint: initialQuery?.get('unitFootprint') ?? '',
    plotSize: initialQuery?.get('plotSize') ?? '',
    powderRooms: initialQuery?.get('powderRooms') ?? initialQuery?.get('toilets') ?? '',
    minPowderRooms: initialQuery?.get('minPowderRooms') ?? '',
    maxPowderRooms: initialQuery?.get('maxPowderRooms') ?? '',
    minBuiltUpArea: initialQuery?.get('minBuiltUpArea') ?? initialQuery?.get('min_built_up_area') ?? '',
    maxBuiltUpArea: initialQuery?.get('maxBuiltUpArea') ?? initialQuery?.get('max_built_up_area') ?? '',
    minPlotArea: initialQuery?.get('minPlotArea') ?? initialQuery?.get('min_plot_area') ?? '',
    maxPlotArea: initialQuery?.get('maxPlotArea') ?? initialQuery?.get('max_plot_area') ?? '',
    numberOfFloors: initialQuery?.get('numberOfFloors') ?? '',
    handoverFrom: initialQuery?.get('handoverFrom') ?? '',
    handoverBy: initialQuery?.get('handoverBy') ?? '',
    state: initialQuery?.get('state') ?? '',
    lga: initialQuery?.get('lga') ?? '',
    area: initialQuery?.get('area') ?? '',
    gatedEstate: initialQuery?.get('gatedEstate') ?? '',
    estateName: initialQuery?.get('estateName') ?? '',
    exactReference: initialQuery?.get('reference') ?? initialQuery?.get('exactReference') ?? '',
    advertiserType: initialQuery?.get('advertiserType') ?? '',
    fromAccountsIFollow: initialQuery?.get('fromAccountsIFollow') === 'true',
    commuteFrom: initialQuery?.get('commuteFrom') ?? '',
    commuteMinutes: initialQuery?.get('commuteMinutes') ?? '',
    nearbyLat: initialQuery?.get('nearbyLat') ?? '',
    nearbyLng: initialQuery?.get('nearbyLng') ?? '',
    nearbyRadiusKm: initialQuery?.get('nearbyRadiusKm') ?? '',
  });
  const startingValues = useRef(values);
  const [clearRequested, setClearRequested] = useState(false);
  const initialSearchValue = initialQuery.get('search') ?? '';
  const lastUrlSearch = useRef(initialSearchValue);
  const lastSubmittedSearch = useRef(initialSearchValue.trim());
  const onApplyRef = useRef(onApply);
  onApplyRef.current = onApply;
  useEffect(() => {
    const nextSearch = initialSearchValue;
    if (lastUrlSearch.current === nextSearch) return;
    lastUrlSearch.current = nextSearch;
    lastSubmittedSearch.current = nextSearch.trim();
    setValues((current) => current.search === nextSearch ? current : { ...current, search: nextSearch });
  }, [initialSearchValue]);
  const [locationLabels, setLocationLabels] = useState<Partial<Record<LocationSuggestionLevel, string>>>({});
  const [locationSelection, setLocationSelection] = useState<LocationCascadeSelection>({});
  const [moreOpen, setMoreOpen] = useState(false);
  const [locationVersion, setLocationVersion] = useState(0);
  const draftSnapshot = useRef({ values, dynamicValues, locationLabels, locationSelection, clearRequested });
  const openFilters = () => {
    draftSnapshot.current = { values, dynamicValues, locationLabels, locationSelection, clearRequested };
    setMoreOpen(true);
  };
  const closeFilters = () => {
    const previous = draftSnapshot.current;
    setValues(previous.values);
    setDynamicValues(previous.dynamicValues);
    setLocationLabels(previous.locationLabels);
    setLocationSelection(previous.locationSelection);
    setClearRequested(previous.clearRequested);
    setLocationVersion((version) => version + 1);
    setDynamicError('');
    setMoreOpen(false);
  };
  const set = (key: keyof typeof values, value: string | boolean | string[]) => setValues((current) => ({ ...current, [key]: value }));
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const search = values.search.trim();
    lastSubmittedSearch.current = search;
    onApplyRef.current({ search: search || undefined });
  };
  const buildFilters = (current: typeof values): CatalogueQueryChanges => ({
    search: current.search.trim() || undefined,
    minPrice: current.minPrice === '' ? undefined : Number(current.minPrice),
    maxPrice: current.maxPrice === '' ? undefined : Number(current.maxPrice),
    propertyType: current.propertyType || undefined,
    projectType: current.projectType || undefined,
    bedrooms: current.bedrooms === '' ? undefined : Number(current.bedrooms),
    exactFullBathrooms: current.bathrooms === '' ? undefined : Number(current.bathrooms),
    buildStage: current.buildStage.length ? current.buildStage : undefined,
    status: current.status as PropertyFilters['status'] || undefined,
    sort: current.sort as PropertyFilters['sort'],
    priceBand: current.priceBand || undefined,
    includeUnpriced: current.includeUnpriced,
    withPhotosOnly: current.withPhotosOnly,
    includeUnderOffer: current.includeUnderOffer,
    includeSold: current.includeSold,
    platformVerifiedTitleOnly: current.platformVerifiedTitleOnly || undefined,
    platformVerifiedListingOnly: current.platformVerifiedListingOnly || undefined,
    has3dTour: current.has3dTour || undefined,
    hasFloorPlan: current.hasFloorPlan || undefined,
    openHouse: current.openHouse || undefined,
    reducedSinceListing: current.reducedSinceListing || undefined,
    negotiable: current.negotiable || undefined,
    serviceCharge: current.serviceCharge || undefined,
    paymentOptions: current.paymentOptions.length ? current.paymentOptions : undefined,
    instalmentDuration: current.instalmentDuration || undefined,
    initialDepositCap: current.initialDepositCap || undefined,
    escrowAvailable: current.escrowAvailable || undefined,
    readyToMoveIn: current.readyToMoveIn || undefined,
    furnishing: current.furnishing || undefined,
    servicedStatus: current.servicedStatus || undefined,
    parkingSpaces: current.parkingSpaces === '' ? undefined : Number(current.parkingSpaces),
    occupancy: current.occupancy || undefined,
    publishedWithin: current.publishedWithin || undefined,
    videoTour: current.videoTour || undefined,
    hasDroneFlyThrough: current.hasDroneFlyThrough || undefined,
    openHouseThisWeekend: current.openHouseThisWeekend || undefined,
    privateShowingsByAppointment: current.privateShowingsByAppointment || undefined,
    hasShowHome: current.hasShowHome || undefined,
    distressSaleOnly: current.distressSaleOnly || undefined,
    allBedroomsEnSuite: current.allBedroomsEnSuite === '' ? undefined : current.allBedroomsEnSuite === 'true',
    minInternalFloorArea: current.minInternalFloorArea === '' ? undefined : Number(current.minInternalFloorArea),
    maxInternalFloorArea: current.maxInternalFloorArea === '' ? undefined : Number(current.maxInternalFloorArea),
    minBedrooms: current.minBedrooms === '' ? undefined : Number(current.minBedrooms),
    maxBedrooms: current.maxBedrooms === '' ? undefined : Number(current.maxBedrooms),
    minFullBathrooms: current.minFullBathrooms === '' ? undefined : Number(current.minFullBathrooms),
    maxFullBathrooms: current.maxFullBathrooms === '' ? undefined : Number(current.maxFullBathrooms),
    exactBedrooms: current.exactBedrooms || undefined,
    internalFloorArea: current.internalFloorArea === '' ? undefined : Number(current.internalFloorArea),
    unitFootprint: current.unitFootprint === '' ? undefined : Number(current.unitFootprint),
    plotSize: current.plotSize === '' ? undefined : Number(current.plotSize),
    powderRooms: current.powderRooms === '' ? undefined : Number(current.powderRooms),
    minPowderRooms: current.minPowderRooms === '' ? undefined : Number(current.minPowderRooms),
    maxPowderRooms: current.maxPowderRooms === '' ? undefined : Number(current.maxPowderRooms),
    minBuiltUpArea: current.minBuiltUpArea === '' ? undefined : Number(current.minBuiltUpArea),
    maxBuiltUpArea: current.maxBuiltUpArea === '' ? undefined : Number(current.maxBuiltUpArea),
    minPlotArea: current.minPlotArea === '' ? undefined : Number(current.minPlotArea),
    maxPlotArea: current.maxPlotArea === '' ? undefined : Number(current.maxPlotArea),
    numberOfFloors: current.numberOfFloors || undefined,
    handoverFrom: current.handoverFrom || undefined,
    handoverBy: current.handoverBy || undefined,
    state: locationSelection.state?.id,
    lga: locationSelection.lga?.id,
    area: locationSelection.area?.id,
    gatedEstate: current.gatedEstate === '' ? undefined : current.gatedEstate === 'true',
    estateName: locationSelection.estate?.id || undefined,
    reference: current.exactReference.trim() || undefined,
    advertiserType: current.advertiserType || undefined,
    fromAccountsIFollow: current.fromAccountsIFollow || undefined,
    commuteFrom: current.commuteFrom.trim() || undefined,
    commuteMinutes: current.commuteFrom.trim() ? current.commuteMinutes || undefined : undefined,
    nearbyLat: current.nearbyLat === '' ? undefined : Number(current.nearbyLat),
    nearbyLng: current.nearbyLng === '' ? undefined : Number(current.nearbyLng),
    nearbyRadiusKm: current.nearbyLat !== '' && current.nearbyLng !== '' && current.nearbyRadiusKm !== '' ? Number(current.nearbyRadiusKm) : undefined,
  });
  const changedFilters = (current: typeof values): CatalogueQueryChanges => {
    const built = buildFilters(current);
    const changes = Object.fromEntries(
      (Object.keys(current) as Array<keyof typeof values>)
        .filter((key) => JSON.stringify(current[key]) !== JSON.stringify(startingValues.current[key]))
        .map((key) => [key === 'bathrooms' ? 'exactFullBathrooms' : key === 'exactReference' ? 'reference' : key, key === 'bathrooms' ? built.exactFullBathrooms : key === 'exactReference' ? built.reference : built[key]]),
    ) as CatalogueQueryChanges;
    for (const control of dynamicControls) {
      const nextValue = dynamicValue(control);
      const oldValue = canonicalSearchValueFromUrl(control, initialQuery ?? new URLSearchParams());
      if (JSON.stringify(nextValue) !== JSON.stringify(oldValue)) Object.assign(changes, canonicalSearchQueryValue(control, nextValue));
    }
    return changes;
  };
  const commuteIsValid = (current: typeof values) => {
    if (!current.commuteFrom.trim()) return current.commuteMinutes === '';
    const match = /^(-?(?:\d+(?:\.\d+)?)),\s*(-?(?:\d+(?:\.\d+)?))$/.exec(current.commuteFrom.trim());
    if (!match || !['15', '30', '45', '60'].includes(current.commuteMinutes)) return false;
    const lng = Number(match[1]); const lat = Number(match[2]);
    return Number.isFinite(lng) && lng >= -180 && lng <= 180 && Number.isFinite(lat) && lat >= -90 && lat <= 90;
  };
  const nearbyIsValid = (current: typeof values) =>
    ![current.nearbyLat, current.nearbyLng, current.nearbyRadiusKm].some(Boolean) ||
    (current.nearbyLat !== '' && current.nearbyLng !== '' && current.nearbyRadiusKm !== '' &&
      Number.isFinite(Number(current.nearbyLat)) && Number(current.nearbyLat) >= -90 && Number(current.nearbyLat) <= 90 &&
      Number.isFinite(Number(current.nearbyLng)) && Number(current.nearbyLng) >= -180 && Number(current.nearbyLng) <= 180 &&
      Number.isFinite(Number(current.nearbyRadiusKm)) && Number(current.nearbyRadiusKm) > 0);
  const invalidCommute = !commuteIsValid(values);
  const invalidNearby = !nearbyIsValid(values);
  const dynamicValuesAreValid = () => {
    for (const control of dynamicControls) {
      const value = dynamicValue(control);
      if (control.kind === 'numeric') {
        const [minimum = '', maximum = ''] = Array.isArray(value) ? value : [value, ''];
        const min = minimum === '' ? null : Number(minimum);
        const max = maximum === '' ? null : Number(maximum);
        if ((min !== null && (!Number.isFinite(min) || (typeof control.field.minimum === 'number' && min < control.field.minimum) || (typeof control.field.maximum === 'number' && min > control.field.maximum))) ||
            (max !== null && (!Number.isFinite(max) || (typeof control.field.minimum === 'number' && max < control.field.minimum) || (typeof control.field.maximum === 'number' && max > control.field.maximum))) ||
            (min !== null && max !== null && min > max)) return false;
      } else if (control.kind === 'enum' && !Array.isArray(value) && value !== '' && !control.options.includes(value)) return false;
      else if (control.kind === 'multi_enum' && Array.isArray(value) && value.some((item) => !control.options.includes(item))) return false;
      else if (control.kind === 'boolean' && !Array.isArray(value) && value !== '' && value !== 'true' && value !== 'false') return false;
    }
    return true;
  };
  const apply = (current: typeof values) => {
    if (!commuteIsValid(current) || !nearbyIsValid(current)) return;
    if (!['available', 'all', 'under_offer', 'sold'].includes(current.status)) {
      setDynamicError('Choose a supported availability scope before applying filters.');
      return;
    }
    if (current.advertiserType && !advertiserOptions.some((option) => option.value === current.advertiserType)) {
      setDynamicError('Choose an advertiser from the available options before applying filters.');
      return;
    }
    if (Object.entries(locationLabels).some(([level, label]) => Boolean(label?.trim()) && !locationSelection[level as LocationSuggestionLevel])) {
      setDynamicError('Choose each entered location from current suggestions. A typed name is not a valid location ID.');
      return;
    }
    if (!clearRequested && Object.entries({ state: initialQuery?.get('state'), lga: initialQuery?.get('lga'), area: initialQuery?.get('area') }).some(([level, id]) => Boolean(id) && !locationSelection[level as LocationSuggestionLevel])) {
      setDynamicError('A saved location filter has not been confirmed against the active directory. Select it again before applying filters.');
      return;
    }
    if (!dynamicValuesAreValid()) { setDynamicError('Check the selected filters and number ranges.'); return; }
    setDynamicError('');
    lastSubmittedSearch.current = current.search.trim();
    onApply(changedFilters(current), clearRequested);
    setClearRequested(false);
    return true;
  };
  const clear = (commit = true) => {
    setLocationVersion((version) => version + 1);
    setClearRequested(!commit);
    setDynamicValues(Object.fromEntries(dynamicControls.map((control) => [control.field.key, control.kind === 'numeric' ? ['', ''] : control.kind === 'multi_enum' ? [] : ''])));
    setDynamicError('');
    setLocationSelection({});
    setLocationLabels({});
    setValues({ search: '', minPrice: '', maxPrice: '', propertyType: '', projectType: '', bedrooms: '', bathrooms: '', buildStage: [], status: 'available', sort: 'recommended', priceBand: '', includeUnpriced: true, withPhotosOnly: true, includeUnderOffer: false, includeSold: false, platformVerifiedTitleOnly: false, platformVerifiedListingOnly: false, has3dTour: false, hasFloorPlan: false, openHouse: false, reducedSinceListing: false, negotiable: false, serviceCharge: '', paymentOptions: [], instalmentDuration: '', initialDepositCap: '', escrowAvailable: false, readyToMoveIn: false, furnishing: '', servicedStatus: '', parkingSpaces: '', occupancy: '', publishedWithin: '', videoTour: '', hasDroneFlyThrough: false, openHouseThisWeekend: false, privateShowingsByAppointment: false, hasShowHome: false, distressSaleOnly: false, allBedroomsEnSuite: '', minInternalFloorArea: '', maxInternalFloorArea: '', minBedrooms: '', maxBedrooms: '', minFullBathrooms: '', maxFullBathrooms: '', exactBedrooms: '', internalFloorArea: '', unitFootprint: '', plotSize: '', powderRooms: '', minPowderRooms: '', maxPowderRooms: '', minBuiltUpArea: '', maxBuiltUpArea: '', minPlotArea: '', maxPlotArea: '', numberOfFloors: '', handoverFrom: '', handoverBy: '', state: '', lga: '', area: '', gatedEstate: '', estateName: '', exactReference: '', advertiserType: '', fromAccountsIFollow: false, commuteFrom: '', commuteMinutes: '', nearbyLat: '', nearbyLng: '', nearbyRadiusKm: '' });
    lastSubmittedSearch.current = '';
    if (commit) onApply({ queryVersion: 'canonical-v1', sort: 'recommended', status: 'available', includeUnpriced: true, withPhotosOnly: true, includeUnderOffer: false, includeSold: false }, true);
  };
  const selectClass = 'rounded-lg border border-outline-variant/30 bg-surface-container-lowest px-4 py-2.5 text-sm font-bold text-on-surface outline-none focus:ring-2 focus:ring-primary/20';
  const fieldClass = 'w-full rounded-lg bg-surface-container-low px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/20';
  const renderDynamicControls = (group: DynamicFilterGroup) => dynamicControls
    .filter((control) => dynamicFilterGroup(control) === group)
    .map((control) => {
      const value = dynamicValue(control);
      if (control.kind === 'numeric') {
      const range = Array.isArray(value) ? value : [value, ''];
      return <fieldset key={control.field.key} className="space-y-1 text-xs font-bold text-secondary"><legend>{control.label}{control.field.unit ? ` (${control.field.unit})` : ''}</legend><div className="grid grid-cols-2 gap-2"><input aria-label={`Minimum ${control.label}`} type="number" step={control.field.dataType === 'integer' ? 1 : 'any'} min={typeof control.field.minimum === 'number' ? control.field.minimum : undefined} max={typeof control.field.maximum === 'number' ? control.field.maximum : undefined} value={range[0] ?? ''} onChange={(event) => setDynamicValue(control, [event.target.value, range[1] ?? ''])} className={fieldClass} placeholder="Min" /><input aria-label={`Maximum ${control.label}`} type="number" step={control.field.dataType === 'integer' ? 1 : 'any'} min={typeof control.field.minimum === 'number' ? control.field.minimum : undefined} max={typeof control.field.maximum === 'number' ? control.field.maximum : undefined} value={range[1] ?? ''} onChange={(event) => setDynamicValue(control, [range[0] ?? '', event.target.value])} className={fieldClass} placeholder="Max" /></div></fieldset>;
      }
      if (control.kind === 'multi_enum') {
      const selected = Array.isArray(value) ? value : [];
      const groups = groupedFieldVocabularyOptions(dictionary, control.field);
      return <fieldset key={control.field.key} className="space-y-3 text-xs font-bold text-secondary"><legend>{control.label}</legend>{selected.filter((item) => !control.options.includes(item)).map((item) => <p key={`stale-${item}`} role="status" className="text-amber-800">Previously selected value unavailable: {item}</p>)}{groups.length ? groups.map((group) => <fieldset key={group.label} className="rounded-lg border border-outline-variant/20 p-3"><legend className="px-1">{group.label}</legend>{group.values.map((option) => <label key={option.value} className="flex items-center gap-2 font-medium"><input type="checkbox" checked={selected.includes(option.value)} onChange={(event) => setDynamicValue(control, event.target.checked ? [...selected, option.value] : selected.filter((item) => item !== option.value))} />{option.label}{option.priority ? <span className="text-[10px] text-secondary">Priority</span> : null}</label>)}</fieldset>) : control.options.map((option) => <label key={option} className="flex items-center gap-2 font-medium"><input type="checkbox" checked={selected.includes(option)} onChange={(event) => setDynamicValue(control, event.target.checked ? [...selected, option] : selected.filter((item) => item !== option))} />{control.optionLabels[option] ?? option}</label>)}</fieldset>;
      }
      const selected = Array.isArray(value) ? value[0] ?? '' : value;
      const groups = control.kind === 'enum' && /milestone/i.test(control.field.key) ? groupedFieldVocabularyOptions(dictionary, control.field) : [];
      return <label key={control.field.key} className="space-y-1 text-xs font-bold text-secondary">{control.label}<select aria-label={control.label} value={selected} onChange={(event) => setDynamicValue(control, event.target.value)} className={fieldClass}>{control.kind === 'boolean' ? <><option value="">Any</option><option value="true">Yes</option><option value="false">No</option></> : <><option value="">Any</option>{selected && !control.options.includes(selected) ? <option value={selected}>Unavailable option: {selected}</option> : null}{groups.length ? groups.map((group) => <optgroup key={group.label} label={group.label}>{group.values.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>) : control.options.map((option) => <option key={option} value={option}>{control.optionLabels[option] ?? option}</option>)}</>}</select></label>;
    });
  const activeCount = catalogueFilterChips(initialQuery).length;
  const closeOtherQuickFilters = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const selected = target.closest('summary')?.parentElement;
    if (!selected?.classList.contains('catalogue-quick')) return;
    event.currentTarget.querySelectorAll<HTMLDetailsElement>('details.catalogue-quick[open]').forEach((details) => {
      if (details !== selected) details.open = false;
    });
  };
  return <div className="catalogue-filter-bar border-b border-outline-variant/20 bg-surface-container-lowest px-4 py-3 sm:px-6">
    <div className="flex flex-wrap items-center gap-2" onClickCapture={closeOtherQuickFilters}>
      <form role="search" aria-label={`Search ${entityLabel}`} onSubmit={submitSearch} className="catalogue-quick min-w-0 flex-1">
        <label className="catalogue-quick-search flex items-center gap-2"><span aria-hidden="true" className="material-symbols-outlined text-lg">location_on</span><input type="search" aria-label={`Search ${entityLabel}`} value={values.search} onChange={(event) => set('search', event.target.value)} placeholder={`Search ${entityLabel === 'projects' ? 'Projects' : 'Properties'}...`} className="min-w-0 flex-1 bg-transparent text-sm font-bold text-on-surface outline-none placeholder:text-on-surface" /></label>
      </form>
      <select aria-label={entityLabel === 'projects' ? 'Unit property type' : 'Property type'} value={values.propertyType} onChange={(event) => { const next = { ...values, propertyType: event.target.value }; setValues(next); apply(next); }} className={`${selectClass} catalogue-desktop-control`} disabled={!dictionary}>
        <option value="">{entityLabel === 'projects' ? 'Any unit type' : 'Any property type'}</option>
        {values.propertyType && !dictionaryPropertyTypes.some((option) => option.value === values.propertyType) ? <option value={values.propertyType}>Unavailable option: {values.propertyType}</option> : null}
        {dictionaryPropertyTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      {entityLabel === 'projects' ? <select aria-label="Project type" value={values.projectType} onChange={(event) => { const next = { ...values, projectType: event.target.value }; setValues(next); apply(next); }} className={`${selectClass} catalogue-desktop-control`} disabled={!dictionary}><option value="">All project types</option>{values.projectType && !dictionaryProjectTypes.some((option) => option.value === values.projectType) ? <option value={values.projectType}>Unavailable option: {values.projectType}</option> : null}{dictionaryProjectTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : null}
      <details name="catalogue-quick-filters" className="catalogue-quick catalogue-desktop-control"><summary>Price ▾</summary><div className="catalogue-popover space-y-3"><p className="font-bold">Price range (₦)</p><div className="grid grid-cols-2 gap-2"><input aria-label="Quick minimum price" type="number" min="0" placeholder="Minimum" value={values.minPrice} onChange={(e) => set('minPrice', e.target.value)} className={fieldClass}/><input aria-label="Quick maximum price" type="number" min="0" placeholder="Maximum" value={values.maxPrice} onChange={(e) => set('maxPrice', e.target.value)} className={fieldClass}/></div><Button onClick={(event) => { if (apply(values)) event.currentTarget.closest('details')?.removeAttribute('open'); }}>Apply price</Button></div></details>
      <details name="catalogue-quick-filters" className="catalogue-quick catalogue-desktop-control"><summary>Beds &amp; Baths ▾</summary><div className="catalogue-popover space-y-3"><label className="block text-sm font-bold">Minimum bedrooms<input type="number" min="0" value={values.minBedrooms} onChange={(e) => set('minBedrooms', e.target.value)} className={fieldClass}/></label><label className="block text-sm font-bold">Minimum full bathrooms<input type="number" min="0" value={values.minFullBathrooms} onChange={(e) => set('minFullBathrooms', e.target.value)} className={fieldClass}/></label><Button onClick={(event) => { if (apply(values)) event.currentTarget.closest('details')?.removeAttribute('open'); }}>Apply rooms</Button></div></details>
      <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-on-primary" onClick={openFilters} aria-expanded={moreOpen}>All Filters <span className="rounded-full bg-white/20 px-2">{activeCount}</span><span className="material-symbols-outlined text-base">tune</span></button>
      {onSaveSearch ? <Button className="catalogue-desktop-control" variant="secondary" onClick={onSaveSearch}>Save Search</Button> : null}
      <button type="button" className="catalogue-desktop-control text-xs font-bold underline" onClick={() => clear()}>Clear All</button>
    </div>
    <FilterDrawer open={moreOpen} title={`Filters (${activeCount})`} onClose={closeFilters} onClear={() => clear(false)} footer={<div className="flex gap-2"><Button className="flex-1" onClick={() => { if (apply(values)) setMoreOpen(false); }}>Show {entityLabel}</Button>{onSaveSearch ? <Button variant="secondary" onClick={() => { if (apply(values)) { setMoreOpen(false); onSaveSearch(); } }}>Save Search</Button> : null}</div>}>
      <details className="filter-section" open>
        <summary>Location</summary>
        <div className="grid gap-4">
          <LocationCascadeFields key={locationVersion} initialIds={{ state: values.state || undefined, lga: values.lga || undefined, area: values.area || undefined, estate: values.estateName || undefined }} includeEstate={values.gatedEstate === 'true' || Boolean(initialQuery?.get('estateName'))} onChange={(selection, labels) => { setLocationSelection(selection); setLocationLabels(labels); setValues((current) => ({ ...current, state: selection.state?.id ?? '', lga: selection.lga?.id ?? '', area: selection.area?.id ?? '', estateName: selection.estate?.id ?? '' })); }} />
          <label className="space-y-1 text-xs font-bold text-secondary">Estate type<select aria-label="Gated estate filter" value={values.gatedEstate} onChange={(event) => { const next = event.target.value; const updated = { ...values, gatedEstate: next, ...(next === 'false' ? { estateName: '' } : {}) }; setValues(updated); if (next === 'false') { setLocationSelection((current) => { const selected = { ...current }; delete selected.estate; return selected; }); setLocationLabels((current) => { const selected = { ...current }; delete selected.estate; return selected; }); } }} className={fieldClass}><option value="">Any estate type</option><option value="true">Gated estate</option><option value="false">Not gated</option></select></label>
          <p className="text-xs text-secondary">Choose from current location suggestions. Changing a broader location clears more specific choices.</p>
        </div>
      </details>
      <details className="filter-section" open>
        <summary>Keywords, reference &amp; travel</summary>
        <div className="grid gap-3"><label className="text-sm font-bold">Keywords<input value={values.search} onChange={(e) => set('search', e.target.value)} placeholder="e.g. penthouse terrace" className={fieldClass}/></label><label className="text-sm font-bold">Listing reference<input value={values.exactReference} onChange={(e) => set('exactReference', e.target.value)} placeholder="Exact public listing reference" className={fieldClass}/></label></div>
        <div className="grid gap-4">
          <div className="space-y-2 text-xs font-bold text-secondary"><span className="block">Nearby and commute</span><div className="grid grid-cols-2 gap-2"><input aria-label="Nearby latitude" type="number" step="any" min="-90" max="90" value={values.nearbyLat} onChange={(event) => set('nearbyLat', event.target.value)} className={fieldClass} placeholder="Latitude" /><input aria-label="Nearby longitude" type="number" step="any" min="-180" max="180" value={values.nearbyLng} onChange={(event) => set('nearbyLng', event.target.value)} className={fieldClass} placeholder="Longitude" /></div><input aria-label="Nearby radius kilometres" type="number" step="any" min="0.1" value={values.nearbyRadiusKm} onChange={(event) => set('nearbyRadiusKm', event.target.value)} className={fieldClass} placeholder="Nearby radius (km)" /><input aria-label="Commute origin longitude, latitude" value={values.commuteFrom} onChange={(event) => set('commuteFrom', event.target.value)} className={fieldClass} placeholder="Commute origin: longitude,latitude" /><select aria-label="Commute minutes" value={values.commuteMinutes} onChange={(event) => set('commuteMinutes', event.target.value)} className={fieldClass}>{[['', 'Any commute time'], ['15', 'Within 15 minutes'], ['30', 'Within 30 minutes'], ['45', 'Within 45 minutes'], ['60', 'Within 60 minutes']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>{invalidCommute ? <p role="alert" className="text-error">Enter valid commute coordinates and choose 15, 30, 45 or 60 minutes.</p> : null}{invalidNearby ? <p role="alert" className="text-error">Enter a valid latitude, longitude and positive radius together.</p> : null}<p className="text-[11px] font-medium">Nearby search is temporarily unavailable. Your chosen search details have been kept.</p></div>
        </div>
      </details>
      <details className="filter-section">
        <summary>Property type</summary>
        <div className="grid gap-4">
          <select aria-label={entityLabel === 'projects' ? 'Unit property type' : 'Property type'} value={values.propertyType} onChange={(event) => { set('propertyType', event.target.value); }} className={selectClass} disabled={!dictionary}>
            <option value="">{entityLabel === 'projects' ? 'Any unit type' : 'Any property type'}</option>
            {values.propertyType && !dictionaryPropertyTypes.some((option) => option.value === values.propertyType) ? <option value={values.propertyType}>Unavailable option: {values.propertyType}</option> : null}
            {dictionaryPropertyTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          {entityLabel === 'projects' ? <select aria-label="Project type" value={values.projectType} onChange={(event) => { set('projectType', event.target.value); }} className={selectClass} disabled={!dictionary}><option value="">All project types</option>{values.projectType && !dictionaryProjectTypes.some((option) => option.value === values.projectType) ? <option value={values.projectType}>Unavailable option: {values.projectType}</option> : null}{dictionaryProjectTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : null}
        </div>
      </details>
      <details className="filter-section" open>
        <summary>Price & payment terms</summary>
        <div className="grid gap-4">
          <label className="space-y-1 text-xs font-bold text-secondary"><span>Min / Max Price (NGN basis)</span><div className="grid grid-cols-2 gap-2"><input type="number" min="0" value={values.minPrice} onChange={(event) => set('minPrice', event.target.value)} className={fieldClass} placeholder="Min ₦" /><input type="number" min="0" value={values.maxPrice} onChange={(event) => set('maxPrice', event.target.value)} className={fieldClass} placeholder="Max ₦" /></div><span className="block text-[11px] font-medium">Search prices are in Nigerian naira (₦).</span></label>
          <label className="space-y-1 text-xs font-bold text-secondary"><span>Price band</span><select value={values.priceBand} onChange={(event) => set('priceBand', event.target.value)} className={fieldClass}>{[['', 'Any price'], ['under_25m', 'Under ₦25M'], ['25m_50m', '₦25M–₦50M'], ['50m_100m', '₦50M–₦100M'], ['100m_250m', '₦100M–₦250M'], ['250m_500m', '₦250M–₦500M'], ['500m_1b', '₦500M–₦1B'], ['over_1b', 'Over ₦1B']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={values.includeUnpriced} onChange={(event) => set('includeUnpriced', event.target.checked)} />Include price on application</label>
          <div className="space-y-2 text-xs font-bold text-secondary"><span className="block">Price and payment</span>{([['reducedSinceListing', 'Price reduced'], ['negotiable', 'Negotiable']] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={values[key]} onChange={(event) => set(key, event.target.checked)} />{label}</label>)}<select aria-label="Service charge" value={values.serviceCharge} onChange={(event) => set('serviceCharge', event.target.value)} className={fieldClass}>{[['', 'Any service charge'], ['none', 'No service charge'], ['up_to_500k', 'Up to ₦500k'], ['up_to_1m', 'Up to ₦1m'], ['up_to_2.5m', 'Up to ₦2.5m'], ['up_to_5m', 'Up to ₦5m']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>{values.paymentOptions.filter((item) => !paymentOptions.some((option) => option.value === item) || (isMortgageChoice(item) && !mortgageEnabled)).map((item) => <label key={`stale-payment-${item}`} className="flex items-center gap-2 text-amber-800"><input type="checkbox" checked onChange={() => set('paymentOptions', values.paymentOptions.filter((selected) => selected !== item))} />Unavailable payment filter: {item} (remove)</label>)}{paymentOptions.filter((option) => !isMortgageChoice(option.value) && !isMortgageChoice(option.label) || mortgageEnabled).map((option) => <label key={option.value} className="flex items-center gap-2"><input type="checkbox" checked={values.paymentOptions.includes(option.value)} onChange={(event) => set('paymentOptions', event.target.checked ? [...values.paymentOptions, option.value] : values.paymentOptions.filter((item) => item !== option.value))} />{option.label}</label>)}<label className="block">Instalment duration<select aria-label="Instalment duration" value={values.instalmentDuration} onChange={(event) => set('instalmentDuration', event.target.value)} className={fieldClass}>{[['', 'No duration preference'], ['any', 'Any instalment duration'], ['6+', '6 months or more'], ['12+', '12 months or more'], ['24+', '24 months or more'], ['36+', '36 months or more']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="block">Initial deposit cap<select aria-label="Initial deposit cap" value={values.initialDepositCap} onChange={(event) => set('initialDepositCap', event.target.value)} className={fieldClass}>{[['', 'No deposit preference'], ['any', 'Any deposit'], ['10', 'Up to 10%'], ['20', 'Up to 20%'], ['30', 'Up to 30%'], ['50', 'Up to 50%']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="flex items-center gap-2"><input type="checkbox" checked={values.escrowAvailable} onChange={(event) => set('escrowAvailable', event.target.checked)} />Escrow available</label></div>
        </div>
      </details>
      <details className="filter-section">
        <summary>Rooms & sanitation</summary>
        <div className="grid gap-4">
          <label className="space-y-1 text-xs font-bold text-secondary"><span>Beds / Baths</span><div className="grid grid-cols-2 gap-2"><input type="number" min="0" value={values.bedrooms} onChange={(event) => set('bedrooms', event.target.value)} className={fieldClass} placeholder="Beds" /><input type="number" min="0" value={values.bathrooms} onChange={(event) => set('bathrooms', event.target.value)} className={fieldClass} placeholder="Baths" /></div></label>
          <div className="space-y-2 text-xs font-bold text-secondary"><span className="block">Detailed room counts</span><div className="grid grid-cols-2 gap-2"><input aria-label="Minimum bedrooms" type="number" min={0} step={1} value={values.minBedrooms} onChange={(event) => set('minBedrooms', event.target.value)} className={fieldClass} placeholder="Min beds" /><input aria-label="Maximum bedrooms" type="number" min={0} step={1} value={values.maxBedrooms} onChange={(event) => set('maxBedrooms', event.target.value)} className={fieldClass} placeholder="Max beds" /></div><label className="flex items-center gap-2"><input type="checkbox" aria-label="Six or more bedrooms" checked={values.exactBedrooms === '6+'} onChange={(event) => set('exactBedrooms', event.target.checked ? '6+' : '')} />Six or more bedrooms</label><div className="grid grid-cols-2 gap-2"><input aria-label="Minimum full bathrooms" type="number" min={0} step={1} value={values.minFullBathrooms} onChange={(event) => set('minFullBathrooms', event.target.value)} className={fieldClass} placeholder="Min full baths" /><input aria-label="Maximum full bathrooms" type="number" min={0} step={1} value={values.maxFullBathrooms} onChange={(event) => set('maxFullBathrooms', event.target.value)} className={fieldClass} placeholder="Max full baths" /></div><div className="grid grid-cols-2 gap-2"><input aria-label="Minimum powder rooms" type="number" min={0} step={1} value={values.minPowderRooms} onChange={(event) => set('minPowderRooms', event.target.value)} className={fieldClass} placeholder="Min powder rooms" /><input aria-label="Maximum powder rooms" type="number" min={0} step={1} value={values.maxPowderRooms} onChange={(event) => set('maxPowderRooms', event.target.value)} className={fieldClass} placeholder="Max powder rooms" /></div><input aria-label="Exact powder rooms" type="number" min={0} step={1} value={values.powderRooms} onChange={(event) => set('powderRooms', event.target.value)} className={fieldClass} placeholder="Exact powder rooms" /></div>
          <select aria-label="All bedrooms en suite" value={values.allBedroomsEnSuite} onChange={(event) => set('allBedroomsEnSuite', event.target.value)} className={fieldClass}>{[['', 'Any en-suite status'], ['true', 'All bedrooms en suite'], ['false', 'Not all bedrooms en suite']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          {renderDynamicControls('rooms')}
        </div>
      </details>
      <details className="filter-section">
        <summary>Size & plot area</summary>
        <div className="grid gap-4">
          <div className="space-y-2 text-xs font-bold text-secondary"><input aria-label="Exact internal floor area square metres" type="number" min={0} step="any" value={values.internalFloorArea} onChange={(event) => set('internalFloorArea', event.target.value)} className={fieldClass} placeholder="Exact internal floor area m²" /><div className="grid grid-cols-2 gap-2"><input aria-label="Minimum internal floor area square metres" type="number" min={0} step="any" value={values.minInternalFloorArea} onChange={(event) => set('minInternalFloorArea', event.target.value)} className={fieldClass} placeholder="Min internal m²" /><input aria-label="Maximum internal floor area square metres" type="number" min={0} step="any" value={values.maxInternalFloorArea} onChange={(event) => set('maxInternalFloorArea', event.target.value)} className={fieldClass} placeholder="Max internal m²" /></div><input aria-label="Exact unit footprint square metres" type="number" min={0} step="any" value={values.unitFootprint} onChange={(event) => set('unitFootprint', event.target.value)} className={fieldClass} placeholder="Exact unit footprint m²" /><div className="grid grid-cols-2 gap-2"><input aria-label="Minimum built-up area square metres" type="number" min={0} step="any" value={values.minBuiltUpArea} onChange={(event) => set('minBuiltUpArea', event.target.value)} className={fieldClass} placeholder="Min built-up m²" /><input aria-label="Maximum built-up area square metres" type="number" min={0} step="any" value={values.maxBuiltUpArea} onChange={(event) => set('maxBuiltUpArea', event.target.value)} className={fieldClass} placeholder="Max built-up m²" /></div><input aria-label="Exact plot area square metres" type="number" min={0} step="any" value={values.plotSize} onChange={(event) => set('plotSize', event.target.value)} className={fieldClass} placeholder="Exact plot m²" /><div className="grid grid-cols-2 gap-2"><input aria-label="Minimum plot area square metres" type="number" min={0} step="any" value={values.minPlotArea} onChange={(event) => set('minPlotArea', event.target.value)} className={fieldClass} placeholder="Min plot m²" /><input aria-label="Maximum plot area square metres" type="number" min={0} step="any" value={values.maxPlotArea} onChange={(event) => set('maxPlotArea', event.target.value)} className={fieldClass} placeholder="Max plot m²" /></div><select aria-label="Number of floors" value={values.numberOfFloors} onChange={(event) => set('numberOfFloors', event.target.value)} className={fieldClass}>{[['', 'Any number of floors'], ['2', '2 floors'], ['3', '3 floors'], ['4+', '4 or more floors']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          {renderDynamicControls('size')}
        </div>
      </details>
      <details className="filter-section">
        <summary>Build stage & delivery</summary>
        <div className="grid gap-4">
          <fieldset className="space-y-1 text-xs font-bold text-secondary"><legend>Build stage</legend>{values.buildStage.filter((stage) => !buildStageOptions.some((option) => option.value === stage)).map((stage) => <p key={`stale:${stage}`} role="status" className="font-medium text-amber-800">Unavailable option: {stage}</p>)}{buildStageOptions.map((stage) => <label key={stage.value} className="flex items-center gap-2 font-medium"><input type="checkbox" checked={values.buildStage.includes(stage.value)} onChange={(event) => set('buildStage', event.target.checked ? [...values.buildStage, stage.value] : values.buildStage.filter((item) => item !== stage.value))} />{stage.label}</label>)}</fieldset>
          <div className="space-y-2 text-xs font-bold text-secondary"><span className="block">Handover window</span><div className="grid grid-cols-2 gap-2"><input aria-label="Handover from month" type="month" value={values.handoverFrom} onChange={(event) => set('handoverFrom', event.target.value)} className={fieldClass} /><input aria-label="Handover by month" type="month" value={values.handoverBy} onChange={(event) => set('handoverBy', event.target.value)} className={fieldClass} /></div></div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={values.readyToMoveIn} onChange={(event) => set('readyToMoveIn', event.target.checked)} />Ready to move in</label>
          {renderDynamicControls('build')}
        </div>
      </details>
      <details className="filter-section">
        <summary>Condition & services</summary>
        <div className="grid gap-4">
          <div className="space-y-2 text-xs font-bold text-secondary"><span className="block">Home and building</span><select aria-label="Furnishing" value={values.furnishing} onChange={(event) => set('furnishing', event.target.value)} className={fieldClass} disabled={!dictionary}><option value="">Any furnishing</option>{values.furnishing && !furnishingOptions.some((option) => option.value === values.furnishing) ? <option value={values.furnishing}>Unavailable option: {values.furnishing}</option> : null}{furnishingOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><select aria-label="Serviced status" value={values.servicedStatus} onChange={(event) => set('servicedStatus', event.target.value)} className={fieldClass} disabled={!dictionary}><option value="">Any servicing</option>{values.servicedStatus && !servicedOptions.some((option) => option.value === values.servicedStatus) ? <option value={values.servicedStatus}>Unavailable option: {values.servicedStatus}</option> : null}{servicedOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><input aria-label="Minimum parking spaces" type="number" min={0} step={1} value={values.parkingSpaces} onChange={(event) => set('parkingSpaces', event.target.value)} className={fieldClass} placeholder="Parking spaces" /></div>
          <label className="space-y-1 text-xs font-bold text-secondary">Occupancy<select aria-label="Occupancy" value={values.occupancy} onChange={(event) => set('occupancy', event.target.value)} className={fieldClass} disabled={!dictionary}><option value="">Any occupancy</option>{values.occupancy && !occupancyOptions.some((option) => option.value === values.occupancy) ? <option value={values.occupancy}>Unavailable option: {values.occupancy}</option> : null}{occupancyOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          {renderDynamicControls('condition')}
        </div>
      </details>
      <details className="filter-section">
        <summary>Features & amenities</summary>
        <div className="grid gap-4">
          {renderDynamicControls('features')}
        </div>
      </details>
      <details className="filter-section">
        <summary>Title & legal documents</summary>
        <div className="grid gap-4">
          <label className="flex items-center gap-2 text-xs font-bold text-secondary"><input type="checkbox" checked={values.platformVerifiedTitleOnly} onChange={(event) => set('platformVerifiedTitleOnly', event.target.checked)} />Platform-verified title</label>
          {renderDynamicControls('title')}
        </div>
      </details>
      <details className="filter-section">
        <summary>Trust & verification</summary>
        <div className="grid gap-4">
          <label className="flex items-center gap-2 text-xs font-bold text-secondary"><input type="checkbox" checked={values.platformVerifiedListingOnly} onChange={(event) => set('platformVerifiedListingOnly', event.target.checked)} />Platform-verified listing</label>
          {renderDynamicControls('trust')}
        </div>
      </details>
      <details className="filter-section">
        <summary>Media quality & tours</summary>
        <div className="grid gap-4">
          <label className="flex items-center gap-2"><input type="checkbox" checked={values.withPhotosOnly} onChange={(event) => set('withPhotosOnly', event.target.checked)} />Photos only</label>
          <div className="space-y-2 text-xs font-bold text-secondary"><span className="block">Media</span><label className="flex items-center gap-2 text-xs font-bold text-secondary"><input type="checkbox" checked={values.has3dTour} onChange={(event) => set('has3dTour', event.target.checked)} />3D tour</label><label className="flex items-center gap-2 text-xs font-bold text-secondary"><input type="checkbox" checked={values.hasFloorPlan} onChange={(event) => set('hasFloorPlan', event.target.checked)} />Floor plan</label><label className="flex items-center gap-2 text-xs font-bold text-secondary"><input type="checkbox" checked={values.openHouse} onChange={(event) => set('openHouse', event.target.checked)} />Open house</label></div>
          <fieldset className="space-y-2 text-xs font-bold text-secondary"><legend>Tour and viewing options</legend>{['live', 'recorded'].map((kind) => { const selectedTours = values.videoTour ? values.videoTour.split(',').filter(Boolean) : []; return <label key={kind} className="flex items-center gap-2"><input type="checkbox" checked={selectedTours.includes(kind)} onChange={(event) => { const next = event.target.checked ? [...selectedTours, kind] : selectedTours.filter((item) => item !== kind); set('videoTour', ['live', 'recorded'].filter((item) => next.includes(item)).join(',')); }} />{kind === 'live' ? 'Live video tour' : 'Recorded video tour'}</label>; })}{values.videoTour.split(',').filter((item) => item && !['live', 'recorded'].includes(item)).map((item) => <p key={item} role="status" className="font-medium text-amber-800">Unavailable video-tour option: {item}</p>)}{([['hasDroneFlyThrough', 'Drone fly-through'], ['openHouseThisWeekend', 'Open house this weekend'], ['privateShowingsByAppointment', 'Private showings'], ['hasShowHome', 'Show home']] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={values[key]} onChange={(event) => set(key, event.target.checked)} />{label}</label>)}</fieldset>
          {renderDynamicControls('media')}
        </div>
      </details>
      <details className="filter-section">
        <summary>Provenance & status</summary>
        <div className="grid gap-4">
          <fieldset className="space-y-2 text-xs font-bold text-secondary"><legend>Availability</legend><select aria-label="Availability scope" value={values.status} onChange={(event) => set('status', event.target.value)} className={fieldClass}><option value="available">Available only</option><option value="all">Available and selected statuses</option><option value="under_offer">Under Offer only</option><option value="sold">Sold only</option></select><label className={`flex items-center gap-2 ${values.status === 'under_offer' || values.status === 'sold' ? 'opacity-60' : ''}`}><input type="checkbox" checked={values.includeUnderOffer} disabled={values.status === 'under_offer' || values.status === 'sold'} onChange={(event) => set('includeUnderOffer', event.target.checked)} />Include Under Offer</label><label className={`flex items-center gap-2 ${values.status === 'under_offer' || values.status === 'sold' ? 'opacity-60' : ''}`}><input type="checkbox" checked={values.includeSold} disabled={values.status === 'under_offer' || values.status === 'sold'} onChange={(event) => set('includeSold', event.target.checked)} />Include Sold</label><p className="text-[11px] font-medium">Under Offer and Sold listings are excluded unless selected here or as their own scope.</p></fieldset>
          <label className="space-y-1 text-xs font-bold text-secondary">Added to site<select aria-label="Published within" value={values.publishedWithin} onChange={(event) => set('publishedWithin', event.target.value)} className={fieldClass}>{[['', 'Any age'], ['24h', 'Last 24 hours'], ['3d', 'Last 3 days'], ['7d', 'Last 7 days'], ['14d', 'Last 14 days'], ['30d', 'Last 30 days']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="flex items-center gap-2 text-xs font-bold text-secondary"><input type="checkbox" checked={values.distressSaleOnly} onChange={(event) => set('distressSaleOnly', event.target.checked)} />Independently reviewed distress sale</label>
          <div className="space-y-2 text-xs font-bold text-secondary"><span className="block">Reference and audience</span><input aria-label="Exact public reference" value={values.exactReference} onChange={(event) => set('exactReference', event.target.value)} className={fieldClass} placeholder="Exact public listing reference" /><select aria-label="Listed by" value={values.advertiserType} onChange={(event) => set('advertiserType', event.target.value)} className={fieldClass} disabled={!dictionary || !advertiserOptions.length}><option value="">Any advertiser</option>{values.advertiserType && !advertiserOptions.some((option) => option.value === values.advertiserType) ? <option value={values.advertiserType}>This option is no longer available</option> : null}{advertiserOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>{dictionary && !advertiserOptions.length ? <span role="status" className="block text-[11px] font-medium">Advertiser filters are not available right now.</span> : null}<label className={`flex items-center gap-2 ${!activeProfile ? 'opacity-60' : ''}`}><input type="checkbox" checked={values.fromAccountsIFollow} disabled={!activeProfile} onChange={(event) => set('fromAccountsIFollow', event.target.checked)} />From accounts I follow</label><span className="block text-[11px] font-medium">{activeProfile ? `Search follows for ${activeProfile.name}.` : 'Sign in and select an active profile to use this filter.'}</span></div>
          {renderDynamicControls('provenance')}
        </div>
      </details>
      {dynamicError ? <p role="alert" className="text-xs text-error">{dynamicError}</p> : null}
      {dictionaryError ? <p role="status" className="text-xs text-amber-800">Additional property filters are unavailable right now. <button type="button" className="font-bold underline" onClick={refreshDictionary}>Try again</button></p> : null}
    </FilterDrawer>
  </div>;
};

export default PropertyFiltersPanel;

export function CatalogueSort({ value, onChange }: { value: string; onChange: (value: NonNullable<PropertyFilters['sort']>) => void }) {
  return <label className="flex items-center gap-2 text-sm font-semibold">Sort:<select aria-label="Sort results" value={value} onChange={(event) => onChange(event.target.value as NonNullable<PropertyFilters['sort']>)} className="min-h-11 max-w-48 rounded-lg border border-outline-variant/30 bg-surface-container-lowest px-3 py-2">{sorts.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>;
}
