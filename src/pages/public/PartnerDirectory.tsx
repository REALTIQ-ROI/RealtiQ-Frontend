import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import FilterDrawer from '../../components/ui/FilterDrawer';
import FollowButton from '../../components/ui/FollowButton';
import PublicLayout from '../../components/layout/PublicLayout';
import LocationSuggestionInput from '../../components/property/LocationSuggestionInput';
import type { LocationSuggestion } from '../../services/locationService';
import { locationSuggestionFailureMessage } from '../../services/locationService';
import { group07Service, type Group07PartnerService } from '../../services/group07Service';
import { useAuth } from '../../contexts/AuthContext';
import ProxyInspectorCard from '../../components/proxyNetwork/ProxyInspectorCard';
import { proxyNetworkService } from '../../services/proxyNetworkService';
import type { PublicInspectorFilters, PublicInspectorProfile } from '../../types/proxyNetwork';
import type { ProfessionalType } from '../../types/proxyNetwork';
import { PROFESSIONAL_TYPES } from '../../features/proxyNetwork/config';

type DirectoryPartner = Awaited<ReturnType<typeof group07Service.partnerDirectory>>['partners'][number];
const money = (minor: number, currency: string) => new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(minor / 100);

export default function PartnerDirectory() {
  const [searchParams, setSearchParams] = useSearchParams();
  const propertyId = searchParams.get('propertyId') || undefined;
  const { activeProfile, isAuthenticated } = useAuth();
  const profileRef = useRef(activeProfile?.id ?? ''); profileRef.current = activeProfile?.id ?? '';
  const [partners, setPartners] = useState<DirectoryPartner[]>([]);
  const [directoryState, setDirectoryState] = useState<'ready' | 'unavailable' | 'loading'>('loading');
  const [unavailableCode, setUnavailableCode] = useState('');
  const [error, setError] = useState('');
  const [partnerLoadingMore, setPartnerLoadingMore] = useState(false);
  const [partnerLoadMoreError, setPartnerLoadMoreError] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [trustTier, setTrustTier] = useState(searchParams.get('trustTier') ?? '');
  const [minimumRating, setMinimumRating] = useState(searchParams.get('minimumRating') ?? '');
  const [availability, setAvailability] = useState(searchParams.get('availability') ?? '');
  const [specialty, setSpecialty] = useState(searchParams.get('specialty') ?? '');
  const [q, setQ] = useState(searchParams.get('search') ?? searchParams.get('q') ?? '');
  const [kind, setKind] = useState(searchParams.get('kind') ?? '');
  const [serviceKey, setServiceKey] = useState(searchParams.get('serviceKey') ?? '');
  const [includeNew, setIncludeNew] = useState(searchParams.get('includeNew') !== 'false');
  const [stateQuery, setStateQuery] = useState(searchParams.get('state') ?? '');
  const [selectedState, setSelectedState] = useState<LocationSuggestion | null>(() => {
    const id = searchParams.get('stateId');
    const name = searchParams.get('state');
    return id && name ? { id, name, level: 'state', parentId: null, breadcrumbs: [], publishedStockCount: 0 } : null;
  });
  const [cityId, setCityId] = useState(searchParams.get('cityId') ?? searchParams.get('city') ?? '');
  const [cityOptions, setCityOptions] = useState<Array<{ cityId: string; name: string }>>([]);
  const [cityState, setCityState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [cityError, setCityError] = useState('');
  const [cityRetry, setCityRetry] = useState(0);
  const [matchServiceId, setMatchServiceId] = useState('');
  const [matchStateText, setMatchStateText] = useState('');
  const [matchState, setMatchState] = useState<LocationSuggestion | null>(null);
  const [matchPoint, setMatchPoint] = useState<[number, number] | null>(null);
  const [matchBody, setMatchBody] = useState<Parameters<typeof group07Service.createPartnerJob>[0] | null>(null);
  const [matchError, setMatchError] = useState('');
  const [matchBusy, setMatchBusy] = useState(false);
  const [matchRequested, setMatchRequested] = useState(false);
  const [inspectors, setInspectors] = useState<PublicInspectorProfile[]>([]);
  const [inspectorTotal, setInspectorTotal] = useState(0);
  const [inspectorPage, setInspectorPage] = useState(1);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [inspectorError, setInspectorError] = useState('');
  const [inspectorErrorPage, setInspectorErrorPage] = useState(1);
  const [inspectorFacets, setInspectorFacets] = useState<PublicInspectorProfile[]>([]);
  const [inspectorFacetError, setInspectorFacetError] = useState('');
  const [professionalType, setProfessionalType] = useState<ProfessionalType | ''>((searchParams.get('professionalType') ?? '') as ProfessionalType | '');
  const [serviceArea, setServiceArea] = useState(searchParams.get('serviceArea') ?? '');
  const [nearby, setNearby] = useState<{ latitude: number; longitude: number } | null>(() => {
    const latitude = Number(searchParams.get('latitude'));
    const longitude = Number(searchParams.get('longitude'));
    return searchParams.has('latitude') && searchParams.has('longitude') && Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
  });
  const [nearbyError, setNearbyError] = useState('');
  const inspectorRequestVersion = useRef(0);
  const appliedInspectorFilters = useRef<PublicInspectorFilters>({});
  useEffect(() => {
    if (kind !== 'inspection_partner' && !filtersOpen) return;
    const controller = new AbortController();
    void proxyNetworkService.listPublicInspectorFacetProfiles(controller.signal)
      .then((profiles) => { if (!controller.signal.aborted) setInspectorFacets(profiles); })
      .catch(() => { if (!controller.signal.aborted) setInspectorFacetError('Inspection Partner filter options are unavailable right now.'); });
    return () => controller.abort();
  }, [kind, filtersOpen]);

  useEffect(() => { setMatchServiceId(''); setMatchState(null); setMatchStateText(''); setMatchPoint(null); setMatchBody(null); setMatchError(''); setMatchRequested(false); }, [activeProfile?.id]);

  const draftQuery = () => ({
    limit: 25,
    ...(q.trim() ? { q: q.trim() } : {}),
    ...(kind ? { kind } : {}),
    ...(serviceKey ? { serviceKey } : {}),
    includeNew,
    trustTier: trustTier || undefined, minimumRating: minimumRating || undefined, availability: availability === 'unavailable' ? undefined : availability || undefined, specialty: specialty || undefined,
    ...(selectedState ? { stateId: selectedState.id } : {}),
    ...(cityId && (cityOptions.some((city) => city.cityId === cityId) || searchParams.get('cityId') === cityId) ? { cityId } : {}),
  });
  const appliedQuery = useRef(draftQuery());
  const appliedSpecialFilters = useRef({ professionalType, serviceArea, nearby, availability, stateQuery, cityId });
  const requestVersion = useRef(0);
  const captureDraft = () => ({ q, kind, serviceKey, includeNew, trustTier, minimumRating, availability, specialty, selectedState, stateQuery, cityId, professionalType, serviceArea, nearby });
  const filterSnapshot = useRef(captureDraft());
  const loadInspectors = async (filters: PublicInspectorFilters, page = 1) => {
    const request = ++inspectorRequestVersion.current;
    setInspectorLoading(true); setInspectorError('');
    if (page === 1) { setInspectors([]); setInspectorTotal(0); }
    try {
      const result = await proxyNetworkService.listPublicInspectors({ ...filters, page, limit: 20 });
      if (request !== inspectorRequestVersion.current) return;
      setInspectors((current) => page === 1 ? result.inspectors : [...current, ...result.inspectors]);
      setInspectorTotal(result.total);
      setInspectorPage(page);
    } catch (raw) {
      if (request !== inspectorRequestVersion.current) return;
      setInspectorErrorPage(page);
      setInspectorError(raw instanceof Error ? raw.message : 'Inspection Partners could not be loaded.');
    } finally {
      if (request === inspectorRequestVersion.current) setInspectorLoading(false);
    }
  };
  const openFilters = () => { filterSnapshot.current = captureDraft(); setFiltersOpen(true); };
  const cancelFilters = () => {
    const saved = filterSnapshot.current;
    setQ(saved.q); setKind(saved.kind); setServiceKey(saved.serviceKey); setIncludeNew(saved.includeNew);
    setTrustTier(saved.trustTier); setMinimumRating(saved.minimumRating); setAvailability(saved.availability); setSpecialty(saved.specialty);
    setSelectedState(saved.selectedState); setStateQuery(saved.stateQuery); setCityId(saved.cityId); setFiltersOpen(false);
    setProfessionalType(saved.professionalType); setServiceArea(saved.serviceArea); setNearby(saved.nearby); setNearbyError('');
  };
  const load = async (reset = true, applyDraft = true) => {
    const request = ++requestVersion.current;
    if (reset) { setDirectoryState('loading'); setError(''); setPartnerLoadMoreError(''); }
    else { setPartnerLoadingMore(true); setPartnerLoadMoreError(''); }
    try {
      const params = reset && applyDraft ? draftQuery() : appliedQuery.current;
      if (reset) {
        appliedQuery.current = params;
        if (applyDraft) appliedSpecialFilters.current = { professionalType, serviceArea, nearby, availability, stateQuery, cityId };
      }
      if (reset) {
        const showInspectors = (!params.kind || params.kind === 'inspection_partner') && !params.serviceKey && !params.trustTier && params.includeNew;
        if (showInspectors) {
          const filters: PublicInspectorFilters = applyDraft ? {
            search: q.trim() || undefined,
            state: (selectedState?.name ?? stateQuery.trim()) || undefined,
            city: cityOptions.find((city) => city.cityId === cityId)?.name ?? (searchParams.get('cityId') === cityId ? searchParams.get('city') || undefined : undefined) ?? (kind === 'inspection_partner' ? cityId || undefined : undefined),
            specialty: specialty || undefined,
            professionalType: professionalType || undefined,
            serviceArea: serviceArea || undefined,
            minimumRating: minimumRating ? Number(minimumRating) : undefined,
            availability: availability === 'available' || availability === 'busy' || availability === 'unavailable' ? availability : undefined,
            latitude: nearby?.latitude, longitude: nearby?.longitude, radius: nearby ? 50 : undefined,
          } : appliedInspectorFilters.current;
          appliedInspectorFilters.current = filters;
          void loadInspectors(filters);
        } else {
          ++inspectorRequestVersion.current;
          setInspectors([]); setInspectorTotal(0); setInspectorError(''); setInspectorLoading(false);
        }
      }

      const result = await group07Service.partnerDirectory({ ...params, ...(!reset && nextCursor ? { after: nextCursor } : {}) });
      if (request !== requestVersion.current) return;
      if (!reset && result.state !== 'ready') { setPartnerLoadMoreError('More partner services could not be loaded.'); return; }
      setDirectoryState(result.state);
      setUnavailableCode(result.code ?? '');
      const selected = appliedSpecialFilters.current;
      const filtered = result.partners.filter((partner) => {
        if (partner.kind !== 'inspection_partner') return true;
        if (selected.professionalType || selected.nearby) return false;
        if (selected.availability === 'unavailable' && (!partner.availability || typeof partner.availability !== 'object' || (partner.availability as { status?: string }).status !== 'unavailable')) return false;
        const areas = [...(partner.service.serviceAreas ?? []), ...partner.serviceAreas].map((area) => area.name.toLowerCase());
        const cities = [...(partner.service.serviceAreaCities ?? []), ...partner.serviceAreaCities].map((city) => city.name.toLowerCase());
        if (selected.serviceArea && ![...areas, ...cities].includes(selected.serviceArea.toLowerCase())) return false;
        if (selected.stateQuery && !areas.includes(selected.stateQuery.toLowerCase())) return false;
        if (selected.cityId && !cities.includes((cityOptions.find((city) => city.cityId === selected.cityId)?.name ?? selected.cityId).toLowerCase())) return false;
        return true;
      });
      setPartners((current) => reset ? filtered : [...current, ...filtered]);
      setNextCursor(result.nextCursor);
    } catch (raw) {
      if (request !== requestVersion.current) return;
      const message = raw instanceof Error ? raw.message : 'Unable to load the partner directory.';
      if (reset) { setDirectoryState('ready'); setError(message); }
      else setPartnerLoadMoreError(message);
    } finally {
      if (request === requestVersion.current) setPartnerLoadingMore(false);
    }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    setCityOptions([]); setCityError('');
    if (!selectedState) { setCityState('idle'); return; }
    let current = true; setCityState('loading');
    const pages: Array<{ cityId: string; name: string }> = [];
    const read = async (after?: string | null) => {
      const page = await group07Service.partnerCities(selectedState.id, after);
      pages.push(...page.cities.map(({ cityId: id, name }) => ({ cityId: id, name })));
      if (page.nextCursor) await read(page.nextCursor);
    };
    void read().then(() => { if (current) { setCityOptions(pages); setCityState('ready'); } }).catch((raw) => {
      if (current) { setCityState('unavailable'); if (raw instanceof Error && raw.message) setCityError(locationSuggestionFailureMessage(raw)); }
    });
    return () => { current = false; };
  }, [selectedState?.id, cityRetry]);
  const kinds = ['inspection_partner', 'legal_partner', 'engineering_survey_partner', 'valuation_partner', 'buyers_agent', 'sellers_agent'];
  const services = useMemo(() => [...new Set(partners.map((partner) => partner.service.serviceKey))].sort(), [partners]);
  const inspectorCityNames = [...new Set(inspectorFacets.filter((profile) => !selectedState || profile.location?.state === selectedState.name).map((profile) => profile.location?.city).filter((value): value is string => Boolean(value)))].sort();
  const combinedCityOptions = [...cityOptions, ...(!kind || kind === 'inspection_partner' ? inspectorCityNames.filter((name) => !cityOptions.some((city) => city.name === name)).map((name) => ({ cityId: name, name })) : [])];
  const selectedCityName = combinedCityOptions.find((city) => city.cityId === cityId)?.name ?? (searchParams.get('cityId') === cityId ? searchParams.get('city') ?? undefined : undefined);
  const inspectionFacetProfiles = inspectorFacets.filter((profile) =>
    (!selectedState || profile.location?.state === selectedState.name) && (!selectedCityName || profile.location?.city === selectedCityName));
  const serviceAreaOptions = [...new Set(inspectionFacetProfiles.flatMap((profile) => profile.serviceAreas ?? []))].sort();
  const specialtyOptions = [...new Set([...partners.filter((partner) => !kind || partner.kind === kind).flatMap((partner) => partner.service.specialties ?? []), ...(!kind || kind === 'inspection_partner' ? inspectionFacetProfiles.flatMap((profile) => profile.specialties ?? []) : [])])].sort();
  const visiblePartnerCount = directoryState === 'ready' && !error ? partners.length : 0;
  const changeRole = (nextKind: string) => {
    setKind(nextKind); setServiceKey(''); setSpecialty('');
    if (nextKind && nextKind !== 'inspection_partner') { setProfessionalType(''); setServiceArea(''); setNearby(null); setNearbyError(''); }
  };
  const applyDirectoryFilters = () => {
    const next = new URLSearchParams();
    if (propertyId) next.set('propertyId', propertyId);
    if (selectedState) next.set('stateId', selectedState.id);
    if (cityId && cityOptions.some((city) => city.cityId === cityId)) next.set('cityId', cityId);
    for (const [key, value] of Object.entries({ kind, search: q.trim(), serviceKey, trustTier, minimumRating, availability, specialty, state: selectedState?.name ?? stateQuery.trim(), city: selectedCityName ?? cityId, serviceArea, professionalType })) {
      if (value) next.set(key, value);
    }
    if (!includeNew) next.set('includeNew', 'false');
    if (nearby) { next.set('latitude', String(nearby.latitude)); next.set('longitude', String(nearby.longitude)); next.set('radius', '50'); }
    setSearchParams(next, { replace: true });
    setNextCursor(null);
    void load(true);
  };
  const submitFilters = (event: FormEvent) => { event.preventDefault(); applyDirectoryFilters(); };

  return <PublicLayout><main className="mx-auto max-w-[1600px] space-y-6 px-4 py-6 sm:px-8">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-secondary">Partner Network</p><h1 className="mt-2 text-3xl font-black sm:text-4xl">Find a verified professional</h1><p className="mt-2 max-w-3xl text-secondary">Inspection, legal, engineering and survey, valuation and agent services. Partners are independent third parties, not REALTIQ employees.</p></div><Link to="/proxy-inspectors/register" className="rounded-lg bg-primary px-5 py-3 text-sm font-bold text-on-primary">Register as an Inspection Partner</Link></header>
    <form className="directory-toolbar rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-4" onSubmit={submitFilters}>
      <label className="text-sm font-bold">Name, firm or service<input className="mt-1 w-full rounded-lg border p-3 font-normal" type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={120} /></label>
      <div><span className="text-sm font-bold">State</span><LocationSuggestionInput label="State" level="state" value={stateQuery} onChange={(value) => { setStateQuery(value); setSelectedState(null); setCityId(''); }} onSelect={(selected) => { setSelectedState(selected); setStateQuery(selected.name); setCityId(''); }}/></div>
      <label className="text-sm font-bold">Role<select className="mt-1 w-full rounded-lg border p-3 font-normal" value={kind} onChange={(e) => changeRole(e.target.value)}><option value="">All available types</option>{kinds.map((option) => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}</select></label>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={openFilters} className="min-h-11 rounded-lg border px-4 py-3 text-sm font-bold">All Filters</button><button type="submit" className="min-h-11 rounded-lg bg-primary px-4 py-3 text-sm font-bold text-on-primary">Search</button></div>
    </form>
    <FilterDrawer open={filtersOpen} onClose={cancelFilters} onClear={() => { setKind(''); setServiceKey(''); setSpecialty(''); setIncludeNew(true); setTrustTier(''); setMinimumRating(''); setAvailability(''); setQ(''); setSelectedState(null); setStateQuery(''); setCityId(''); setProfessionalType(''); setServiceArea(''); setNearby(null); setNearbyError(''); }} footer={<button className="w-full rounded-lg bg-primary px-5 py-3 font-bold text-on-primary" onClick={() => { applyDirectoryFilters(); setFiltersOpen(false); }}>Show professionals</button>}>
      <div className="grid gap-5 p-5">
      <label className="text-sm font-bold">Role<select className="mt-1 w-full rounded-lg border p-3 font-normal" value={kind} onChange={(e) => changeRole(e.target.value)}><option value="">All available types</option>{kinds.map((option) => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}</select></label>
      <label className="text-sm font-bold">Service<select className="mt-1 w-full rounded-lg border p-3 font-normal" value={serviceKey} onChange={(e) => setServiceKey(e.target.value)}><option value="">All available services</option>{services.map((option) => <option key={option} value={option}>{partners.find((partner) => partner.service.serviceKey === option)?.service.label ?? option}</option>)}</select></label>
      <label className="text-sm font-bold">Specialty<select value={specialty} onChange={(e) => setSpecialty(e.target.value)} className="mt-1 w-full rounded-lg border p-3"><option value="">Any specialty</option>{specialtyOptions.map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label>
      <div><span className="text-sm font-bold">State</span><LocationSuggestionInput label="Filter state" level="state" value={stateQuery} onChange={(value) => { setStateQuery(value); setSelectedState(null); setCityId(''); }} onSelect={(selected) => { setSelectedState(selected); setStateQuery(selected.name); setCityId(''); }}/></div>
      <label className="text-sm font-bold">City<select className="mt-1 w-full rounded-lg border p-3 font-normal" value={cityId} disabled={!combinedCityOptions.length && (!selectedState || cityState !== 'ready')} onChange={(event) => setCityId(event.target.value)}><option value="">All approved cities</option>{combinedCityOptions.map((city) => <option key={city.cityId} value={city.cityId}>{city.name}</option>)}</select>{cityState === 'loading' ? <span role="status" className="mt-1 block text-xs font-normal">Loading approved cities…</span> : null}{cityState === 'unavailable' ? <span role="status" className="mt-1 block text-xs font-normal">{cityError || 'City filtering is unavailable; state filtering remains available.'} <button type="button" onClick={() => setCityRetry((value) => value + 1)} className="font-bold underline">Retry</button></span> : null}</label>

      {!kind || kind === 'inspection_partner' ? <fieldset className="grid gap-4 rounded-lg border border-outline-variant/20 p-4"><legend className="px-1 text-sm font-bold">Inspection Partner filters</legend>
        <p className="text-xs text-secondary">These options narrow the Inspection Partner profiles shown below.</p>
        <label className="text-sm font-bold">Professional type<select value={professionalType} onChange={(event) => setProfessionalType(event.target.value as ProfessionalType | '')} className="mt-1 w-full rounded-lg border p-3 font-normal"><option value="">All professional types</option>{PROFESSIONAL_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="text-sm font-bold">Service area<select value={serviceArea} onChange={(event) => setServiceArea(event.target.value)} className="mt-1 w-full rounded-lg border p-3 font-normal"><option value="">All service areas</option>{serviceAreaOptions.map((area) => <option key={area} value={area}>{area}</option>)}</select></label>
        <div><button type="button" className="min-h-11 rounded-lg border px-4 py-2 text-sm font-bold" onClick={() => { if (!navigator.geolocation) { setNearbyError('This browser cannot provide your location.'); return; } setNearbyError(''); navigator.geolocation.getCurrentPosition(({ coords }) => { setNearby({ latitude: coords.latitude, longitude: coords.longitude }); setNearbyError(''); }, () => setNearbyError('Your location could not be read.')); }}>Use my location</button>{nearby ? <button type="button" className="ml-3 text-sm font-bold text-primary underline" onClick={() => setNearby(null)}>Clear location</button> : null}{nearby ? <p className="mt-2 text-xs text-secondary">Showing Inspection Partners within 50 km of your location.</p> : null}{nearbyError ? <p role="alert" className="mt-2 text-xs text-error">{nearbyError}</p> : null}</div>
        {inspectorFacetError ? <p role="status" className="text-xs text-secondary">{inspectorFacetError}</p> : null}
      </fieldset> : null}

      <label className="text-sm font-bold">Trust tier<select className="mt-1 w-full rounded-lg border p-3" value={trustTier} onChange={(e) => setTrustTier(e.target.value)}><option value="">Any tier</option>{['new','bronze','silver','gold','platinum'].map((value) => <option key={value} value={value}>{value === 'new' ? 'New to REALTIQ' : value[0].toUpperCase() + value.slice(1)}</option>)}</select></label>
      <label className="text-sm font-bold">Minimum rating<select className="mt-1 w-full rounded-lg border p-3" value={minimumRating} onChange={(e) => setMinimumRating(e.target.value)}><option value="">Any rating</option>{['3','4','4.5','5'].map((value) => <option key={value} value={value}>{value}+ stars</option>)}</select><span className="mt-1 block text-xs font-normal">Ratings appear after two qualifying reviews.</span></label>
      <label className="flex items-center gap-2 self-end rounded-lg border p-3 text-sm font-semibold"><input type="checkbox" checked={includeNew} onChange={(event) => setIncludeNew(event.target.checked)} />Include New to REALTIQ</label>
      <label className="text-sm font-bold">Availability<select className="mt-1 w-full rounded-lg border p-3" value={availability} onChange={(e) => setAvailability(e.target.value)}><option value="">Any availability</option><option value="available">Available</option><option value="busy">Busy</option>{kind === 'inspection_partner' ? <option value="unavailable">Unavailable</option> : null}</select></label>
      </div>
    </FilterDrawer>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-black">{visiblePartnerCount + inspectors.length} professional listings{selectedState ? ` · ${selectedState.name}` : ' · Nigeria'}</h2></div>
    {directoryState === 'loading' ? <p role="status">Loading approved services…</p> : null}
    {error ? <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">{error}<button className="ml-3 font-bold underline" onClick={() => void load(true, false)}>Retry</button></div> : null}
    {directoryState === 'unavailable' ? <div role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-5"><h2 className="font-bold">Partner services are not available yet</h2><p className="mt-1 text-sm">The approved service catalogue is unavailable right now. Try again later.</p>{unavailableCode ? <span className="sr-only">{unavailableCode}</span> : null}<button className="mt-3 font-bold underline" onClick={() => void load(true, false)}>Check again</button></div> : null}
    {(!appliedQuery.current.kind || appliedQuery.current.kind === 'inspection_partner') && (appliedQuery.current.serviceKey || appliedQuery.current.trustTier || !appliedQuery.current.includeNew) ? <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm text-secondary">Inspection Partner profiles without service or trust details cannot be matched to these filters, so only qualifying partner service cards are shown.</p> : null}
    {appliedSpecialFilters.current.professionalType || appliedSpecialFilters.current.nearby ? <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm text-secondary">Partner service cards without professional type or location coordinates cannot be matched to these filters, so matching Inspection Partner profiles are shown.</p> : null}
    {isAuthenticated && activeProfile?.kind === 'buyer' && directoryState === 'ready' && partners.some((partner) => partner.service.bookable) ? <section className="rounded-2xl border bg-white p-5"><div><h2 className="text-xl font-black">Find a matching professional</h2><p className="mt-1 max-w-3xl text-sm text-secondary">Choose a currently bookable service and state, then allow your browser to provide a one-time location point for matching. Coordinates are sent only with this request and are not shown or saved in this form.</p></div>{matchRequested ? <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3">Your request was sent. Track its status in your Partner Workspace.</p> : <form className="mt-4 grid gap-3 md:grid-cols-3" onSubmit={(event) => { event.preventDefault(); void requestAutomaticMatch(); }}><label className="text-sm font-bold">Service<select required value={matchServiceId} onChange={(event) => { setMatchServiceId(event.target.value); setMatchBody(null); setMatchError(''); }} className="mt-1 block w-full rounded-lg border p-3"><option value="">Choose a bookable service</option>{partners.filter((partner) => partner.service.bookable).map((partner) => <option key={`${partner.profileId}:${partner.service.id}`} value={partner.service.id}>{partner.service.label} · {partner.roleLabel}</option>)}</select></label><div><span className="text-sm font-bold">Your current state</span><LocationSuggestionInput label="State" level="state" value={matchStateText} onChange={(value) => { setMatchStateText(value); setMatchState(null); setMatchBody(null); }} onSelect={(value) => { setMatchState(value); setMatchStateText(value.name); setMatchBody(null); }} className="w-full rounded-lg border p-3" /></div><div className="flex flex-col justify-end gap-2"><p role="status" className="text-xs text-secondary">{matchPoint ? 'Browser location is ready for matching.' : 'Browser location has not been requested.'}</p><button disabled={matchBusy || !matchServiceId || !matchState} className="rounded-lg bg-primary px-4 py-3 font-bold text-on-primary disabled:opacity-50">{matchBusy ? 'Requesting match…' : matchBody && matchError ? 'Retry same request' : 'Request a match'}</button></div>{matchError ? <p role="alert" className="md:col-span-3 rounded-lg bg-red-50 p-3 text-sm text-red-900">{matchError}</p> : null}<p className="md:col-span-3 text-xs text-secondary">If browser location is unavailable, buyer-choice requests remain available from an individual professional card.</p></form>}</section> : null}
    {(directoryState === 'ready' && !error || inspectors.length > 0) ? <section aria-label="Verified professional listings" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {directoryState === 'ready' && !error ? partners.map((partner) => <PartnerCard key={`${partner.profileId}:${partner.service.id}`} partner={partner} propertyId={propertyId} canRequest={Boolean(isAuthenticated && activeProfile?.kind === 'buyer')} />) : null}
      {inspectors.map((inspector) => <ProxyInspectorCard key={`inspection:${inspector.id || inspector._id}`} inspector={inspector} propertyId={propertyId} />)}
      {directoryState === 'ready' && !error && !partners.length && !inspectors.length && !inspectorLoading && !inspectorError ? <p className="col-span-full rounded-xl border border-dashed p-8 text-center text-secondary">No approved services match those filters.</p> : null}
    </section> : null}
    {inspectorLoading ? <p role="status" className="text-sm text-secondary">Finding Inspection Partners…</p> : null}
    {inspectorError ? <p role="alert" className="rounded-lg bg-error-container p-3 text-sm text-on-error-container">{inspectorError} <button type="button" className="font-bold underline" onClick={() => void loadInspectors(appliedInspectorFilters.current, inspectorErrorPage)}>Retry</button></p> : null}
    {partnerLoadMoreError ? <p role="alert" className="rounded-lg bg-error-container p-3 text-sm text-on-error-container">{partnerLoadMoreError} <button type="button" className="font-bold underline" onClick={() => void load(false)}>Retry</button></p> : null}
    {nextCursor || inspectors.length < inspectorTotal ? <button type="button" disabled={directoryState === 'loading' || inspectorLoading || partnerLoadingMore} className="rounded-lg border bg-white px-5 py-3 font-bold disabled:opacity-50" onClick={() => { if (nextCursor) void load(false); if (inspectors.length < inspectorTotal) void loadInspectors(appliedInspectorFilters.current, inspectorPage + 1); }}>Load more professionals</button> : null}
  </main></PublicLayout>;

  async function requestAutomaticMatch() {
    if (matchBusy || !matchState || !matchServiceId) return;
    const requestProfileId = activeProfile?.id;
    const selected = partners.find((partner) => partner.service.id === matchServiceId && partner.service.bookable);
    if (!selected) { setMatchError('This service is no longer available in the current directory. Refresh the directory before requesting.'); setMatchBody(null); return; }
    const createRequest = async (point: [number, number]) => {
      if (!requestProfileId || profileRef.current !== requestProfileId) { setMatchBusy(false); setMatchError('The selected profile changed. Review this request again before continuing.'); return; }
      const same = matchBody && matchBody.serviceKey === selected.service.serviceKey && matchBody.kind === selected.kind && matchBody.clientStateId === matchState.id && matchBody.propertyId === propertyId;
      const body = same ? matchBody : { kind: selected.kind, serviceKey: selected.service.serviceKey, assignmentMethod: 'automatic' as const, clientStateId: matchState.id, clientPoint: point, propertyId, operationKey: `partner_${crypto.randomUUID().replaceAll('-', '')}` };
      setMatchBody(body); setMatchBusy(true); setMatchError('');
      try { await group07Service.createPartnerJob(body); setMatchRequested(true); }
      catch (raw) { setMatchError(raw instanceof Error ? raw.message : 'The matching request could not be confirmed. Retry only while the service, state and selected profile are unchanged.'); }
      finally { setMatchBusy(false); }
    };
    if (matchBody?.clientPoint && matchBody.serviceKey === selected.service.serviceKey && matchBody.kind === selected.kind && matchBody.clientStateId === matchState.id && matchBody.propertyId === propertyId) { await createRequest(matchBody.clientPoint); return; }
    if (!navigator.geolocation) { setMatchError('This browser cannot provide a secure current-location point. Use buyer choice from a professional card instead.'); return; }
    setMatchBusy(true); setMatchError('');
    navigator.geolocation.getCurrentPosition((position) => { if (!requestProfileId || profileRef.current !== requestProfileId) { setMatchBusy(false); setMatchError('The selected profile changed. Review this request again before continuing.'); return; } const point: [number, number] = [position.coords.longitude, position.coords.latitude]; setMatchPoint(point); void createRequest(point); }, (reason) => { setMatchBusy(false); setMatchError(reason.code === reason.PERMISSION_DENIED ? 'Allow location access to request an automatic match, or use buyer choice from a professional card.' : 'Current location could not be read. Try again or use buyer choice from a professional card.'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }
}

function PartnerCard({ partner, canRequest, propertyId }: { partner: DirectoryPartner; canRequest: boolean; propertyId?: string }) {
  const { activeProfile } = useAuth();
  const service: Group07PartnerService = partner.service;
  const [requestOpen, setRequestOpen] = useState(false);
  const [stateText, setStateText] = useState('');
  const [clientState, setClientState] = useState<LocationSuggestion | null>(null);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [requested, setRequested] = useState(false);
  const [requestBody, setRequestBody] = useState<Parameters<typeof group07Service.createPartnerJob>[0] | null>(null);
  useEffect(() => { setRequestOpen(false); setClientState(null); setStateText(''); setRequested(false); setRequestBody(null); setRequestError(''); }, [activeProfile?.id]);
  const submitRequest = async (event: FormEvent) => {
    event.preventDefault();
    if (!clientState || busy || !canRequest || activeProfile?.kind === 'admin') return;
    const exactBody = requestBody && requestBody.clientStateId === clientState.id && requestBody.offeringId === service.id && requestBody.propertyId === propertyId
      ? requestBody
      : { kind: partner.kind, serviceKey: service.serviceKey, assignmentMethod: 'buyer_choice' as const, offeringId: service.id, clientStateId: clientState.id, propertyId, operationKey: `partner_${crypto.randomUUID().replaceAll('-', '')}` };
    setRequestBody(exactBody);
    setBusy(true); setRequestError('');
    try { await group07Service.createPartnerJob(exactBody); setRequested(true); setRequestOpen(false); }
    catch (raw) { setRequestError(raw instanceof Error ? raw.message : 'The service request could not be confirmed. Retry only if the selected profile and request are unchanged.'); }
    finally { setBusy(false); }
  };
  return <article className="flex h-full flex-col rounded-2xl border bg-white p-5 shadow-sm">
    <div className="flex items-start gap-3"><div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface-container-low text-lg font-black text-primary">{partner.profileImageUrl ? <img src={partner.profileImageUrl} alt="" className="h-full w-full rounded-full object-cover" /> : partner.name.slice(0, 1).toUpperCase()}</div><div className="min-w-0 flex-1"><Link className="font-black text-primary hover:underline" to={`/partners/${encodeURIComponent(partner.profileId)}`}>{partner.name}</Link><p className="text-sm text-secondary">{partner.roleLabel}</p></div><FollowButton id={partner.profileId}/></div>
    <div className="mt-4 flex flex-wrap gap-2">{partner.verified ? <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800">Verified</span> : null}{partner.trust?.state === 'new' ? <span className="rounded-full bg-surface-container-low px-2 py-1 text-xs font-bold">New to REALTIQ — building history</span> : partner.trust?.tier ? <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-bold capitalize">{partner.trust.tier} trust tier</span> : null}{partner.rating?.average !== null && partner.rating?.average !== undefined ? <span className="rounded-full bg-surface-container-low px-2 py-1 text-xs font-bold">{partner.rating.average.toFixed(1)} · {partner.rating.qualifyingReviewCount} reviews</span> : null}</div>
    <div className="mt-5 border-t pt-4"><h2 className="font-bold">{service.label}</h2><p className="mt-1 text-sm">{money(service.rateMinor, service.currency)} · {service.turnaroundHours} hour turnaround</p><p className="mt-1 text-sm text-secondary">Payment term: {service.paymentTerm.replaceAll('_', ' ')}</p>{service.observational ? <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs">Observational visit, not a technical inspection.</p> : null}{service.serviceAreas?.length ? <p className="mt-2 text-sm text-secondary">{service.serviceAreas.map((area) => area.name).join(', ')}</p> : null}</div>
    {!service.bookable ? <p className="mt-4 rounded-lg bg-surface-container-low p-3 text-sm">This service cannot be booked right now.</p> : null}
    {canRequest && service.bookable && service.serviceKey !== 'live_guided_video_tour' ? <div className="mt-4">{requested ? <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm">Your service request was created. Open your Partner Workspace to track it.</p> : <button type="button" onClick={() => setRequestOpen((open) => !open)} className="rounded-lg bg-primary px-4 py-2 font-bold text-on-primary">Request this service</button>}{requestOpen ? <form onSubmit={(event) => void submitRequest(event)} className="mt-3 space-y-3 rounded-lg border p-3"><p className="text-sm">Choose your current state so the service request can be matched. Your profile must be eligible and the service must cover your area.</p><LocationSuggestionInput label="Your state" level="state" value={stateText} onChange={(value) => { setStateText(value); setClientState(null); setRequestBody(null); }} onSelect={(value) => { setClientState(value); setStateText(value.name); setRequestBody(null); }} className="w-full rounded-lg border p-3" />{requestError ? <p role="alert" className="text-sm text-red-800">{requestError}</p> : null}<div className="flex flex-wrap gap-2"><button disabled={busy || !clientState} className="rounded-lg bg-primary px-3 py-2 text-sm font-bold text-on-primary disabled:opacity-50">{busy ? 'Requesting…' : requestBody && requestError ? 'Retry same request' : 'Send service request'}</button><button type="button" disabled={busy} onClick={() => { setRequestOpen(false); setRequestBody(null); setRequestError(''); }} className="rounded-lg border px-3 py-2 text-sm font-bold">Cancel</button></div><p className="text-xs text-secondary">For a live guided video tour, choose the service from a property page so the current property can be attached.</p></form> : null}</div> : null}
    <Link className="mt-auto inline-flex pt-5 font-bold text-primary hover:underline" to={`/partners/${encodeURIComponent(partner.profileId)}`}>View professional and service <span aria-hidden="true">→</span></Link>
  </article>;
}
