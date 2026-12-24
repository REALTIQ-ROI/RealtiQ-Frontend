import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import type { ManagedTitleDocument } from '../../../types';
import LandlordPortalLayout from '../../../components/layout/LandlordPortalLayout';
import PropertyGallery from '../../../components/property/PropertyGallery';
import OwnerPropertyDetailsSkeleton from '../../../components/property/OwnerPropertyDetailsSkeleton';
import TitleVerificationBadge from '../../../components/title/TitleVerificationBadge';
import TitleDocumentManagement from '../../../components/title/TitleDocumentManagement';
import { AttachedTitleDocuments } from '../../../components/title/AttachedTitleDocuments';
import ProtectedMediaSection from '../../../components/media/ProtectedMediaSection';
import PaymentTypeBadges from '../../../components/property/PaymentTypeBadges';
import ConstructionUpdateManager from '../../../components/property/ConstructionUpdateManager';
import VirtualTourManagement from '../../../components/virtualTour/VirtualTourManagement';
import SellerComparisonInsights from '../../../components/compare/SellerComparisonInsights';
import { useAuth } from '../../../contexts/AuthContext';
import { useAsync } from '../../../hooks/useAsync';
import { inquiryService } from '../../../services/inquiryService';
import { paymentService } from '../../../services/paymentService';
import { propertyService } from '../../../services/propertyService';
import { propertyRouteReference, resolveInquiryId, resolveInquiryProperties } from '../../../types';
import { normalizePropertyPaymentTypes } from '../../../utils/propertyPaymentTypes';
import { effectiveCanonicalValue, formatCanonicalArea } from '../../../utils/propertyVocabulary';

const formatRelativeDate = (date?: string) => {
  if (!date) return 'Recently';
  const delta = Date.now() - new Date(date).getTime();
  const hours = Math.max(1, Math.round(delta / (1000 * 60 * 60)));
  if (hours < 24) return `${hours}h ago`;
  return `${Math.max(1, Math.round(hours / 24))}d ago`;
};

const LandlordPropertyDetailsContent = ({ id }: { id?: string }) => {
  const { activeProfile } = useAuth();
  const [managedTitles, setManagedTitles] = useState<{ scope: string; documents: ManagedTitleDocument[] | null } | null>(null);
  const titleScope = `${activeProfile?.id ?? ''}:${id ?? ''}`;
  const { data: ownerDetail, loading: propertyLoading, error: propertyError, execute: refreshProperty } = useAsync(
    () => id ? propertyService.getPropertyOwnerDetail(id) : Promise.reject(new Error('Missing property reference.')),
    Boolean(id),
    id,
  );
  const { data: inquiries } = useAsync(() => inquiryService.getInquiries(), true);
  const { data: payments } = useAsync(() => paymentService.getPayments(), true);

  const property = ownerDetail?.property ?? null;
  const detailsLoading = propertyLoading || Boolean(id && !ownerDetail && !propertyError);
  const propertyReference = property ? propertyRouteReference(property) : '';

  const relatedInquiries = (inquiries ?? []).filter((item) => {
    const propertyRef = item.property;
    if (typeof propertyRef === 'string') {
      return propertyRef === property?._id || resolveInquiryProperties(item).some((selected) => (selected.id ?? selected._id) === property?._id);
    }
    return (propertyRef.id ?? propertyRef._id) === property?._id || resolveInquiryProperties(item).some((selected) => (selected.id ?? selected._id) === property?._id);
  });

  const relatedPayments = (payments ?? []).filter((item) => item.property?._id === property?._id);
  const latestInquiry = [...relatedInquiries].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0] ?? null;

  return (
    <LandlordPortalLayout
      active="my-properties"
      title="Property Details"
      topLeft={
        <div className="flex items-center gap-4">
          {detailsLoading ? <button type="button" disabled aria-label="Back to my properties" className="text-slate-400 opacity-50"><span className="material-symbols-outlined">arrow_back</span></button> : <Link to="/dashboard/landlord/my-properties" className="text-slate-400 hover:text-slate-900 transition-colors">
            <span className="material-symbols-outlined">arrow_back</span>
          </Link>}
          <h2 className="text-lg font-bold tracking-tight text-slate-900">Property Details</h2>
        </div>
      }
    >
      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
        {detailsLoading ? <OwnerPropertyDetailsSkeleton /> : propertyError ? (
          <div role="alert" className="rounded-lg bg-error-container p-4 text-sm text-on-error-container">{propertyError}<button type="button" onClick={() => void refreshProperty()} className="ml-3 font-bold underline">Retry</button></div>
        ) : !property ? (
          <div className="rounded-lg bg-surface-container-low p-4 text-sm text-secondary">Select a property from <Link to="/dashboard/landlord/my-properties" className="font-bold text-primary underline">My Properties</Link> to view its details.</div>
        ) : <>
        <div className="mb-12 flex flex-col md:flex-row justify-between items-end gap-6">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <span className="px-3 py-1 bg-green-100 text-green-700 text-[10px] font-black tracking-widest uppercase rounded-full">
                {property?.status === 'available' ? 'Active' : property?.status ?? 'Not Found'}
              </span>
              <span className="text-secondary text-sm font-medium">Private owner details</span>
              <TitleVerificationBadge summary={property?.titleVerification} fallbackStatus={property?.titleDocumentStatus} context="owner"
                attachedDocumentCount={ownerDetail?.titleDocuments?.length}
                documents={managedTitles?.scope === titleScope ? managedTitles.documents ?? undefined : undefined} />
            </div>
            <h1 className="text-4xl font-extrabold tracking-tighter text-slate-900 mb-2">
              {property?.title ?? 'Property not found'}
            </h1>
            <p className="text-secondary font-medium flex items-center gap-2">
              <span className="material-symbols-outlined text-sm">location_on</span>
              {property?.location ?? 'Select a property from your portfolio'}
            </p>
            {property ? <div className="mt-3"><PaymentTypeBadges paymentTypes={normalizePropertyPaymentTypes(property.paymentTypes, property.price)} /></div> : null}
          </div>
          <div className="flex gap-3 flex-wrap">
            {property?.approvalStatus === 'approved' && property.status !== 'not_released' ? <Link
              to={propertyReference ? `/properties/${propertyReference}` : '/properties'}
              className="px-6 py-3 bg-white border-2 border-slate-100 text-slate-900 font-bold rounded-lg hover:bg-slate-50 transition-all flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-lg">visibility</span>
              Preview Listing
            </Link> : <span className="rounded-lg bg-surface-container-low px-5 py-3 text-sm font-semibold text-secondary">Public preview becomes available after the listing is approved and released.</span>}
            <Link
              to={propertyReference ? `/dashboard/landlord/edit-property/${propertyReference}` : '/dashboard/landlord/my-properties'}
              className="px-6 py-3 bg-primary text-white font-bold rounded-lg hover:opacity-90 transition-all flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-lg">edit</span>
              Quick Edit
            </Link>
            <Link
              to={propertyReference ? `/dashboard/landlord/title-verifications?propertyId=${propertyReference}` : '/dashboard/landlord/title-verifications'}
              className="px-6 py-3 bg-surface-container-high text-slate-900 font-bold rounded-lg hover:bg-slate-200 transition-all flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-lg">verified</span>
              Verify Title
            </Link>
          </div>
        </div>

        {property?._id ? <SellerComparisonInsights key={`${activeProfile?.id ?? ''}:${property._id}`} propertyId={property._id} profileId={activeProfile?.id} /> : null}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-12">
          <div className="md:col-span-2 bg-surface-container-lowest p-8 rounded-xl flex flex-col justify-between min-h-[200px]">
            <div className="flex justify-between items-start">
              <p className="text-secondary text-xs font-bold uppercase tracking-wider">Total Views</p>
              <span className="text-green-600 text-xs font-bold bg-green-50 px-2 py-1 rounded">
                {property?.views ? `+${property.views}` : 'No view data'}
              </span>
            </div>
            <div>
              <p className="text-5xl font-black text-slate-900 tracking-tighter">{property?.views ?? 0}</p>
              <p className="text-slate-400 text-sm mt-2">Live property details</p>
            </div>
          </div>
          <div className="bg-white p-8 rounded-xl flex flex-col justify-between">
            <p className="text-secondary text-xs font-bold uppercase tracking-wider">Inquiries</p>
            <div>
              <p className="text-4xl font-black text-slate-900 tracking-tighter">{relatedInquiries.length}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {relatedInquiries.slice(0, 3).map((item) => (
                  <span key={resolveInquiryId(item)} className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold text-slate-600">
                    {item.status}
                  </span>
                ))}
                {relatedInquiries.length === 0 ? <span className="text-xs text-secondary">No inquiries yet</span> : null}
              </div>
            </div>
          </div>
          <div className="bg-primary-container p-8 rounded-xl flex flex-col justify-between text-white">
            <p className="text-white/60 text-xs font-bold uppercase tracking-wider">Payments</p>
            <div>
              <p className="text-4xl font-black text-white tracking-tighter">{relatedPayments.length}</p>
              <p className="text-white/40 text-xs mt-2">Latest activity: {formatRelativeDate(relatedPayments[0]?.createdAt)}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-8">
            <section aria-label="Property gallery" className="mb-8 space-y-3">
              <h2 className="text-xl font-bold text-slate-900">Property gallery</h2>
              <PropertyGallery property={property} autoPlay={false} showAllThumbnails />
            </section>

            <div className="mb-12 grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-6">
              <div className="bg-surface-container-low p-6 rounded-xl">
                <span className="material-symbols-outlined text-slate-400 mb-2">bed</span>
                <p className="text-slate-900 font-bold">{property?.bedrooms ?? 'Not provided'} Bedrooms</p>
                <p className="text-slate-500 text-xs">Live listing data</p>
              </div>
              <div className="bg-surface-container-low p-6 rounded-xl">
                <span className="material-symbols-outlined text-slate-400 mb-2">bathtub</span>
                <p className="text-slate-900 font-bold">{property?.bathrooms ?? 'Not provided'} Bathrooms</p>
                <p className="text-slate-500 text-xs">Live listing data</p>
              </div>
              <div className="bg-surface-container-low p-6 rounded-xl">
                <span className="material-symbols-outlined text-slate-400 mb-2">square_foot</span>
                <p className="text-slate-900 font-bold">{formatCanonicalArea(effectiveCanonicalValue(property, 'internalFloorArea'))}</p>
                <p className="text-slate-500 text-xs">Live listing data</p>
              </div>
            </div>

            <div className="prose prose-slate max-w-none">
              <p className="text-secondary leading-relaxed text-lg mb-6">
                {property?.description ?? 'No description has been published for this property.'}
              </p>

              {property?.amenities && property.amenities.length > 0 ? (
                <div className="mb-8">
                  <h4 className="text-slate-900 font-bold text-xl mb-4">Amenities</h4>
                  <div className="grid grid-cols-2 gap-3">
                    {property.amenities.map((amenity) => (
                      <div
                        key={amenity}
                        className="flex items-center gap-2 text-sm text-secondary bg-surface-container-low rounded-lg px-4 py-3"
                      >
                        <span className="material-symbols-outlined text-sm text-primary">check_circle</span>
                        {amenity}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="lg:col-span-4">
            <div className="sticky top-24 space-y-8">
              <div className="bg-white rounded-xl p-8 border border-slate-100 shadow-sm">
                <p className="text-secondary text-xs font-bold uppercase tracking-wider mb-2">Market Valuation</p>
                <div className="flex items-baseline gap-2 mb-6">
                  <h3 className="text-4xl font-black text-slate-900 tracking-tighter">{property?.price?.toLocaleString() ?? '0'}</h3>
                  <span className="text-slate-400 text-sm font-medium">NGN</span>
                </div>
                <div className="space-y-4 mb-8">
                  <div className="flex justify-between items-center py-3 border-b border-slate-50">
                    <span className="text-slate-500 text-sm">Listing Status</span>
                    <span className="text-slate-900 font-bold capitalize">{property?.status ?? 'N/A'}</span>
                  </div>
                  <div className="flex justify-between items-center py-3 border-b border-slate-50">
                    <span className="text-slate-500 text-sm">Saves</span>
                    <span className="text-slate-900 font-bold">{property?.saves ?? 0}</span>
                  </div>
                  <div className="flex justify-between items-center py-3">
                    <span className="text-slate-500 text-sm">Latest Inquiry</span>
                    <span className="text-green-600 font-bold">{latestInquiry ? latestInquiry.status : 'None'}</span>
                  </div>
                </div>
                <Link
                  to={propertyReference ? `/dashboard/landlord/edit-property/${propertyReference}` : '/dashboard/landlord/my-properties'}
                  className="block w-full bg-primary text-white font-black py-4 rounded-lg hover:opacity-90 transition-all text-center mb-4"
                >
                  Update Financials
                </Link>
                <button className="w-full bg-slate-50 text-slate-600 font-bold py-4 rounded-lg hover:bg-slate-100 transition-all" onClick={() => window.print()} type="button">
                  Download PDF Report
                </button>
              </div>

              <div className="bg-surface-container-low rounded-xl p-8">
                <h4 className="text-slate-900 font-bold mb-6">Related Inquiries</h4>
                <div className="flex flex-col gap-4">
                  {relatedInquiries.length > 0 ? (
                    relatedInquiries.slice(0, 3).map((item) => (
                      <Link
                        key={resolveInquiryId(item)}
                        to={`/dashboard/landlord/inquiry-details/${resolveInquiryId(item)}`}
                        className="p-4 bg-white rounded-lg hover:border-slate-200 transition-all border border-transparent"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="font-bold text-slate-900">{item.inquirer || 'REALTIQ user'}</p>
                            <p className="text-xs text-slate-500">{item.inquiryType}</p>
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-widest text-secondary">{item.status}</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-2">{formatRelativeDate(item.createdAt)}</p>
                      </Link>
                    ))
                  ) : (
                    <p className="text-sm text-secondary">No related inquiries available.</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        {property ? <ConstructionUpdateManager property={property} /> : null}
        {property ? <VirtualTourManagement propertyId={propertyReference} summary={property.virtualTour} providerOverride={property.virtualTourProviderOverride} version={property.version} onUpdated={() => { void refreshProperty(); }} /> : null}
        <AttachedTitleDocuments documents={ownerDetail?.titleDocuments} />
        {property ? <TitleDocumentManagement propertyId={propertyReference} sold={property.status === 'sold'}
          onDocumentsChange={documents => setManagedTitles({ scope: titleScope, documents })} /> : null}
        {property ? (
          <div className="mt-8 sm:mt-10">
            <ProtectedMediaSection resourceKind="property" resourceId={property._id} title={property.title ?? 'This property'} sellerMode property={property} onPropertyUpdated={() => { void refreshProperty(); }} />
          </div>
        ) : null}
        </>}
      </div>
    </LandlordPortalLayout>
  );
};

const LandlordPropertyDetails = () => {
  const { id } = useParams<{ id: string }>();
  const { activeProfile } = useAuth();
  return <LandlordPropertyDetailsContent key={`${activeProfile?.id ?? ''}:${id ?? ''}`} id={id} />;
};

export default LandlordPropertyDetails;
