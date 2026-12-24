import ProfileTrustBadge from '../trust/ProfileTrustBadge';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { titleDocumentService } from '../../services/titleDocumentService';
import { titleVerificationService } from '../../services/titleVerificationService';
import {
  propertyPublicReference,
  type Property,
  type PublicTitleDocument,
  type TitleDocumentReference,
  type PropertyTitleVerificationSummary,
} from '../../types';
import TitleVerificationBadge from '../title/TitleVerificationBadge';
import PaymentTypeBadges from './PaymentTypeBadges';
import OffPlanBadges from './OffPlanBadges';
import CompareToggle from '../compare/CompareToggle';
import { normalizePropertyPaymentTypes } from '../../utils/propertyPaymentTypes';
import { useCanonicalFieldDictionary } from '../../hooks/useCanonicalFieldDictionary';
import { effectiveCanonicalValue, fieldVocabularyLabel, formatCanonicalArea, vocabularyLabel } from '../../utils/propertyVocabulary';
import FxPriceDisplay from './FxPriceDisplay';

const formatCount = (value?: number, label = '') =>
  typeof value === 'number' && Number.isFinite(value) ? `${value.toLocaleString()}${label}` : 'N/A';

const PropertyCard = ({
  property,
  showSaveAction = false,
  showCompareAction = false,
  onSave,
  discovery = false,
}: {
  property: Property;
  showSaveAction?: boolean;
  showCompareAction?: boolean;
  onSave?: (property: Property) => void;
  discovery?: boolean;
}) => {
  const location = useLocation();
  const { isAuthenticated, activeProfile } = useAuth();
  const { dictionary } = useCanonicalFieldDictionary();
  const cover = property.media?.[0];
  const coverUrl = cover?.url;
  const isVideo = cover?.type === 'video';
  const routeReference = propertyPublicReference(property);
  const title = property.title || property.publicReference || 'Untitled property';
  const propertyLocation = property.location || [property.projectUnit?.block, property.projectUnit?.phase, property.projectUnit?.unitNumber].filter(Boolean).join(' - ') || 'Location unavailable';
  const typeLabel = fieldVocabularyLabel(dictionary, 'propertyType', property.propertyType) ?? vocabularyLabel(dictionary, 'propertyTypes', property.propertyType) ?? property.propertyType;
  const availabilityValue = effectiveCanonicalValue(property, 'availability') ?? property.status;
  const statusLabel = vocabularyLabel(dictionary, 'availabilityValues', availabilityValue) ?? fieldVocabularyLabel(dictionary, 'availability', availabilityValue);
  const publicStatusLabel = statusLabel?.trim().toLowerCase() === 'not released' ? undefined : statusLabel;
  const isSold = publicStatusLabel?.toLowerCase() === 'sold';
  const isAvailable = publicStatusLabel?.toLowerCase() === 'available';
  const priceOnApplication = effectiveCanonicalValue(property, 'priceOnApplication') === true;
  const areaValue = effectiveCanonicalValue(property, 'internalFloorArea');
  const paymentTypes = normalizePropertyPaymentTypes(property.paymentTypes, property.price ?? 0);
  const [fetchedTitleDocuments, setFetchedTitleDocuments] = useState<{
    propertyReference: string;
    documents: PublicTitleDocument[];
  } | null>(null);
  const [fetchedTitleSummary, setFetchedTitleSummary] = useState<{
    propertyReference: string;
    summary: PropertyTitleVerificationSummary;
  } | null>(null);
  const titleSummary = property.titleVerification ??
    (fetchedTitleSummary?.propertyReference === routeReference ? fetchedTitleSummary.summary : undefined);
  const titleDocuments: PublicTitleDocument[] | TitleDocumentReference[] | undefined =
    property.titleDocumentReferences?.length
      ? property.titleDocumentReferences
      : fetchedTitleDocuments?.propertyReference === routeReference
        ? fetchedTitleDocuments.documents
        : undefined;

  useEffect(() => {
    if (!routeReference || property.titleVerification?.status || property.titleDocumentStatus || property.titleDocumentReferences?.length) return;
    let active = true;
    titleVerificationService.getPropertyTitleVerification(routeReference)
      .then(({ titleVerification }) => {
        if (active) setFetchedTitleSummary({ propertyReference: routeReference, summary: titleVerification });
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [property.titleDocumentReferences?.length, property.titleDocumentStatus, property.titleVerification?.status, routeReference]);

  useEffect(() => {
    if (property.titleDocumentReferences?.length || !routeReference) return;
    const status = property.titleVerification?.status ?? property.titleDocumentStatus;
    if ((!isAuthenticated || activeProfile?.kind !== 'buyer') && (status === 'approved' || status === 'published')) return;
    // The public details page also loads document summaries when the listing
    // response omits them. Use the public route for visitors and other profiles.
    const request = isAuthenticated && activeProfile?.kind === 'buyer'
      ? titleDocumentService.listPublic(routeReference)
      : titleDocumentService.listVisitorDocuments(routeReference);

    let active = true;
    request
      .then((documents) => {
        if (active) {
          const visible = documents.filter(document => document.accessMode !== 'private' && document.verified !== false &&
            (document.verificationStatus === 'approved' || document.verificationStatus === 'published'));
          setFetchedTitleDocuments({ propertyReference: routeReference, documents: visible });
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [activeProfile?.id, activeProfile?.kind, isAuthenticated, property.titleDocumentReferences, property.titleDocumentStatus, property.titleVerification?.status, routeReference]);

  return (
    <article className={`group bg-surface-container-lowest rounded-xl overflow-hidden border border-outline-variant/10 hover:shadow-lg transition-shadow duration-300 ${discovery ? 'discovery-property-card' : ''}`}>
      {/* Image */}
      <div className="aspect-[4/3] overflow-hidden bg-surface-container-low relative">
        {coverUrl ? (
          isVideo ? (
            <video
              src={coverUrl}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
              muted
              playsInline
              preload="metadata"
            />
          ) : (
            <img
              loading="lazy"
              src={coverUrl}
              alt={title}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
            />
          )
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <span className="material-symbols-outlined text-4xl text-on-surface-variant/30">
              apartment
            </span>
          </div>
        )}

        {discovery && routeReference ? <Link to={`/properties/${routeReference}`} state={{ from: `${location.pathname}${location.search}`, discoveryFrom: (location.state as { discoveryFrom?: string } | null)?.discoveryFrom }} aria-label={`View ${title}`} className="absolute inset-0" /> : null}
        {discovery && property.media?.length ? <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-black/65 px-3 py-1 text-xs font-bold text-white">{property.media.filter((item) => item.type !== 'video').length} Photos{property.media.some((item) => item.type === 'video') ? ' · Video' : ''}</span> : null}
        {/* Badges */}
        <div className="absolute top-3 left-3 flex flex-col gap-1.5">
          {property.featured && (
            <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400 text-amber-900 text-[10px] font-black uppercase tracking-wide shadow">
              <span className="material-symbols-outlined text-xs">star</span>
              Featured
            </span>
          )}
          {publicStatusLabel ? <span
            className={`px-2 py-1 rounded-full text-[10px] font-black uppercase tracking-wide shadow ${
              isAvailable
                ? 'bg-green-500 text-white'
                : isSold
                  ? 'bg-gray-500 text-white'
                  : 'bg-surface-container-lowest text-on-surface'
            }`}
          >
              {publicStatusLabel}
          </span> : null}
          {property.currency ? (
            <span className="px-2 py-1 rounded-full text-[10px] font-black uppercase tracking-wide shadow bg-surface-container-lowest text-on-surface">
              {property.currency}
            </span>
          ) : null}
        </div>
        {showSaveAction && onSave ? (
          <button
            type="button"
            onClick={() => onSave(property)}
            className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/55 text-white text-[10px] font-black uppercase tracking-wide backdrop-blur-sm hover:bg-black/70 transition-colors"
          >
            <span className="material-symbols-outlined text-sm">bookmark_add</span>
            Save
          </button>
        ) : null}
      </div>

      {/* Body */}
      <div className="p-5 space-y-3">
        {discovery ? <div className="text-xl font-black"><FxPriceDisplay amount={property.price} currency={property.currency} priceOnApplication={priceOnApplication} /></div> : null}
        <div className="flex justify-between items-start gap-2">
          <div className="min-w-0">
            <h3
              className="font-bold text-base leading-tight text-on-surface truncate"
              style={{ fontFamily: 'Manrope, sans-serif' }}
            >
              {title}
            </h3>
            <p className="text-secondary text-xs mt-1 flex items-center gap-1 truncate">
              <span className="material-symbols-outlined text-xs shrink-0">location_on</span>
              {propertyLocation}
            </p>
          </div>
          {!discovery ? <span
            className="font-black text-base text-on-surface shrink-0"
            style={{ fontFamily: 'Manrope, sans-serif' }}
          >
            <FxPriceDisplay amount={property.price} currency={property.currency} priceOnApplication={priceOnApplication} />
          </span> : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {property.listingType === 'off_plan' ? <OffPlanBadges summary={property.offPlanSummary ?? property.offPlan} /> : null}
          <TitleVerificationBadge
            summary={titleSummary}
            fallbackStatus={property.titleDocumentStatus}
            context="public"
            documents={titleDocuments}
          />
          {property.featured ? (
            <span className="px-2 py-1 rounded-full bg-amber-400/15 text-amber-700 text-[10px] font-black uppercase tracking-wide">
              Featured
            </span>
          ) : null}
          {typeLabel ? <span className="px-2 py-1 rounded-full bg-surface-container-low text-on-surface text-[10px] font-black uppercase tracking-wide">{typeLabel}</span> : null}
          {property.category ? (
            <span className="px-2 py-1 rounded-full bg-surface-container-low text-on-surface text-[10px] font-black uppercase tracking-wide">
              {vocabularyLabel(dictionary, 'categories', property.category) ?? property.category}
            </span>
          ) : null}
          {property.completionStage ? (
            <span className="px-2 py-1 rounded-full bg-surface-container-low text-on-surface text-[10px] font-black uppercase tracking-wide">
              {fieldVocabularyLabel(dictionary, 'buildStage', property.completionStage) ?? property.completionStage}
            </span>
          ) : null}
          {property.project ? (
            <span className="px-2 py-1 rounded-full bg-primary/10 text-primary text-[10px] font-black uppercase tracking-wide">
              {property.project.name}
            </span>
          ) : null}
        </div>
        <ProfileTrustBadge trust={property.ownerProfile?.trust} kind={property.ownerProfile?.kind} />
        <PaymentTypeBadges paymentTypes={paymentTypes} />

        <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant pt-3 border-t border-outline-variant/20">
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-xs">bed</span>
            {formatCount(property.bedrooms)} Beds
          </span>
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-xs">bathtub</span>
            {formatCount(property.bathrooms)} Baths
          </span>
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-xs">square_foot</span>
            {formatCanonicalArea(areaValue)}
          </span>
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-xs">visibility</span>
            {property.views ?? 0}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-2">
          {showCompareAction ? <CompareToggle property={property} /> : null}
          {routeReference ? (
            <Link to={`/properties/${routeReference}`} state={{ from: `${location.pathname}${location.search}`, discoveryFrom: (location.state as { discoveryFrom?: string } | null)?.discoveryFrom }} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg text-sm font-bold text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              View details
              <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_forward</span>
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 text-sm font-bold text-secondary">Reference pending</span>
          )}
        </div>
      </div>
    </article>
  );
};

export default PropertyCard;
