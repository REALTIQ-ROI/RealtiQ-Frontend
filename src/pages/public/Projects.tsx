import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import SaveCatalogueSearch from '../../components/property/SaveCatalogueSearch';
import PublicLayout from '../../components/layout/PublicLayout';
import ProjectCard from '../../components/project/ProjectCard';
import ProjectsMap from './ProjectsMap';
import PropertyFiltersPanel, { CatalogueSort } from '../../components/property/PropertyFiltersPanel';
import ActiveCatalogueFilters from '../../components/property/ActiveCatalogueFilters';
import CatalogueResultInsights from '../../components/property/CatalogueResultInsights';
import ErrorState from '../../components/ui/ErrorState';
import LoadingState from '../../components/ui/LoadingState';
import { useAuth } from '../../contexts/AuthContext';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import { projectService, type ProjectListResponse } from '../../services/projectService';
import { adoptCanonicalQuery, catalogueFilterFormKey, hasFeaturedFilterIgnoredNotice, readCatalogueQuery, sameCanonicalCriteria, visibleCatalogueNotices, writeCatalogueQuery, withoutUnsupportedCatalogueFilters } from '../../utils/catalogueQuery';
import { removeCatalogueFilterChip } from '../../utils/catalogueFilterChips';
import { useBuyerCatalogueSearchParams } from '../../hooks/useBuyerCatalogueSearchParams';
import FxDisplayControl from '../../components/property/FxDisplayControl';

const PAGE_SIZE = 20;
const validPage = (params: URLSearchParams) => {
  const value = Number(params.get('page') ?? 1);
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
};
const searchNotice = (value: unknown) => {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const notice = value as Record<string, unknown>;
  return [notice.message, notice.code].filter((item): item is string => typeof item === 'string').join(' · ');
};

const Projects = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [saveSearchOpen, setSaveSearchOpen] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const [showMap, setShowMap] = useState(true);
  const [mobileMap, setMobileMap] = useState(false);
  const [searchParams, setSearchParams] = useBuyerCatalogueSearchParams();
  const { activeProfile, isAuthenticated } = useAuth();
  const searchParamsRef = useRef(searchParams);
  useEffect(() => { searchParamsRef.current = searchParams; }, [searchParams]);
  const [data, setData] = useState<ProjectListResponse | null>(null);
  const [dataProfileId, setDataProfileId] = useState<string | null>(activeProfile?.id ?? null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const queryKey = searchParams.toString();
  const page = validPage(searchParams);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams(queryKey);
    params.set('page', String(page));
    params.set('limit', String(PAGE_SIZE));
    params.set('queryVersion', 'canonical-v1');
    void projectService.listProjects(params, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setData(response);
        setDataProfileId(activeProfile?.id ?? null);
        if (response.normalization?.query !== undefined || hasFeaturedFilterIgnoredNotice(response.normalization?.notices)) {
          const current = searchParamsRef.current;
          if (sameCanonicalCriteria(current, params)) {
            const normalized = adoptCanonicalQuery(current, response.normalization?.query ?? withoutUnsupportedCatalogueFilters(params));
            if (normalized.toString() !== current.toString()) {
              searchParamsRef.current = normalized;
              setSearchParams(normalized, { replace: true });
            }
          }
        }
      })
      .catch((raw: unknown) => { if (!controller.signal.aborted) setError(apiErrorMessage(raw, 'Unable to load projects.')); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [queryKey, page, refreshVersion, activeProfile?.id, setSearchParams]);

  const currentData = dataProfileId === (activeProfile?.id ?? null) ? data : null;
  const projects = currentData?.projects ?? [];
  const total = currentData?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const resultLabel = useMemo(() => total === 1 ? '1 project' : `${total.toLocaleString()} projects`, [total]);

  const applyFilters = (changes: Parameters<typeof writeCatalogueQuery>[0], clearAll = false, replace = false) => {
    const next = writeCatalogueQuery(changes, { base: searchParams, resetPage: true, clearAll });
    searchParamsRef.current = next;
    setSearchParams(next, replace ? { replace: true } : undefined);
  };
  const clearFilterChip = (key: string, index: number) => { const next = removeCatalogueFilterChip(searchParams, { key, index }); searchParamsRef.current = next; setSearchParams(next); };

  const changePage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams);
    if (nextPage <= 1) next.delete('page');
    else next.set('page', String(nextPage));
    searchParamsRef.current = next;
    setSearchParams(next);
    resultsRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const refresh = () => setRefreshVersion((version) => version + 1);

  return (
    <PublicLayout fullHeight>
      <section className="discovery-shell">
        <div>
          <PropertyFiltersPanel
            key={catalogueFilterFormKey(searchParams)}
            initialFilters={readCatalogueQuery(searchParams)}
            initialQuery={searchParams}
            activeProfile={activeProfile}
            entityLabel="projects"
            onSaveSearch={() => isAuthenticated ? setSaveSearchOpen(true) : navigate('/login')}
            onApply={applyFilters}
          />
        </div>
        <div><ActiveCatalogueFilters params={searchParams} onClear={clearFilterChip} /></div>
        <div className="flex items-center justify-between gap-2 border-b px-4 py-2 md:hidden"><span className="text-sm font-bold">{resultLabel}</span><button className="rounded-lg border px-4 py-2 text-sm font-bold" onClick={() => { setShowMap(true); setMobileMap(!mobileMap); }}>{mobileMap ? 'List' : 'Map'}</button></div>
        <div className={`discovery-body ${showMap ? '' : 'map-hidden'} ${mobileMap ? 'mobile-map' : ''}`}>
        <aside className="discovery-map" aria-label="Project map"><ProjectsMap embedded /></aside>
        <div ref={resultsRef} data-page-scroll className="discovery-results p-4 sm:p-6">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-black">{resultLabel}</h1><div className="flex flex-wrap gap-2"><CatalogueSort value={searchParams.get('sort') ?? 'recommended'} onChange={(sort) => applyFilters({ sort })}/><button className="hidden rounded-lg border px-4 py-2 text-sm font-bold md:block" onClick={() => setShowMap(!showMap)}>{showMap ? 'Hide Map' : 'Show Map'}</button></div></header>
        <Link to={{ pathname: '/properties', search: location.search }} className="mb-4 inline-block text-sm font-bold text-primary underline">Browse individual properties</Link>
        <CatalogueResultInsights diagnostics={currentData?.diagnostics} onApplySuggestion={(patch) => applyFilters(patch)} />

        <div className="mb-5 flex items-center justify-between">
          <div><p className="text-sm font-semibold text-secondary">{resultLabel}</p></div>
          <button type="button" onClick={refresh} className="text-sm font-bold text-primary hover:underline">Refresh</button>
        </div>
        <details className="mb-4 text-xs"><summary className="cursor-pointer font-semibold">Display currency &amp; exchange rate</summary><FxDisplayControl className="mt-2" /></details>

        {visibleCatalogueNotices(currentData?.normalization?.notices).length ? <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">{visibleCatalogueNotices(currentData?.normalization?.notices).map((notice, index) => <p key={`project-notice-${index}`}>{searchNotice(notice) || 'Your search was adjusted to match the available options.'}</p>)}</div> : null}

        {loading && !projects.length ? <LoadingState label="Loading projects..." /> : null}
        {error ? <ErrorState message={error} onRetry={refresh} /> : null}
        {!loading && !error && !projects.length ? (
          <div className="rounded-xl border border-dashed border-outline-variant/20 bg-surface-container-lowest p-12 text-center text-secondary">No projects match your search. Try removing one filter at a time.</div>
        ) : null}
        {projects.length ? (
          <div className={`grid gap-4 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
            {projects.map((project) => <ProjectCard key={project._id} project={project} horizontal />)}
          </div>
        ) : null}
        {total > PAGE_SIZE ? <nav className="mt-8 flex items-center justify-between" aria-label="Project result pages">
          <button type="button" onClick={() => changePage(Math.max(1, page - 1))} disabled={page <= 1 || loading} className="rounded-lg bg-surface-container-low px-4 py-2 text-sm font-bold disabled:opacity-40">Previous</button>
          <span className="text-sm font-semibold text-secondary">Page {page} of {totalPages}</span>
          <button type="button" onClick={() => changePage(Math.min(totalPages, page + 1))} disabled={page >= totalPages || loading} className="rounded-lg bg-surface-container-low px-4 py-2 text-sm font-bold disabled:opacity-40">Next</button>
        </nav> : null}
        </div></div>
      </section>
      {saveSearchOpen ? <SaveCatalogueSearch key={activeProfile?.id} params={searchParams} onClose={() => setSaveSearchOpen(false)} /> : null}
    </PublicLayout>
  );
};

export default Projects;
