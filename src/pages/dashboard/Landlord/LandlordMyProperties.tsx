import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import LandlordPortalLayout from '../../../components/layout/LandlordPortalLayout';
import MediaPreview from '../../../components/property/MediaPreview';
import MapListLayout from '../../../components/property/map/MapListLayout';
import { useAuth } from '../../../contexts/AuthContext';
import { useProperties } from '../../../contexts/PropertiesContext';
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { propertyService, type PropertiesResponse } from '../../../services/propertyService';
import type { Property } from '../../../types';
import { propertyDisplayReference, propertyRouteReference } from '../../../types';
import { isVerifiedOwner } from '../../../utils/landlordPropertyAccess';
import { clearPropertyWizardDraft, readPropertyWizardDraft } from '../../../components/property/propertyWizardDraft';

const statusConfig = {
  available: { label: 'Available', className: 'bg-emerald-100 text-emerald-800' },
  under_offer: { label: 'Under offer', className: 'bg-amber-100 text-amber-800' },
  sold: { label: 'Sold', className: 'bg-slate-100 text-slate-800' },
  not_released: { label: 'Not released', className: 'bg-slate-100 text-slate-800' },
};

const approvalLabel = (status?: string) => {
  if (!status) return 'Review status unavailable';
  if (status === 'draft') return 'Private draft';
  if (status === 'approved') return 'Approved';
  if (status === 'pending_review') return 'Pending admin approval';
  if (status === 'rejected') return 'Listing rejected';
  return status.replace('_', ' ');
};

const askingPriceLabel = (property: Property) => {
  if (property.canonicalFields?.priceOnApplication === true) return 'Price on application';
  if (typeof property.price !== 'number' || !Number.isFinite(property.price) || !property.currency) return 'Asking price unavailable';
  try {
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency: property.currency, maximumFractionDigits: 0 }).format(property.price);
  } catch {
    return 'Asking price unavailable';
  }
};

const LandlordMyProperties = () => {
  const { user, token, activeProfile } = useAuth();
  const canAddProperty = isVerifiedOwner(user, activeProfile);
  const { deleteProperty } = useProperties();
  const archiveStepUp = useBoundStepUp<void>();
  const [page, setPage] = useState(1);
  const [pageResponse, setPageResponse] = useState<PropertiesResponse>({ properties: [], page: 1, limit: 20, total: 0 });
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const pageRequest = useRef(0);
  const [activeFilter, setActiveFilter] = useState<'all' | 'available' | 'sold'>('all');
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const localScope = user && activeProfile ? [user._id, activeProfile.id, 'create', 'listing'].join(':') : null;
  const [, refreshLocalDraft] = useState(0);
  const localDraftAvailable = Boolean(localScope && readPropertyWizardDraft(localScope));

  const clearLocalProgress = async () => {
    if (!localScope) return;
    const result = await Swal.fire({ title: 'Clear local progress?', text: 'This removes the unfinished listing form from this device. Saved listings on REALTIQ remain.', icon: 'warning', showCancelButton: true, confirmButtonText: 'Clear local progress', cancelButtonText: 'Cancel' });
    if (!result.isConfirmed) return;
    clearPropertyWizardDraft(localScope);
    refreshLocalDraft(value => value + 1);
    void Swal.fire({ title: 'Local progress cleared', icon: 'success' });
  };

  useEffect(() => {
    const requestId = ++pageRequest.current;
    setListLoading(true);
    setListError(null);
    if (!user || !activeProfile || !token) {
      setPageResponse({ properties: [], page, limit: 20, total: 0 });
      setListLoading(false);
      return;
    }
    void propertyService.getMyProperties(page, 20, true)
      .then((response) => { if (requestId === pageRequest.current) setPageResponse(response); })
      .catch((raw: unknown) => { if (requestId === pageRequest.current) setListError(raw instanceof Error ? raw.message : 'Unable to load your property inventory.'); })
      .finally(() => { if (requestId === pageRequest.current) setListLoading(false); });
    return () => { pageRequest.current += 1; };
  }, [activeProfile?.id, page, refreshKey, token, user?._id]);

  const pageCount = Math.max(1, pageResponse.pages ?? Math.ceil(pageResponse.total / Math.max(pageResponse.limit, 1)));
  useEffect(() => {
    if (!listLoading && page > pageCount) setPage(pageCount);
  }, [listLoading, page, pageCount]);

  const myProperties = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return pageResponse.properties.filter((item) => {
      const matchesStatus = activeFilter === 'all' || item.status === activeFilter;
      const matchesQuery = !needle || `${item.title} ${item.location} ${item.propertyType}`.toLowerCase().includes(needle);
      return matchesStatus && matchesQuery;
    });
  }, [activeFilter, pageResponse.properties, query]);

  const handleArchive = async (property: Property) => {
    const id = propertyRouteReference(property);
    if (!id) return;
    const result = await Swal.fire({
      title: property.approvalStatus === 'draft' ? 'Remove saved draft?' : 'Archive Property?',
      text: property.approvalStatus === 'draft' ? 'This archives the saved draft on REALTIQ. Historical records are retained.' : 'The listing will be archived and historical references will be retained. Sold or transaction-linked listings may be ineligible.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Continue to security check',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6b7280',
      reverseButtons: true,
    });
    if (!result.isConfirmed) return;
    let current = property;
    if (property.approvalStatus === 'draft') {
      try {
        current = (await propertyService.getPropertyOwnerDetail(id)).property;
        if (current.approvalStatus !== 'draft' || !Number.isSafeInteger(current.version)) {
          await Swal.fire({ title: 'Draft changed', text: 'Refresh the listing before removing it.', icon: 'warning' });
          setRefreshKey(value => value + 1);
          return;
        }
      } catch (error) {
        await Swal.fire({ title: 'Could not check draft', text: error instanceof Error ? error.message : 'Please try again.', icon: 'error' });
        return;
      }
    }
    const body = typeof current.version === 'number' ? { expectedVersion: current.version } : {};
    await archiveStepUp.begin({
      method: 'DELETE',
      path: `/api/properties/${encodeURIComponent(id)}`,
      body,
      label: `Archive listing ${propertyDisplayReference(property)}`,
      execute: (challengeId, exactBody) => deleteProperty(id, exactBody, challengeId),
    });
  };

  const finishArchive = async (code: string): Promise<boolean> => {
    const result = await archiveStepUp.complete(code);
    if (!result.ok) return false;
    Swal.fire({ title: 'Property archived', text: 'The listing was archived. Historical references remain available where authorized.', icon: 'success' });
    setRefreshKey((value) => value + 1);
    return true;
  };

  return (
    <>
    <LandlordPortalLayout
      active="my-properties"
      title="My Properties"
      topLeft={
        <div className="relative">
          <span className="absolute inset-y-0 left-3 flex items-center text-slate-400">
            <span className="material-symbols-outlined text-xl">search</span>
          </span>
          <input
            className="bg-surface-container-low border-none rounded-full pl-10 pr-4 py-1.5 text-sm w-64 focus:ring-2 focus:ring-surface-tint/20 transition-all outline-none"
            placeholder="Search this page..."
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      }
      topRight={
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-4">
            <Link to="/dashboard/landlord/inquiries" className="text-slate-500 hover:text-slate-900 transition-colors relative">
              <span className="material-symbols-outlined">notifications</span>
              <span className="absolute top-0 right-0 w-2 h-2 bg-error rounded-full border-2 border-white" />
            </Link>
            <Link to="/dashboard/landlord/settings" className="text-slate-500 hover:text-slate-900 transition-colors">
              <span className="material-symbols-outlined">settings</span>
            </Link>
          </div>
          <div className="h-8 w-[1px] bg-slate-200" />
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold text-slate-900 text-right hidden sm:block">
              {user?.name ?? 'Owner'}
              <br />
              <span className="font-medium text-slate-500">Portfolio Manager</span>
            </span>
            <div className="w-10 h-10 rounded-full bg-slate-300 border-2 border-white shadow-sm flex items-center justify-center font-bold text-slate-600 text-sm">
              {user?.name?.charAt(0) ?? 'L'}
            </div>
          </div>
        </div>
      }
    >
      <main className="min-w-0 p-4 sm:p-6 lg:p-8">
        {archiveStepUp.error && !archiveStepUp.challenge ? <p role="alert" className="mb-5 rounded-lg bg-error-container p-4 text-sm text-on-error-container">{archiveStepUp.error}</p> : null}
        <div className="mb-10">
          <div className="flex items-center gap-2 text-label text-secondary mb-2">
            <span className="uppercase tracking-widest text-[10px]">Portal</span>
            <span className="material-symbols-outlined text-xs">chevron_right</span>
            <span className="uppercase tracking-widest text-[10px] text-primary font-bold">My Properties</span>
          </div>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="text-4xl font-extrabold tracking-tighter text-slate-900 mb-2">Property Portfolio</h1>
              <p className="text-secondary max-w-md">
                Manage your architectural collection, track occupancy, and monitor performance across all active listings.
              </p>
            </div>
            <Link
              to={canAddProperty ? '/dashboard/landlord/add-property' : '/dashboard/landlord/settings/verification'}
              className="flex items-center gap-2 bg-primary text-on-primary px-6 py-3 rounded-md font-bold transition-transform active:scale-95 shadow-lg shadow-black/10"
            >
              <span className="material-symbols-outlined text-xl">{canAddProperty ? 'add' : 'verified_user'}</span>
              <span>{canAddProperty ? 'List New Property' : 'Complete Verification to List'}</span>
            </Link>
          </div>
        </div>
        {localDraftAvailable ? <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-4 text-sm">
          <p>Unfinished listing progress is saved on this device.</p>
          <div className="flex flex-wrap gap-3"><Link className="font-bold text-primary underline" to="/dashboard/landlord/add-property">Resume form</Link><button type="button" className="font-bold text-error" onClick={() => void clearLocalProgress()}>Clear local progress</button></div>
        </div> : null}

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-container-lowest p-4 text-sm">
          <p className="text-secondary">{pageResponse.total} listing{pageResponse.total === 1 ? '' : 's'} in this profile · page {pageResponse.page} of {pageCount}</p>
          {listLoading ? <span role="status" className="text-secondary">Loading inventory…</span> : null}
        </div>
        {listError ? <div role="alert" className="mb-5 rounded-lg bg-error-container p-4 text-sm text-on-error-container">{listError}<button type="button" className="ml-3 font-bold underline" onClick={() => setRefreshKey((value) => value + 1)}>Retry</button></div> : null}

        <div className="bg-white p-4 rounded-xl mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveFilter('all')}
              className={`px-4 py-2 text-sm font-bold rounded-full flex items-center gap-2 ${
                activeFilter === 'all' ? 'bg-secondary-fixed text-on-secondary-fixed' : 'hover:bg-surface-container-low text-secondary'
              }`}
            >
              All <span className="bg-white/40 px-2 rounded-full text-[10px]">{pageResponse.total}</span>
            </button>
            <button
              onClick={() => setActiveFilter('available')}
              className={`px-4 py-2 text-sm font-medium rounded-full transition-colors ${
                activeFilter === 'available' ? 'bg-secondary-fixed text-on-secondary-fixed font-bold' : 'hover:bg-surface-container-low text-secondary'
              }`}
            >
              Active
            </button>
            <button
              onClick={() => setActiveFilter('sold')}
              className={`px-4 py-2 text-sm font-medium rounded-full transition-colors ${
                activeFilter === 'sold' ? 'bg-secondary-fixed text-on-secondary-fixed font-bold' : 'hover:bg-surface-container-low text-secondary'
              }`}
            >
              Sold
            </button>
          </div>
          <div className="flex items-center gap-3">
            <button
              className="p-2 hover:bg-surface-container-low rounded-lg text-secondary transition-colors"
              type="button"
              onClick={() => {
                setActiveFilter('all');
                setQuery('');
              }}
              title="Reset filters"
            >
              <span className="material-symbols-outlined">filter_list</span>
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'grid' ? 'bg-surface-container-high text-primary' : 'hover:bg-surface-container-low text-secondary'}`}
              type="button"
            >
              <span className="material-symbols-outlined">grid_view</span>
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'list' ? 'bg-surface-container-high text-primary' : 'hover:bg-surface-container-low text-secondary'}`}
              type="button"
            >
              <span className="material-symbols-outlined">list</span>
            </button>
          </div>
        </div>

        {!listError ? <MapListLayout
          portfolioLayout
          properties={myProperties}
          detailsPath={(property) => {
            const reference = propertyRouteReference(property);
            return reference ? `/dashboard/landlord/property-details/${reference}` : '/dashboard/landlord/my-properties';
          }}
          actions={(property) => (
            <>
              <Link className="rounded-lg bg-surface-container-low px-3 py-2 text-xs font-bold text-primary" to={`/dashboard/landlord/edit-property/${propertyRouteReference(property)}`}>Edit</Link>
              <button type="button" className="rounded-lg bg-error-container px-3 py-2 text-xs font-bold text-error" disabled={archiveStepUp.busy || Boolean(archiveStepUp.challenge)} onClick={() => void handleArchive(property)}>{property.approvalStatus === 'draft' ? 'Remove saved draft' : 'Archive'}</button>
            </>
          )}
        >
        {(visibleProperties) => (
        <div className="bg-white rounded-xl overflow-x-auto">
          {viewMode === 'list' ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low">
                  <th className="px-6 py-4 text-label text-secondary font-bold text-[11px] uppercase tracking-widest">Property Details</th>
                  <th className="px-6 py-4 text-label text-secondary font-bold text-[11px] uppercase tracking-widest">Availability & Review</th>
                  <th className="px-6 py-4 text-label text-secondary font-bold text-[11px] uppercase tracking-widest">Asking Price</th>
                  <th className="px-6 py-4 text-label text-secondary font-bold text-[11px] uppercase tracking-widest text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {visibleProperties.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-16 text-center text-secondary text-sm">
                      {myProperties.length ? 'No properties are visible in the current map view.' : 'No listings on this page match the current filters.'}
                    </td>
                  </tr>
                ) : (
                  visibleProperties.map((property) => {
                    const cfg = statusConfig[property.status] ?? statusConfig.available;
                    return (
                      <tr key={propertyRouteReference(property)} className="group hover:bg-surface-bright transition-colors">
                        <td className="px-6 py-5">
                          <div className="flex items-center gap-4">
                            <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-200 flex-shrink-0">
                              <MediaPreview media={property.media?.[0]} alt={property.title} className="w-full h-full object-cover" />
                            </div>
                            <div>
                              <h3 className="font-bold text-slate-900 group-hover:text-primary transition-colors">{property.title}</h3>
                              <p className="text-sm text-secondary">{property.location}</p>
                              <p className="mt-1 text-xs font-semibold text-secondary">{propertyDisplayReference(property)}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-5">
                          <div className="space-y-2">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${cfg.className}`}>
                              {cfg.label}
                            </span>
                            <span className="block text-xs font-semibold text-secondary">{approvalLabel(property.approvalStatus)}</span>
                          </div>
                        </td>
                        <td className="px-6 py-5">
                          <span className="font-black text-slate-900">{askingPriceLabel(property)}</span>
                          <p className="text-[10px] text-secondary font-medium uppercase mt-0.5">Asking price</p>
                        </td>
                        <td className="px-6 py-5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Link
                              className="p-2 text-secondary hover:text-primary hover:bg-surface-container-low rounded-lg transition-all"
                              title="View"
                              to={`/dashboard/landlord/property-details/${propertyRouteReference(property)}`}
                            >
                              <span className="material-symbols-outlined text-xl">visibility</span>
                            </Link>
                            <Link
                              className="p-2 text-secondary hover:text-primary hover:bg-surface-container-low rounded-lg transition-all"
                              title="Edit"
                              to={`/dashboard/landlord/edit-property/${propertyRouteReference(property)}`}
                            >
                              <span className="material-symbols-outlined text-xl">edit</span>
                            </Link>
                            <button
                              className="p-2 text-secondary hover:text-error hover:bg-error-container/20 rounded-lg transition-all"
                              title={property.approvalStatus === 'draft' ? 'Remove saved draft' : 'Archive listing'}
                              aria-label={property.approvalStatus === 'draft' ? 'Remove saved draft' : 'Archive listing'}
                              disabled={archiveStepUp.busy || Boolean(archiveStepUp.challenge)}
                              onClick={() => void handleArchive(property)}
                              type="button"
                            >
                              <span className="material-symbols-outlined text-xl">archive</span>
                              {property.approvalStatus === 'draft' ? <span className="text-xs font-bold">Remove draft</span> : null}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <div className="owner-property-grid">
              {visibleProperties.length === 0 ? (
                <div className="col-span-full py-16 text-center text-secondary text-sm">
                          {myProperties.length ? 'No properties are visible in the current map view.' : 'No listings on this page match the current filters.'}
                </div>
              ) : (
                visibleProperties.map((property) => {
                  const cfg = statusConfig[property.status] ?? statusConfig.available;
                  return (
                    <div key={propertyRouteReference(property)} className="group min-w-0 bg-surface-container-lowest rounded-xl overflow-hidden">
                      <div className="aspect-[16/10] bg-slate-200">
                        <MediaPreview media={property.media?.[0]} alt={property.title} className="w-full h-full object-cover" />
                      </div>
                      <div className="p-5 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 basis-40 break-words">
                            <h3 className="font-bold text-slate-900 group-hover:text-primary transition-colors">{property.title}</h3>
                            <p className="text-sm text-secondary">{property.location}</p>
                            <p className="mt-1 text-xs font-semibold text-secondary">{propertyDisplayReference(property)}</p>
                          </div>
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${cfg.className}`}>
                            {cfg.label}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-secondary">{approvalLabel(property.approvalStatus)}</p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-secondary">
                          <span>{property.bedrooms} Beds</span>
                          <span>{property.bathrooms} Baths</span>
                          <span>{askingPriceLabel(property)}</span>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-2">
                          <Link
                            className="p-2 text-secondary hover:text-primary hover:bg-surface-container-low rounded-lg transition-all"
                            title="View"
                            to={`/dashboard/landlord/property-details/${propertyRouteReference(property)}`}
                          >
                            <span className="material-symbols-outlined text-xl">visibility</span>
                          </Link>
                          <Link
                            className="p-2 text-secondary hover:text-primary hover:bg-surface-container-low rounded-lg transition-all"
                            title="Edit"
                            to={`/dashboard/landlord/edit-property/${propertyRouteReference(property)}`}
                          >
                            <span className="material-symbols-outlined text-xl">edit</span>
                          </Link>
                          <button
                            className="p-2 text-secondary hover:text-error hover:bg-error-container/20 rounded-lg transition-all"
                            title={property.approvalStatus === 'draft' ? 'Remove saved draft' : 'Archive listing'}
                            aria-label={property.approvalStatus === 'draft' ? 'Remove saved draft' : 'Archive listing'}
                            disabled={archiveStepUp.busy || Boolean(archiveStepUp.challenge)}
                            onClick={() => void handleArchive(property)}
                            type="button"
                          >
                            <span className="material-symbols-outlined text-xl">archive</span>
                            {property.approvalStatus === 'draft' ? <span className="text-xs font-bold">Remove draft</span> : null}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-container px-6 py-5">
            <p className="text-xs font-medium text-secondary">Showing {pageResponse.total ? (pageResponse.page - 1) * pageResponse.limit + 1 : 0}–{Math.min(pageResponse.page * pageResponse.limit, pageResponse.total)} of {pageResponse.total} listings</p>
            <div className="flex items-center gap-3">
              <label className="text-xs text-secondary">Page <input aria-label="Inventory page" type="number" min={1} max={pageCount} value={page} onChange={(event) => { const next = Number(event.target.value); if (Number.isInteger(next) && next >= 1 && next <= pageCount) setPage(next); }} className="ml-1 w-16 rounded border border-outline-variant/30 px-2 py-1 text-center text-sm text-on-surface" /></label>
              <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={listLoading || page <= 1} className="rounded-lg border border-outline-variant/30 px-3 py-2 text-sm font-bold disabled:opacity-50">Previous</button>
              <button type="button" onClick={() => setPage((current) => Math.min(pageCount, current + 1))} disabled={listLoading || page >= pageCount} className="rounded-lg border border-outline-variant/30 px-3 py-2 text-sm font-bold disabled:opacity-50">Next</button>
            </div>
          </div>
        </div>
        )}
        </MapListLayout> : null}
      </main>

      <footer className="mt-auto p-8 text-center">
        <p className="text-[10px] text-secondary font-medium uppercase tracking-[0.2em]">RealtIQ © 2026</p>
      </footer>

      <Link
        to={canAddProperty ? '/dashboard/landlord/add-property' : '/dashboard/landlord/settings/verification'}
        aria-label={canAddProperty ? 'Add property' : 'Complete verification to add property'}
        className="fixed bottom-8 right-8 w-14 h-14 bg-primary text-on-primary rounded-full shadow-2xl flex items-center justify-center md:hidden z-50"
      >
        <span className="material-symbols-outlined">{canAddProperty ? 'add' : 'verified_user'}</span>
      </Link>
    </LandlordPortalLayout>
    <StepUpDialog challenge={archiveStepUp.challenge} busy={archiveStepUp.busy} error={archiveStepUp.error} onCancel={archiveStepUp.cancel} onSubmit={finishArchive} />
    </>
  );
};

export default LandlordMyProperties;
