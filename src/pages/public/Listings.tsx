import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import PublicLayout from "../../components/layout/PublicLayout";
import PropertyCard from "../../components/property/PropertyCard";
import MatchingProjectSummary from '../../components/project/MatchingProjectSummary';
import ActiveCatalogueFilters from "../../components/property/ActiveCatalogueFilters";
import CatalogueResultInsights from '../../components/property/CatalogueResultInsights';
import PropertyFiltersPanel, { CatalogueSort } from "../../components/property/PropertyFiltersPanel";
import PropertyMap from "../../components/property/map/PropertyMap";
import MapSearchToggle from "../../components/property/map/MapSearchToggle";
import ErrorState from "../../components/ui/ErrorState";
import LoadingState from "../../components/ui/LoadingState";
import FilterDrawer from "../../components/ui/FilterDrawer";
import { useAuth } from "../../contexts/AuthContext";
import { useProperties as usePropertyCatalog } from "../../hooks/useProperties";
import { personalisationService } from "../../services/personalisationService";
import { propertyService } from "../../services/propertyService";
import type { CanonicalMapMarker } from '../../types/canonicalMap';
import { canonicalMapMarkers } from '../../utils/canonicalMapMarkers';
import { adoptCanonicalQuery, catalogueFilterFormKey, cataloguePageFromQuery, catalogueQueryForDisplay, hasFeaturedFilterIgnoredNotice, readCatalogueQuery, sameCanonicalCriteria, visibleCatalogueNotices, writeCatalogueQuery, withoutUnsupportedCatalogueFilters } from "../../utils/catalogueQuery";
import { removeCatalogueFilterChip } from '../../utils/catalogueFilterChips';
import { savedSearchFiltersFromUrl, savedSearchFiltersToUrl } from '../../utils/savedSearchQuery';
import type { SavedSearch } from '../../types';
import type { SavedSearchAlerts } from '../../types';
import SavedSearchAlertsFields, { defaultSavedSearchAlerts } from '../../components/property/SavedSearchAlertsFields';
import FxDisplayControl from '../../components/property/FxDisplayControl';
import { ApiRequestError } from '../../lib/axios';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import { writeCatalogueMapViewport } from '../../utils/catalogueMapViewport';
import { useBuyerCatalogueSearchParams } from '../../hooks/useBuyerCatalogueSearchParams';
import { useFxDisplay } from '../../contexts/FxDisplayContext';
import { formatCompactCurrencyAmount, getPricePresentation } from '../../utils/fxDisplay';
import {
  propertyPublicReference,
  propertyRouteReference,
  type Property,
} from "../../types";

const LIMIT = 10;
const formatRange = (page: number, total: number) =>
  total === 0
    ? "0 properties"
    : `${(page - 1) * LIMIT + 1}–${Math.min(page * LIMIT, total)} of ${total}`;
const mapNoticeText = (notice: unknown): string => {
  if (typeof notice === 'string') return notice;
  if (!notice || typeof notice !== 'object') return '';
  const item = notice as Record<string, unknown>;
  return [item.message, item.code].filter((value): value is string => typeof value === 'string').join(' · ');
};

const Listings = () => {
  const navigate = useNavigate();
  const { displayCurrency, officialRate } = useFxDisplay();
  const location = useLocation();
  const [searchParams, setSearchParams] = useBuyerCatalogueSearchParams();
  const searchParamsRef = useRef(searchParams);
  const displaySearchParams = useMemo(() => catalogueQueryForDisplay(searchParams), [searchParams]);
  const { user, activeProfile } = useAuth();
  const savedSearchProfileId = useRef(activeProfile?.id ?? null);
  const initialSavedSearchEdit = (location.state as { savedSearchEdit?: { id?: string; name?: string; revision?: number; alerts?: SavedSearchAlerts } } | null)?.savedSearchEdit;
  const [savedSearchEdit, setSavedSearchEdit] = useState(initialSavedSearchEdit?.id && Number.isInteger(initialSavedSearchEdit.revision)
    ? { id: initialSavedSearchEdit.id, name: initialSavedSearchEdit.name ?? '', revision: initialSavedSearchEdit.revision as number }
    : null);
  const [savedSearchConflict, setSavedSearchConflict] = useState<SavedSearch | null>(null);
  const [reviewedLatestSavedSearch, setReviewedLatestSavedSearch] = useState(false);
  const [savedSearchError, setSavedSearchError] = useState('');
  const [initialFilters] = useState(() => new URLSearchParams(searchParams));
  const [initialPage] = useState(() => cataloguePageFromQuery(searchParams));
  const appliedQueryKey = useRef(searchParams.toString());
  useEffect(() => { searchParamsRef.current = searchParams; }, [searchParams]);
  const adoptNormalization = useCallback((serverQuery: unknown, requestQuery: URLSearchParams, fromCatalogue = false) => {
    const current = searchParamsRef.current;
    if (!sameCanonicalCriteria(current, requestQuery)) return null;
    const next = adoptCanonicalQuery(current, serverQuery);
    if (next.toString() !== current.toString()) {
      searchParamsRef.current = next;
      if (fromCatalogue) appliedQueryKey.current = next.toString();
      setSearchParams(next, { replace: true });
    }
    return fromCatalogue ? next : null;
  }, [setSearchParams]);
  const {
    properties,
    loading,
    error,
    notices,
    diagnostics,
    total,
    page,
    filters,
    fetchProperties,
    clearResults,
    applyFilters,
    goToPage,
  } = usePropertyCatalog({
    autoFetch: true,
    limit: LIMIT,
    initialFilters,
    initialPage,
    onNormalizationQuery: (query, request) => adoptNormalization(query, request, true),
  });
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    null,
  );
  const [viewport, setViewport] = useState<{
    north: number;
    south: number;
    east: number;
    west: number;
    zoom: number;
  } | null>(null);
  const [mapState, setMapState] = useState<{ profileId: string | null; queryKey: string; count: number | null; error: string | null; markers: CanonicalMapMarker[]; skipped: number; mode: 'properties' | 'clusters' | null; truncated: boolean; limit: number; facets: Record<string, unknown>; priceAggregateState: string | null; normalizationNotices: unknown[] }>({ profileId: activeProfile?.id ?? null, queryKey: '', count: null, error: null, markers: [], skipped: 0, mode: null, truncated: false, limit: 0, facets: {}, priceAggregateState: null, normalizationNotices: [] });
  const [searchAsMove, setSearchAsMove] = useState(false);
  const mapQuery = viewport ? writeCatalogueMapViewport(displaySearchParams, viewport, false) : new URLSearchParams(displaySearchParams);
  mapQuery.delete('page');
  mapQuery.delete('limit');
  const mapQueryKey = mapQuery.toString();
  const mapRequestIdentity = JSON.stringify([activeProfile?.id ?? null, mapQueryKey]);
  const mapActive = mapQuery.get('mapActive') === 'true';
  const requestedViewport = useMemo(() => {
    const keys = ['north', 'south', 'east', 'west', 'mapZoom'] as const;
    const values = keys.map((key) => Number(displaySearchParams.get(key)));
    if (!keys.every((key) => displaySearchParams.has(key)) || values.some((value) => !Number.isFinite(value))) return null;
    const [north, south, east, west, zoom] = values;
    if (north! <= south! || east! <= west! || zoom! < 0) return null;
    return { north: north!, south: south!, east: east!, west: west!, zoom: zoom! };
  }, [displaySearchParams]);
  const mapError = mapState.queryKey === mapRequestIdentity ? mapState.error : null;
  const activeMapMarkers = useMemo(() => mapActive && mapState.profileId === (activeProfile?.id ?? null)
    ? mapState.markers.map((marker) => {
      if (marker.kind !== 'property' || typeof marker.priceAmount !== 'number' || !marker.priceCurrency) return marker;
      const result = getPricePresentation(marker.priceAmount, marker.priceCurrency, displayCurrency, officialRate);
      return { ...marker, label: result.unsupportedCurrency ? result.displayText : formatCompactCurrencyAmount(result.displayAmount, result.displayCurrency) };
    })
    : [], [activeProfile?.id, displayCurrency, mapActive, mapState.markers, mapState.profileId, officialRate]);
  const resultsRef = useRef<HTMLDivElement>(null);
  const viewportKey = useRef("");
  const viewportInteracted = useRef(false);
  const [saveSearchOpen, setSaveSearchOpen] = useState(false);
  const [savedSearchName, setSavedSearchName] = useState(initialSavedSearchEdit?.name ?? '');
  const [savedSearchAlerts, setSavedSearchAlerts] = useState<SavedSearchAlerts>(initialSavedSearchEdit?.alerts ?? { ...defaultSavedSearchAlerts });
  const [savedSearchAlertsDirty, setSavedSearchAlertsDirty] = useState(false);
  const [savingSearch, setSavingSearch] = useState(false);
  useEffect(() => {
    const nextProfileId = activeProfile?.id ?? null;
    if (savedSearchProfileId.current === nextProfileId) return;
    savedSearchProfileId.current = nextProfileId;
    setSaveSearchOpen(false);
    setSavedSearchName('');
    setSavedSearchEdit(null);
    setSavedSearchConflict(null);
    setReviewedLatestSavedSearch(false);
    setSavedSearchError('');
    setSavedSearchAlerts({ ...defaultSavedSearchAlerts });
    setSavedSearchAlertsDirty(false);
  }, [activeProfile?.id]);
  useEffect(() => {
    const key = searchParams.toString();
    if (key === appliedQueryKey.current) return;
    appliedQueryKey.current = key;
    viewportKey.current = '';
    viewportInteracted.current = false;
    applyFilters(new URLSearchParams(searchParams), cataloguePageFromQuery(searchParams));
  }, [searchParams, applyFilters]);

  useEffect(() => {
    const query = new URLSearchParams(mapQueryKey);
    if (query.get('mapActive') !== 'true') return;
    const controller = new AbortController();
    void propertyService.getCanonicalMap(query, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.normalization?.query !== undefined || hasFeaturedFilterIgnoredNotice(result.normalization?.notices)) {
          adoptNormalization(result.normalization?.query ?? withoutUnsupportedCatalogueFilters(query), query);
        }
        const parsed = canonicalMapMarkers(result);
        setMapState({ profileId: activeProfile?.id ?? null, queryKey: mapRequestIdentity, count: Number.isFinite(result.total) ? result.total : null, error: null,
          markers: parsed.markers, skipped: parsed.skipped, mode: result.mode,
          truncated: result.mode === 'properties' && result.truncated,
          limit: result.limit,
          facets: result.facets ?? {}, priceAggregateState: result.mode === 'clusters' ? result.priceAggregateState ?? null : null,
          normalizationNotices: visibleCatalogueNotices(result.normalization?.notices) });
      })
      .catch((raw: unknown) => {
        if (!controller.signal.aborted) setMapState({ profileId: activeProfile?.id ?? null, queryKey: mapRequestIdentity, count: null, error: apiErrorMessage(raw, 'Map results are unavailable.'), markers: [], skipped: 0, mode: null, truncated: false, limit: 0, facets: {}, priceAggregateState: null, normalizationNotices: [] });
      });
    return () => controller.abort();
  }, [mapQueryKey, mapRequestIdentity, adoptNormalization]);

  const handleApplyFilters = useCallback(
    (changes: Parameters<typeof writeCatalogueQuery>[0], clearAll = false, replace = false) => {
      const patch = viewport && searchAsMove && viewportInteracted.current && !clearAll
        ? { ...changes, north: viewport.north, south: viewport.south, east: viewport.east, west: viewport.west, mapActive: true, mapZoom: viewport.zoom }
        : changes;
      const nextParams = writeCatalogueQuery(patch, { base: searchParams, resetPage: true, clearAll });
      if (clearAll) {
        setViewport(null);
        viewportKey.current = '';
        viewportInteracted.current = false;
      }
      searchParamsRef.current = nextParams;
      appliedQueryKey.current = nextParams.toString();
      setSearchParams(nextParams, replace ? { replace: true } : undefined);
      applyFilters(nextParams);
    },
    [applyFilters, searchParams, viewport, searchAsMove, setSearchParams],
  );

  const handleViewportChange = useCallback(
    (nextViewport: typeof viewport & object, userInitiated = false) => {
      // The map reports viewport bounds after both user gestures and URL-driven
      // camera updates. Ignore the latter when a viewport is already in search.
      if (!userInitiated && requestedViewport) return;
      const key = Object.values(nextViewport)
        .map((value) => Math.round(value * 100_000) / 100_000)
        .join(":");
      const previous = viewportKey.current;
      if (key === previous) return;
      viewportKey.current = key;
      setViewport(nextViewport);
      if (userInitiated) viewportInteracted.current = true;
      if (!searchAsMove || !userInitiated) return;
      const current = searchParamsRef.current;
      const nextParams = writeCatalogueMapViewport(current, nextViewport, userInitiated);
      if (nextParams.toString() === current.toString()) return;
      searchParamsRef.current = nextParams;
      appliedQueryKey.current = nextParams.toString();
      setSearchParams(nextParams);
      applyFilters(nextParams, userInitiated ? 1 : cataloguePageFromQuery(nextParams));
    },
    [applyFilters, requestedViewport, searchAsMove, setSearchParams],
  );

  const profileContext = useRef(activeProfile?.id ?? null);
  useEffect(() => {
    const nextProfileId = activeProfile?.id ?? null;
    if (profileContext.current === nextProfileId) return;
    profileContext.current = nextProfileId;
    clearResults();
    setMapState({ profileId: nextProfileId, queryKey: '', count: null, error: null, markers: [], skipped: 0, mode: null, truncated: false, limit: 0, facets: {}, priceAggregateState: null, normalizationNotices: [] });
    void fetchProperties(filters, page);
  }, [activeProfile?.id, clearResults, fetchProperties, filters, page]);

  const selectProperty = useCallback((property: Property) => {
    setSelectedPropertyId(propertyRouteReference(property));
    window.requestAnimationFrame(() =>
      document
        .getElementById(`property-card-${propertyRouteReference(property)}`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
    );
  }, []);

  const handleSave = async (property: Property) => {
    if (!user) {
      navigate("/login-required");
      return;
    }
    try {
      const reference = propertyPublicReference(property);
      if (!reference) {
        toast.error("This listing is missing its public reference.");
        return;
      }
      await personalisationService.setFavourite(reference, true);
      toast.success("Property saved to your profile.");
      void fetchProperties(filters, page);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to save property.",
      );
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));
  const changePage = (nextPage: number) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextPage <= 1) nextParams.delete('page');
    else nextParams.set('page', String(nextPage));
    searchParamsRef.current = nextParams;
    appliedQueryKey.current = nextParams.toString();
    setSearchParams(nextParams);
    goToPage(nextPage);
    resultsRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };
  const clearFilterChip = (key: string, index: number) => {
    const next = removeCatalogueFilterChip(searchParams, { key, index });
    searchParamsRef.current = next;
    appliedQueryKey.current = next.toString();
    setSearchParams(next);
    applyFilters(next);
  };

  const saveCurrentSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !activeProfile) { navigate('/login-required'); return; }
    const name = savedSearchName.trim();
    if (!name || savingSearch) return;
    const profileId = activeProfile.id;
    setSavingSearch(true);
    setSavedSearchError('');
    try {
      const filters = savedSearchFiltersFromUrl(new URLSearchParams(searchParams));
      if (savedSearchEdit) {
        const expectedConfigurationRevision = savedSearchConflict
          ? reviewedLatestSavedSearch ? savedSearchConflict.configurationRevision : savedSearchEdit.revision
          : savedSearchEdit.revision;
        const updated = await personalisationService.updateSearch(savedSearchEdit.id, { name, filters, ...(savedSearchAlertsDirty ? { alerts: savedSearchAlerts } : {}), expectedConfigurationRevision });
        if (savedSearchProfileId.current !== profileId) return;
        toast.success(`Saved search updated to revision ${updated.configurationRevision}.`);
      } else {
        await personalisationService.createSearch({ name, filters, alerts: savedSearchAlerts });
        if (savedSearchProfileId.current !== profileId) return;
        toast.success('Search saved to this profile.');
      }
      setSavedSearchName('');
      setSaveSearchOpen(false);
      setSavedSearchEdit(null);
      setSavedSearchConflict(null);
      setReviewedLatestSavedSearch(false);
      setSavedSearchAlertsDirty(false);
    } catch (raw) {
      if (savedSearchProfileId.current !== profileId) return;
      if (savedSearchEdit && raw instanceof ApiRequestError && raw.code === 'CONFLICT_SAVED_SEARCH_VERSION') {
        try {
          const latest = await personalisationService.getSearch(savedSearchEdit.id);
          setSavedSearchConflict(latest);
          setReviewedLatestSavedSearch(false);
          setSavedSearchError(`Your saved search changed elsewhere. The latest settings are shown below, and your current filters and name are still here for you to review.`);
        } catch (refreshError) { setSavedSearchError(refreshError instanceof Error ? refreshError.message : 'The latest saved-search revision could not be loaded.'); }
      } else {
        const message = apiErrorMessage(raw, 'Unable to save this search.');
        setSavedSearchError(message);
        toast.error(message);
      }
    } finally { setSavingSearch(false); }
  };

  const [showMap, setShowMap] = useState(true);
  const [mobileMap, setMobileMap] = useState(false);
  return (
    <PublicLayout fullHeight>
      <section className="discovery-shell">
        <FilterDrawer
          open={saveSearchOpen && Boolean(user)}
          title={savedSearchEdit ? 'Update saved search' : 'Save search'}
          closeLabel="Close saved search"
          onClose={() => setSaveSearchOpen(false)}
          footer={<div className="flex items-center justify-end gap-3">
            <button type="button" disabled={savingSearch} onClick={() => setSaveSearchOpen(false)} className="min-h-11 rounded-lg px-4 text-sm font-semibold text-secondary disabled:opacity-50">Cancel</button>
            <button type="submit" form="catalogue-save-search-form" disabled={savingSearch || !savedSearchName.trim() || Boolean(savedSearchConflict && !reviewedLatestSavedSearch)} className="min-h-11 rounded-lg bg-primary px-5 text-sm font-bold text-white disabled:opacity-50">{savingSearch ? 'Saving…' : savedSearchEdit ? 'Update search' : 'Save search'}</button>
          </div>}
        >
          <form id="catalogue-save-search-form" onSubmit={(event) => void saveCurrentSearch(event)} className="space-y-5 p-5">
            <label htmlFor="saved-search-name" className="block text-sm font-bold text-on-surface">Search name</label>
            <input id="saved-search-name" autoFocus value={savedSearchName} onChange={(event) => setSavedSearchName(event.target.value)} maxLength={120} required placeholder="Name this search" className="-mt-3 block w-full rounded-lg border border-outline-variant/30 bg-surface-container-lowest px-3 py-2.5 text-sm" />
            <p className="text-sm text-secondary">This saves the filters currently shown on the Properties page{activeProfile ? ` to ${activeProfile.name}` : ''}.</p>
            <SavedSearchAlertsFields value={savedSearchAlerts} onChange={(next) => { setSavedSearchAlerts(next); setSavedSearchAlertsDirty(true); }} idPrefix="catalogue-saved-search" />
            {savedSearchError ? <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{savedSearchError}{savedSearchConflict ? <><Link className="mt-2 block font-bold underline" to={`/properties?${savedSearchFiltersToUrl(savedSearchConflict.filters)}`}>Open the latest saved search</Link><label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={reviewedLatestSavedSearch} onChange={(event) => setReviewedLatestSavedSearch(event.target.checked)} className="mt-1" /><span>I reviewed the latest saved search and want to use my current filters.</span></label></> : null}</div> : null}
          </form>
        </FilterDrawer>
        <PropertyFiltersPanel
          key={catalogueFilterFormKey(searchParams)}
          initialFilters={readCatalogueQuery(searchParams)}
          initialQuery={searchParams}
          activeProfile={activeProfile}
          onSaveSearch={() => user ? setSaveSearchOpen(true) : navigate('/login')}
          onApply={handleApplyFilters}
        />
        <ActiveCatalogueFilters params={searchParams} onClear={clearFilterChip} />
        <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 px-4 py-2 md:hidden"><span className="text-sm font-bold">{total.toLocaleString()} Properties</span><button className="rounded-lg border px-4 py-2 text-sm font-bold" onClick={() => { setShowMap(true); setMobileMap(!mobileMap); }}>{mobileMap ? 'List' : 'Map'}</button></div>
        <div className={`discovery-body ${showMap ? '' : 'map-hidden'} ${mobileMap ? 'mobile-map' : ''}`}>

          <section
            className="discovery-map bg-surface-container-low"
            aria-label="Property map panel"
          >
            <PropertyMap
              properties={properties}
              canonicalMarkers={activeMapMarkers}
              onSelectCanonicalMarker={async (marker) => {
                const loaded = properties.find((item) => propertyPublicReference(item) === marker.reference);
                if (loaded) { selectProperty(loaded); return loaded; }
                try {
                  const property = await propertyService.getPublicProperty(marker.reference);
                  selectProperty(property);
                  return property;
                } catch (raw) {
                  toast.error(raw instanceof Error ? raw.message : 'Unable to load this property preview.');
                  return undefined;
                }
              }}
              detailsPath={(property) => {
                const reference = propertyPublicReference(property);
                return reference ? `/properties/${reference}` : "";
              }}
              className="h-full min-h-0 rounded-none"
              onViewportChange={handleViewportChange}
              requestedViewport={requestedViewport}
              onSelectProperty={selectProperty}
            />
            <MapSearchToggle className="left-4 top-4" checked={searchAsMove} onChange={(enabled) => { setSearchAsMove(enabled); if (enabled && viewport) handleApplyFilters({ north: viewport.north, south: viewport.south, east: viewport.east, west: viewport.west, mapZoom: viewport.zoom, mapActive: true }); }} />
            {mapActive && (mapError || (mapState.queryKey === mapRequestIdentity && (mapState.priceAggregateState === 'fx_unconfigured' || mapState.normalizationNotices.length > 0 || mapState.truncated))) ? <div className="absolute bottom-4 left-4 z-[1000] max-w-[min(90%,340px)] rounded-lg bg-white/95 px-3 py-2 text-xs font-semibold text-secondary shadow" role="status">
              {mapError ? `Map results unavailable: ${mapError}` : null}
              {!mapError && mapState.queryKey === mapRequestIdentity && mapState.priceAggregateState === 'fx_unconfigured' ? <span className="block font-semibold text-amber-800">Price summaries are unavailable in this currency right now.</span> : null}
              {!mapError && mapState.queryKey === mapRequestIdentity && mapState.truncated ? <span className="block font-normal">The map shows up to {mapState.limit} property markers. Zoom in or narrow the area to view more detail.</span> : null}
              {!mapError && mapState.queryKey === mapRequestIdentity ? mapState.normalizationNotices.map((notice, index) => mapNoticeText(notice) ? <span key={`map-notice-${index}`} className="mt-1 block font-normal">Search notice: {mapNoticeText(notice)}</span> : null) : null}
            </div> : null}
          </section>
          <section
            className="discovery-results flex flex-col"
            aria-label="Property results"
          >
            <header className="shrink-0 border-b border-outline-variant/20 bg-surface px-4 py-3 sm:px-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h1 className="font-headline text-xl font-extrabold tracking-tight text-on-surface">
                    {total.toLocaleString()} Properties
                  </h1>
                  <p className="mt-1 text-xs font-semibold text-secondary">
                    {formatRange(page, total)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchProperties(filters, page)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-primary"
                  aria-label="Refresh properties"
                >
                  <span className="material-symbols-outlined text-base">
                    refresh
                  </span>
                  Refresh
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3"><CatalogueSort value={searchParams.get('sort') ?? 'recommended'} onChange={(sort) => handleApplyFilters({ sort })}/><button className="hidden min-h-11 rounded-lg border px-4 py-2 text-sm font-bold md:block" onClick={() => setShowMap(!showMap)}>{showMap ? 'Hide Map' : 'Show Map'}</button><Link to="/compare#compare-listings" className="inline-flex min-h-11 items-center rounded-lg border px-4 py-2 text-sm font-bold">Choose properties to compare</Link><Link to="/compare#compare-suggestions" className="inline-flex min-h-11 items-center rounded-lg border px-4 py-2 text-sm font-bold">Suggested properties</Link></div>
              <details className="mt-2 text-xs"><summary className="cursor-pointer font-semibold">Display currency &amp; exchange rate</summary><FxDisplayControl className="mt-2" /></details>
            </header>
            {notices.length > 0 ? <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900" role="status">
              {notices.map((notice, index) => <p key={index}>{typeof notice === 'string' ? notice : notice && typeof notice === 'object' && 'code' in notice ? String(notice.code) : 'Some search options were adjusted to show the closest matching results.'}</p>)}
            </div> : null}

            <div className="px-4 pt-3 sm:px-5"><CatalogueResultInsights diagnostics={diagnostics} onApplySuggestion={(patch) => handleApplyFilters(patch)} /></div>
            <div
              ref={resultsRef}
              data-page-scroll
              className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5"
            >
              {error ? (
                <ErrorState
                  message={error}
                  onRetry={() => void fetchProperties(filters, page)}
                />
              ) : null}
              {loading && properties.length === 0 ? (
                <LoadingState label="Loading properties..." />
              ) : null}
              {!loading && !error && properties.length === 0 ? (
                <div className="rounded-xl border border-dashed border-outline-variant/20 bg-surface-container-lowest p-8 text-center">
                  <span className="material-symbols-outlined mb-3 block text-4xl text-secondary/40">
                    search_off
                  </span>
                  <h2 className="font-bold text-on-surface">
                    No properties match this search.
                  </h2>
                  <p className="mt-2 text-sm text-secondary">
                    Try adjusting your filters or map area.
                  </p>
                  {diagnostics ? <p className="mt-2 text-xs text-secondary">Some of these filters may not work together. Try removing one at a time; your current search has not changed.</p> : null}
                </div>
              ) : null}
              {properties.length > 0 ? (
                <MatchingProjectSummary params={searchParams} />
              ) : null}
              {properties.length > 0 ? (
                <div className="discovery-card-grid">
                  {properties.map((property) => (
                    <div
                      id={`property-card-${propertyRouteReference(property)}`}
                      key={propertyRouteReference(property)}
                      className={
                        selectedPropertyId === propertyRouteReference(property)
                          ? "rounded-xl ring-2 ring-primary/40"
                          : ""
                      }
                      onMouseEnter={() =>
                        setSelectedPropertyId(propertyRouteReference(property))
                      }
                    >
                      <PropertyCard
                        discovery
                        property={property}
                        showSaveAction
                        showCompareAction
                        onSave={handleSave}
                      />
                    </div>
                  ))}
                </div>
              ) : null}
              {loading && properties.length > 0 ? (
                <div className="absolute inset-0 flex items-start justify-center bg-surface/55 pt-4">
                  <span className="rounded-full bg-white px-3 py-2 text-xs font-bold text-secondary shadow">
                    Loading results…
                  </span>
                </div>
              ) : null}
            </div>
            <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-outline-variant/20 bg-surface px-4 py-3 sm:px-6">
              <button
                type="button"
                onClick={() => changePage(Math.max(1, page - 1))}
                disabled={page <= 1 || loading}
                className="rounded-lg bg-surface-container-low px-3 py-2 text-xs font-bold disabled:opacity-40"
                aria-label="Previous page"
              >
                Previous
              </button>
              <span className="text-xs font-bold text-secondary">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() => changePage(Math.min(totalPages, page + 1))}
                disabled={page >= totalPages || loading}
                className="rounded-lg bg-surface-container-low px-3 py-2 text-xs font-bold disabled:opacity-40"
                aria-label="Next page"
              >
                Next
              </button>
            </footer>
          </section>
        </div>
      </section>
    </PublicLayout>
  );
};

export default Listings;
