import api from '../lib/axios';
import { validatePublicMediaBatch } from '../utils/projectMedia';
import type {
  MediaItem,
  ConstructionUpdate,
  ConstructionUpdateListResponse,
  ListingType,
  OffPlan,
  Property,
  PropertyApprovalStatus,
  PropertyCategory,
  PropertyCompletionStage,
  PropertyCoordinates,
  PropertyCurrency,
  PropertyFilters,
  PropertyDetail,
  ManagedPropertyDetail,
  PropertyPaymentType,
  PropertyStatus,
  PropertyType,
  ProjectUnit,
  TitleDocumentRecord,
  TitleDocumentPolicyMode,
  TitleDocumentType,
  TitleVerification,
  StructuredPropertyFacts,
} from '../types';
import { normalizePropertyPaymentTypes } from '../utils/propertyPaymentTypes';
import { canonicalCatalogueSearchParams } from '../utils/catalogueQuery';
import { readProjectPin } from '../utils/projectPin';

export type FeaturedPropertyResult = Partial<Property> & { _id: string; featured: boolean };

export interface TitleDocumentUploadMetadata {
  assetId: string;
  title?: string;
  documentType: TitleDocumentType;
  accessPolicy: {
    enabled?: boolean;
    mode: TitleDocumentPolicyMode;
  };
}

export interface ListingMediaReference {
  assetId: string;
  versionId: string;
  isCover: boolean;
  uploadSection?: string;
  caption?: string;
  altText?: string;
  source?: string;
  attribution?: string;
  capturedAt?: string;
  milestone?: string;
}

export interface CreatePropertyPayload {
  canonicalFields?: Record<string, unknown>;
  canonicalFieldMutations?: Array<{ field: string; operation: 'set' | 'set_null' | 'unset' | 'reset_to_inherit'; value?: unknown }>;
  canonicalUnitTypeId?: string;
  publicationAction?: 'save_draft';
  title?: string;
  price?: number;
  paymentTypes?: PropertyPaymentType[];
  location?: string;
  propertyType?: PropertyType | string;
  bedrooms?: number;
  bathrooms?: number;
  squareFeet?: number;
  structuredFacts?: StructuredPropertyFacts;
  description?: string;
  amenities?: string[];
  media?: MediaItem[];
  category?: PropertyCategory;
  completionStage?: PropertyCompletionStage;
  currency?: PropertyCurrency;
  coordinates?: PropertyCoordinates | null;
  status?: PropertyStatus;
  titleDocuments?: TitleDocumentUploadMetadata[];
  priceChangeReason?: string;
  projectId?: string;
  projectUnit?: ProjectUnit;
  listingType?: ListingType;
  offPlan?: OffPlan;
}

export type CreatePropertyRequest = Omit<CreatePropertyPayload, 'media'> & { media?: ListingMediaReference[] };

export interface UpdatePropertyPayload extends Omit<Partial<CreatePropertyPayload>, 'publicationAction'> {
  publicationAction?: 'save_draft' | 'submit_for_review';
  status?: PropertyStatus;
  featured?: boolean;
  expectedVersion?: number;
}

export type UpdatePropertyRequest = Omit<UpdatePropertyPayload, 'media'> & { media?: ListingMediaReference[] };

export interface ArchivePropertyRequest {
  expectedVersion?: number;
}

export interface PropertiesResponse {
  properties: Property[];
  total: number;
  page: number;
  limit: number;
  pages?: number;
  sort?: string;
  facets?: unknown;
  normalization?: { queryVersion: string; query: unknown; notices?: unknown[] };
  diagnostics?: unknown;
}

export interface MediaUploadResponse {
  profileId: string;
  media: MediaItem[];
  url?: string;
}

export interface CreatePropertyResponse {
  property: Property;
  titleDocuments?: TitleDocumentRecord[];
  titleVerifications?: TitleVerification[];
  titleDocumentSubmissionResults?: Array<{ documentId: string; state: 'submitted' | 'already_submitted' | 'submission_required' | 'content_validation_required' | string; verificationId?: string }>;
  riskDetected?: boolean;
  message?: string;
}

interface OwnedPropertiesResponse {
  properties: Property[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export type PropertyFiltersQuery = PropertyFilters;

export interface NearbyPropertySummary {
  _id?: string;
  publicReference?: string | null;
  title: string;
  coordinates?: PropertyCoordinates | null;
  locationPoint?: { type?: 'Point'; coordinates: [number, number] } | null;
  paymentTypes?: PropertyPaymentType[];
}

export interface PropertySaveResponse {
  message?: string;
  saves?: number;
  saved?: boolean;
}

export interface PropertyViewResponse {
  message?: string;
  views?: number;
}

export interface PropertyMapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
  zoom: number;
}

export interface PropertyMapFilters extends PropertyMapBounds {
  propertyType?: string;
  minPrice?: number;
  maxPrice?: number;
  bedrooms?: number;
  bathrooms?: number;
  status?: string;
  projectId?: string;
  projectSlug?: string;
  hasProject?: boolean;
  listingType?: ListingType;
  developmentStatus?: string;
  minConstructionProgress?: number;
  maxConstructionProgress?: number;
  completionBefore?: string;
  completionAfter?: string;
  installmentAvailable?: boolean;
  verified?: boolean;
  activityMetric?: 'market_interest' | 'views' | 'saves' | 'inquiries' | 'purchases';
  activityLevel?: 'low' | 'medium' | 'high' | 'very_high';
  activityPeriod?: '7d' | '30d' | '90d';
  page?: number;
  limit?: number;
}

export interface PropertyMapCluster {
  clusterId: string;
  lat: number;
  lng: number;
  propertyCount: number;
  minimumPrice: number;
  maximumPrice: number;
  averagePrice: number;
}

export type PropertyMapResponse =
  | (PropertyMapBounds & {
      mode: 'clusters';
      bounds: PropertyMapBounds;
      total: number;
      clusters: PropertyMapCluster[];
    })
  | (PropertyMapBounds & {
      mode: 'properties';
      bounds: PropertyMapBounds;
      total: number;
      returned: number;
      truncated?: boolean;
      page: number;
      limit: number;
      properties: Property[];
    });

export interface CanonicalMapProperty {
  _id: string;
  publicReference?: string;
  title?: string;
  locationPoint?: { type: 'Point'; coordinates: [number, number] };
  canonicalEffectiveFields?: { askingPrice?: number | null; currency?: string };
}

export interface CanonicalMapCluster {
  clusterId: string;
  lat: number;
  lng: number;
  propertyCount: number;
  sponsoredCount?: number;
  minimumPrice?: number | null;
  maximumPrice?: number | null;
}

interface CanonicalMapCommon {
  bounds: { north: number; south: number; east: number; west: number };
  zoom: number;
  total: number;
  facets: { categories?: Record<string, number>; propertyTypes?: Record<string, number>; [key: string]: unknown };
  sort: string;
  page: number;
  limit: number;
  normalization: { queryVersion: string; query: unknown; notices?: unknown[] };
}

export type CanonicalPropertyMapResponse =
  | (CanonicalMapCommon & { mode: 'properties'; properties: CanonicalMapProperty[]; truncated: boolean })
  | (CanonicalMapCommon & { mode: 'clusters'; clusters: CanonicalMapCluster[]; priceAggregateState?: 'configured' | 'fx_unconfigured' | string });

export interface PropertyPriceHistoryItem {
  _id: string;
  property: string;
  previousPrice: number;
  newPrice: number;
  currency: string;
  absoluteChange: number;
  percentageChange: number | null;
  changeType: 'increase' | 'decrease' | 'unchanged' | string;
  reason?: string;
  source?: string;
  effectiveAt: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PropertyPriceHistoryResponse {
  property: {
    id: string;
    publicReference?: string | null;
    title: string;
    currentPrice: number;
    currency: string;
  };
  summary: {
    initialPrice: number;
    currentPrice: number;
    absoluteChange: number;
    percentageChange: number | null;
    highestPrice: number;
    lowestPrice: number;
    numberOfChanges: number;
  };
  history: PropertyPriceHistoryItem[];
  total: number;
  page: number;
  limit: number;
}

export interface PropertyPriceHistoryChartResponse {
  propertyId: string;
  currency: string;
  series: Array<{ date: string; price: number }>;
}

export interface PropertyOwnerDetailResponse {
  property: ManagedPropertyDetail;
  titleDocuments?: TitleDocumentRecord[];
  titleDocumentEditPolicy?: string;
}

export interface PropertyApprovalDetailResponse {
  property: Property;
  policyReference?: string;
  policyPath?: string;
  titleDocumentStatus?: string;
  canApproveWithoutTitleDocument?: boolean;
  titleDocuments?: TitleDocumentRecord[];
}

export type PropertyApprovalInput =
  | { decision: 'approve' }
  | { decision: 'reject'; rejectionReason: string };

export interface ConstructionUpdateRequest {
  developmentStatus: string;
  progressPercentage: number;
  title: string;
  description?: string;
  reason?: string;
  media?: Array<MediaItem | ListingMediaReference>;
}

const normalizeProperty = <T extends Property>(property: T): T => {
  const point = property.locationPoint;
  const geoPin = point?.coordinates && (point.type === undefined || point.type === 'Point')
    ? readProjectPin({ longitude: point.coordinates[0], latitude: point.coordinates[1] }) : null;
  const canonicalPin = property.effectiveCanonicalFields ?? property.canonicalFields;
  const pin = readProjectPin(property.coordinates) ?? geoPin ?? readProjectPin(canonicalPin?.projectPin);
  return {
    ...property,
    ...(pin ? { coordinates: { lat: pin.latitude, lng: pin.longitude } } : {}),
    paymentTypes: normalizePropertyPaymentTypes(property.paymentTypes, property.price),
  } as T;
};

const normalizePropertiesResponse = (response: PropertiesResponse): PropertiesResponse => ({
  ...response,
  properties: response.properties.map(normalizeProperty),
});

export const propertyService = {
  async getProperties(filters?: PropertyFiltersQuery | URLSearchParams, signal?: AbortSignal): Promise<PropertiesResponse> {
    const params = canonicalCatalogueSearchParams(filters ?? {});
    const { data } = await api.get<PropertiesResponse>('/properties', { params, signal });
    return normalizePropertiesResponse(data);
  },

  async getCanonicalNearbyProperties(filters: PropertyFiltersQuery | URLSearchParams, signal?: AbortSignal): Promise<PropertiesResponse> {
    const params = canonicalCatalogueSearchParams(filters);
    const { data } = await api.get<PropertiesResponse>('/properties/map/nearby', { params, signal });
    return normalizePropertiesResponse(data);
  },

  async getMapProperties(filters: PropertyMapFilters, signal?: AbortSignal): Promise<PropertyMapResponse> {
    const params: Record<string, unknown> = { ...filters };
    delete params.featured;
    delete params.groupByProject;
    const { data } = await api.get<PropertyMapResponse>('/properties/map', { params, signal });
    if (data.mode === 'properties') {
      return { ...data, properties: data.properties.map(normalizeProperty) };
    }
    return data;
  },

  async getCanonicalMap(query: URLSearchParams, signal?: AbortSignal): Promise<CanonicalPropertyMapResponse> {
    const params = canonicalCatalogueSearchParams(query);
    params.set('queryVersion', 'canonical-v1');
    params.delete('mapActive');
    params.delete('page');
    params.set('page', '1');
    params.set('limit', '100');
    const requiredBounds = ['north', 'south', 'east', 'west', 'mapZoom'];
    for (const key of requiredBounds) {
      const values = params.getAll(key);
      if (new Set(values).size > 1) throw new Error(`Canonical map search has conflicting ${key} values.`);
      if (values.length > 1) {
        params.delete(key);
        params.set(key, values[0]);
      }
    }
    const hasCompleteBounds = requiredBounds.every((key) => {
      const value = params.get(key);
      return value !== null && value.trim() !== '' && Number.isFinite(Number(value));
    });
    if (!hasCompleteBounds) throw new Error('Canonical map search needs complete north, south, east, west and mapZoom values.');
    const { data } = await api.get<CanonicalPropertyMapResponse>('/properties/map', { params, signal });
    return data;
  },

  async listPublicProperties(filters?: PropertyFiltersQuery): Promise<PropertiesResponse> {
    return propertyService.getProperties(filters);
  },

  async getPropertyById(id: string): Promise<Property> {
    const { data } = await api.get<Property>(`/properties/${id}`);
    return normalizeProperty(data);
  },

  async getPublicProperty(publicReference: string): Promise<PropertyDetail> {
    const { data } = await api.get<PropertyDetail>(`/properties/${publicReference}`);
    return normalizeProperty(data);
  },

  async createProperty(payload: CreatePropertyPayload): Promise<Property> {
    const { data } = await api.post<CreatePropertyResponse>('/properties', payload);
    return normalizeProperty(data.property);
  },

  async createPropertyWithResponse(payload: CreatePropertyRequest, challengeId?: string): Promise<CreatePropertyResponse> {
    const { data } = challengeId
      ? await api.post<CreatePropertyResponse>('/properties', payload, { headers: { 'X-Step-Up-Challenge': challengeId } })
      : await api.post<CreatePropertyResponse>('/properties', payload);
    return { ...data, property: normalizeProperty(data.property) };
  },

  async getMyProperties(page = 1, limit = 20, activeOnly = false): Promise<PropertiesResponse> {
    const { data } = await api.get<PropertiesResponse | OwnedPropertiesResponse | Property[]>('/properties/mine', { params: { page, limit, ...(activeOnly ? { archive: 'active' } : {}) } });
    if (Array.isArray(data)) {
      return normalizePropertiesResponse({ properties: data, total: data.length, page: 1, limit: data.length });
    }
    const ownerResponse = data as OwnedPropertiesResponse & Partial<PropertiesResponse>;
    if (ownerResponse.pagination) {
      return normalizePropertiesResponse({
        ...ownerResponse,
        page: ownerResponse.pagination.page,
        limit: ownerResponse.pagination.limit,
        total: ownerResponse.pagination.total,
        pages: ownerResponse.pagination.pages,
      });
    }
    return normalizePropertiesResponse(ownerResponse as PropertiesResponse);
  },

  async updateProperty(id: string, payload: UpdatePropertyPayload | UpdatePropertyRequest, challengeId?: string): Promise<Property> {
    const { data } = challengeId
      ? await api.patch<Property>(`/properties/${encodeURIComponent(id)}`, payload, { headers: { 'X-Step-Up-Challenge': challengeId } })
      : await api.patch<Property>(`/properties/${encodeURIComponent(id)}`, payload);
    return normalizeProperty(data);
  },

  async deleteProperty(id: string, body: ArchivePropertyRequest, challengeId: string): Promise<unknown> {
    const { data } = await api.delete<unknown>(`/properties/${encodeURIComponent(id)}`, {
      data: body,
      headers: { 'X-Step-Up-Challenge': challengeId },
    });
    return data;
  },

  async attachPropertyToProject(
    propertyId: string,
    body: { projectId: string; projectUnit?: ProjectUnit; expectedVersion?: number },
    challengeId: string,
  ): Promise<{ property: Property; version: number }> {
    const { data } = await api.patch<{ property: Property; version: number }>(
      `/properties/${encodeURIComponent(propertyId)}/project`,
      body,
      { headers: { 'X-Step-Up-Challenge': challengeId } },
    );
    return { ...data, property: normalizeProperty(data.property) };
  },

  async detachPropertyFromProject(
    propertyId: string,
    body: { expectedVersion?: number },
    challengeId: string,
  ): Promise<{ property: Property; version: number }> {
    const { data } = await api.delete<{ property: Property; version: number }>(
      `/properties/${encodeURIComponent(propertyId)}/project`,
      { data: body, headers: { 'X-Step-Up-Challenge': challengeId } },
    );
    return { ...data, property: normalizeProperty(data.property) };
  },

  async createConstructionUpdate(propertyId: string, body: ConstructionUpdateRequest): Promise<{ update: ConstructionUpdate; property: Property }> {
    const { data } = await api.post<{ update: ConstructionUpdate; property: Property }>(
      `/properties/${propertyId}/construction-updates`,
      body,
    );
    return { ...data, property: normalizeProperty(data.property) };
  },

  async listConstructionUpdates(
    propertyId: string,
    query?: { page?: number; limit?: number; sort?: 'asc' | 'desc' },
  ): Promise<ConstructionUpdateListResponse> {
    const { data } = await api.get<ConstructionUpdateListResponse>(`/properties/${propertyId}/construction-updates`, { params: query });
    return data;
  },

  async completeOffPlanProperty(propertyId: string, body?: { convertToReady?: boolean }): Promise<{ property: Property }> {
    const { data } = await api.patch<{ property: Property }>(`/properties/${propertyId}/off-plan/complete`, body ?? {});
    return { property: normalizeProperty(data.property) };
  },

  async getPropertyOwnerDetail(id: string): Promise<PropertyOwnerDetailResponse> {
    const { data } = await api.get<PropertyOwnerDetailResponse>(`/properties/${encodeURIComponent(id)}/owner-detail`, {
      headers: { 'Cache-Control': 'no-store' },
    });
    return { ...data, property: normalizeProperty(data.property) };
  },

  async listPendingApprovalProperties(): Promise<PropertiesResponse> {
    const { data } = await api.get<PropertiesResponse | Property[]>('/properties/admin/pending-approval');
    return normalizePropertiesResponse(Array.isArray(data)
      ? { properties: data, total: data.length, page: 1, limit: data.length }
      : data);
  },

  async getPropertyApprovalDetail(id: string): Promise<PropertyApprovalDetailResponse> {
    const { data } = await api.get<PropertyApprovalDetailResponse>(`/properties/${id}/admin-review`);
    return { ...data, property: normalizeProperty(data.property) };
  },

  async updatePropertyApproval(
    id: string,
    input: PropertyApprovalInput,
    challengeId: string,
  ): Promise<{ property: Property; approvalStatus?: PropertyApprovalStatus; message?: string }> {
    const { data } = await api.patch<{ property: Property; approvalStatus?: PropertyApprovalStatus; message?: string }>(
      `/properties/${encodeURIComponent(id)}/approval`,
      input,
      { headers: { 'X-Step-Up-Challenge': challengeId } },
    );
    return { ...data, property: normalizeProperty(data.property) };
  },

  async toggleFeatured(id: string, featured: boolean, challengeId: string): Promise<FeaturedPropertyResult> {
    if (!challengeId) throw new Error('A fresh authenticator challenge is required to change featured placement.');
    if (!id || typeof featured !== 'boolean') throw new Error('A property ID and a boolean featured value are required.');
    const { data } = await api.patch<FeaturedPropertyResult | { property: FeaturedPropertyResult }>(`/properties/${encodeURIComponent(id)}/featured`, {
      featured,
    }, { headers: { 'X-Step-Up-Challenge': challengeId } });
    const property = 'property' in data ? data.property : data;
    if (property?._id !== id || typeof property.featured !== 'boolean') throw new Error('The updated featured status could not be confirmed. Refresh the property list.');
    return property;
  },

  async incrementView(id: string): Promise<PropertyViewResponse> {
    const { data } = await api.post<PropertyViewResponse>(`/properties/${id}/view`);
    return data;
  },

  async saveProperty(id: string): Promise<PropertySaveResponse> {
    const { data } = await api.post<PropertySaveResponse>(`/properties/${id}/save`);
    return data;
  },

  async getNearbyProperties(
    params: Required<Pick<PropertyCoordinates, 'lat' | 'lng'>> & { radius: number },
  ): Promise<NearbyPropertySummary[]> {
    const { data } = await api.get<NearbyPropertySummary[]>('/properties/map/nearby', { params });
    return data.map((property) => ({
      ...property,
      paymentTypes: normalizePropertyPaymentTypes(property.paymentTypes, 0),
    }));
  },

  async getPriceHistory(
    id: string,
    params?: { page?: number; limit?: number; startDate?: string; endDate?: string; sort?: 'asc' | 'desc' },
  ): Promise<PropertyPriceHistoryResponse> {
    const { data } = await api.get<PropertyPriceHistoryResponse>(`/properties/${id}/price-history`, { params });
    return data;
  },

  async getPriceHistoryChart(
    id: string,
    params?: { startDate?: string; endDate?: string },
  ): Promise<PropertyPriceHistoryChartResponse> {
    const { data } = await api.get<PropertyPriceHistoryChartResponse>(`/properties/${id}/price-history/chart`, { params });
    return data;
  },

  async uploadMedia(files: File[], onProgress?: (percent: number) => void, section?: string, profileId?: string): Promise<MediaUploadResponse> {
    const validationError = validatePublicMediaBatch(files);
    if (validationError) throw new Error(validationError);
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file));
    if (section) formData.append('section', section);
    const { data } = await api.post<MediaUploadResponse>('/media/upload', formData, {
      ...(profileId ? { headers: { 'X-Profile-ID': profileId } } : {}),
      onUploadProgress: (event) => {
        if (event.total && onProgress) {
          onProgress(Math.round((event.loaded * 100) / event.total));
        }
      },
    });

    if ('media' in data && Array.isArray(data.media)) {
      return data;
    }

    throw new Error('Media upload did not return the documented safe media array.');
  },

  async removeUnusedMedia(assetId: string, profileId: string): Promise<{ asset: { assetId: string; state: 'cleanup_pending' | 'deleted' } }> {
    const { data } = await api.delete(`/media/assets/${encodeURIComponent(assetId)}`, {
      headers: { 'X-Profile-ID': profileId },
    });
    return data;
  },

  // Legacy shim kept so existing callers continue to compile while they are migrated.
  async addProperty(_ownerId: string, payload: CreatePropertyPayload): Promise<Property> {
    return propertyService.createProperty(payload);
  },
};
