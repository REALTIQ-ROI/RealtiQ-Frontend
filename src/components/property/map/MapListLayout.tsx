import ModalPortal from '../../ui/ModalPortal';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { propertyRouteReference, type Property } from '../../../types';
import MediaPreview from '../MediaPreview';
import MobileMapListToggle, { type MapListView } from './MobileMapListToggle';
import PropertyMap from './PropertyMap';
import { useCanonicalFieldDictionary } from '../../../hooks/useCanonicalFieldDictionary';
import { effectiveCanonicalValue, fieldVocabularyOptions } from '../../../utils/propertyVocabulary';
import FxPriceDisplay from '../FxPriceDisplay';
import './portfolio-map-list.css';

interface Props {
  properties: Property[];
  detailsPath: (property: Property) => string;
  actions?: (property: Property) => ReactNode;
  children: ReactNode | ((properties: Property[]) => ReactNode);
  mapClassName?: string;
  portfolioLayout?: boolean;
}

const matchesSearch = (property: Property, query: string) =>
  !query || `${property.title} ${property.location} ${property.propertyType}`.toLowerCase().includes(query.toLowerCase());
const normalizedAvailability = (value: string) => value.trim().toLowerCase().replaceAll('_', ' ').replace(/\s+/g, ' ');
const matchesAvailability = (property: Property, selected: string, options: ReturnType<typeof fieldVocabularyOptions>) => {
  const selectedLabel = options.find((option) => option.value === selected)?.label ?? selected;
  const current = [property.status, effectiveCanonicalValue(property, 'availability')].filter((value): value is string => typeof value === 'string');
  return current.some((value) => normalizedAvailability(value) === normalizedAvailability(selected) || normalizedAvailability(value) === normalizedAvailability(selectedLabel));
};
const MapListLayout = ({ properties, detailsPath, actions, children, mapClassName = '', portfolioLayout = false }: Props) => {
  const { dictionary } = useCanonicalFieldDictionary();
  const [mobileView, setMobileView] = useState<MapListView>('list');
  const [desktopPortfolio, setDesktopPortfolio] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  const [fullscreen, setFullscreen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [propertyType, setPropertyType] = useState('');
  const [status, setStatus] = useState('');
  const [visibleProperties, setVisibleProperties] = useState<Property[]>(properties);
  const [fullscreenVisibleProperties, setFullscreenVisibleProperties] = useState<Property[]>(properties);
  const propertyTypeOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'propertyType'), dictionary), [dictionary]);
  const availabilityOptions = useMemo(() => fieldVocabularyOptions(dictionary?.fields.find((field) => field.key === 'availability'), dictionary).filter((option) => normalizedAvailability(option.label) !== 'not released'), [dictionary]);

  useEffect(() => {
    if (!portfolioLayout) return;
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => setDesktopPortfolio(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [portfolioLayout]);

  useEffect(() => {
    setVisibleProperties(properties);
  }, [properties]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!fullscreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => event.key === 'Escape' && setFullscreen(false);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [fullscreen]);

  const fullscreenProperties = useMemo(
    () => properties.filter((property) =>
      matchesSearch(property, debouncedQuery) &&
      (!propertyType || property.propertyType === propertyType) &&
      (!status || matchesAvailability(property, status, availabilityOptions)),
    ),
    [availabilityOptions, debouncedQuery, properties, propertyType, status],
  );
  const listProperties = useMemo(() => {
    if (!portfolioLayout) return visibleProperties;
    const visible = new Set(visibleProperties);
    // Keep listings without a usable pin accessible even when the map reports only markers.
    return properties.filter((property) => visible.has(property) || !(
      typeof property.coordinates?.lat === 'number' && Number.isFinite(property.coordinates.lat) && Math.abs(property.coordinates.lat) <= 90 &&
      typeof property.coordinates?.lng === 'number' && Number.isFinite(property.coordinates.lng) && Math.abs(property.coordinates.lng) <= 180
    ));
  }, [portfolioLayout, properties, visibleProperties]);
  const renderedChildren = typeof children === 'function' ? children(listProperties) : children;

  useEffect(() => {
    setFullscreenVisibleProperties(fullscreenProperties);
  }, [fullscreenProperties]);

  const fullscreenFilters = (
    <div className="mt-3 grid grid-cols-2 gap-2">
      <select aria-label="Filter by property type" value={propertyType} onChange={(event) => setPropertyType(event.target.value)} className="min-w-0 rounded-lg bg-surface-container-low px-2 py-2 text-xs outline-none" disabled={!dictionary}><option value="">All types</option>{propertyType && !propertyTypeOptions.some((option) => option.value === propertyType) ? <option value={propertyType}>Unavailable option: {propertyType}</option> : null}{propertyTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      <select aria-label="Filter by availability" value={status} onChange={(event) => setStatus(event.target.value)} className="min-w-0 rounded-lg bg-surface-container-low px-2 py-2 text-xs outline-none" disabled={!dictionary}><option value="">Any availability</option>{status && !availabilityOptions.some((option) => option.value === status) ? <option value={status}>Unavailable option: {status}</option> : null}{availabilityOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
    </div>
  );

  const resultCards = (
    <div className="space-y-3 p-3">
      {fullscreenVisibleProperties.length ? fullscreenVisibleProperties.map((property) => (
        <article key={propertyRouteReference(property)} className="flex gap-3 rounded-xl bg-white p-3 shadow-sm">
          <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-surface-container-low"><MediaPreview media={property.media?.[0]} alt={property.title} className="h-full w-full object-cover" /></div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-bold text-on-surface">{property.title}</h3>
            <p className="truncate text-xs text-secondary">{property.location}</p>
            <FxPriceDisplay amount={property.price} currency={property.currency} priceOnApplication={effectiveCanonicalValue(property, 'priceOnApplication') === true} className="mt-1 block text-sm font-black text-primary" amountClassName="block" detailClassName="text-[10px]" />
            {detailsPath(property) ? (
              <Link to={detailsPath(property)} className="mt-1 inline-block text-xs font-bold text-primary hover:underline">View Details</Link>
            ) : (
              <span className="mt-1 inline-block text-xs font-bold text-secondary">Reference pending</span>
            )}
          </div>
        </article>
      )) : <div className="p-8 text-center text-sm text-secondary">No properties match your search.</div>}
    </div>
  );

  return (
    <div className={portfolioLayout ? 'portfolio-map-list space-y-4' : 'space-y-4'}>
      <div className="flex items-center gap-3">
        <div className={portfolioLayout ? 'portfolio-view-toggle flex-1' : 'flex-1'}><MobileMapListToggle value={mobileView} onChange={setMobileView} /></div>
        <div className="flex flex-col items-stretch gap-2 sm:w-auto">
          <button type="button" onClick={() => setFullscreen(true)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-surface-container-low px-4 py-2.5 text-sm font-bold text-primary" aria-label="Open fullscreen property map"><span className="material-symbols-outlined text-lg">fullscreen</span><span className="hidden sm:inline">Fullscreen map</span><span className="sm:hidden">Fullscreen</span></button>
        </div>
      </div>
      <div className={portfolioLayout ? 'portfolio-map-panels' : 'lg:grid lg:grid-cols-[minmax(360px,1fr)_minmax(0,1.15fr)] lg:gap-6 lg:items-start'}>
        <div className={`${mobileView === 'map' ? 'block' : 'hidden'} ${portfolioLayout ? 'portfolio-map-pane' : 'lg:block lg:sticky lg:top-4'}`}>{(!portfolioLayout || desktopPortfolio || mobileView === 'map') && <PropertyMap properties={properties} detailsPath={detailsPath} actions={actions} portfolioViewport={portfolioLayout} className={`${portfolioLayout ? 'portfolio-map-canvas' : 'lg:h-[calc(100vh-8rem)]'} ${mapClassName}`} onVisiblePropertiesChange={setVisibleProperties} />}</div>
        <div className={`${mobileView === 'list' ? 'block' : 'hidden'} min-w-0 ${portfolioLayout ? 'portfolio-list-pane' : 'lg:block'}`}>
          {listProperties.length !== properties.length ? (
            <p className="mb-3 rounded-lg bg-surface-container-low px-4 py-3 text-xs font-semibold text-secondary">
              Showing {listProperties.length} {listProperties.length === 1 ? 'property' : 'properties'} {portfolioLayout ? 'for this map view, including any listings without a pin.' : 'visible in the current map view.'}
            </p>
          ) : null}
          {renderedChildren}
        </div>
      </div>

      {fullscreen ? (
        <ModalPortal><div className="fixed inset-0 z-[2000] bg-surface" role="dialog" aria-modal="true" aria-label="Fullscreen property map">
          <div className="absolute inset-0 lg:right-[360px]"><PropertyMap properties={fullscreenProperties} detailsPath={detailsPath} actions={actions} portfolioViewport={portfolioLayout} className="h-full min-h-0 rounded-none" onVisiblePropertiesChange={setFullscreenVisibleProperties} /></div>
          <button type="button" onClick={() => setFullscreen(false)} className="absolute right-3 top-3 z-[2100] flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-bold text-primary shadow-lg lg:right-[372px]" aria-label="Exit fullscreen map"><span className="material-symbols-outlined">close_fullscreen</span><span className="hidden sm:inline">Exit</span></button>
          <aside className="absolute bottom-0 right-0 top-0 hidden w-[360px] flex-col border-l border-outline-variant/20 bg-surface-container-low lg:flex">
            <div className="border-b border-outline-variant/20 bg-white p-4"><h2 className="font-bold text-on-surface">Visible properties ({fullscreenVisibleProperties.length})</h2><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search properties..." className="mt-3 w-full rounded-lg bg-surface-container-low px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20" autoFocus />{fullscreenFilters}</div>
            <div className="min-h-0 flex-1 overflow-y-auto">{resultCards}</div>
          </aside>
          <div className={`absolute inset-x-0 bottom-0 z-[2050] flex max-h-[70vh] flex-col rounded-t-2xl bg-surface shadow-2xl transition-transform lg:hidden ${sheetOpen ? 'translate-y-0' : 'translate-y-[calc(100%-64px)]'}`}>
            <button type="button" onClick={() => setSheetOpen((value) => !value)} className="flex min-h-16 items-center justify-between px-5" aria-expanded={sheetOpen}><span className="font-bold">{fullscreenVisibleProperties.length} visible properties</span><span className="material-symbols-outlined">{sheetOpen ? 'keyboard_arrow_down' : 'keyboard_arrow_up'}</span></button>
            <div className="border-t border-outline-variant/20 px-3 pb-2"><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search properties..." className="mt-3 w-full rounded-lg bg-surface-container-low px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/20" />{fullscreenFilters}</div>
            <div className="min-h-0 flex-1 overflow-y-auto">{resultCards}</div>
          </div>
        </div></ModalPortal>
      ) : null}
    </div>
  );
};

export default MapListLayout;
