import { useState } from 'react';
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import LandlordPortalLayout from "../../../components/layout/LandlordPortalLayout";
import PropertyForm from "../../../components/property/PropertyForm";
import PropertyProjectAssociation from '../../../components/property/PropertyProjectAssociation';
import TitleDocumentManagement from '../../../components/title/TitleDocumentManagement';
import LoadingState from "../../../components/ui/LoadingState";
import ErrorState from "../../../components/ui/ErrorState";
import NotificationMessage from '../../../components/ui/NotificationMessage';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import { useProperties } from "../../../contexts/PropertiesContext";
import { useAsync } from "../../../hooks/useAsync";
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { ApiRequestError } from "../../../lib/axios";
import { propertyService, type UpdatePropertyPayload } from "../../../services/propertyService";
import { propertyRouteReference, type Property } from "../../../types";
import { propertyEditPatch } from '../../../utils/propertyEditPatch';
import { listingMediaReferences } from '../../../utils/listingMedia';
import { listingMediaEdit } from '../../../utils/listingMediaRemoval';
import type { UpdatePropertyRequest } from '../../../services/propertyService';
import { useAuth } from '../../../contexts/AuthContext';

const EditPropertyWorkspace = () => {
  const { updateProperty } = useProperties();
  const [hasConflict, setHasConflict] = useState(false);
  const [submissionError, setSubmissionError] = useState<ApiRequestError | null>(null);
  const [stepUpPhase, setStepUpPhase] = useState<'requesting' | 'starting' | 'checking' | null>(null);
  const stepUp = useBoundStepUp<Property>();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, execute } = useAsync(
    () => id ? propertyService.getPropertyOwnerDetail(id) : Promise.reject(new Error('Missing property reference.')),
    Boolean(id),
    id,
  );
  const property = data?.property;

  const handleSubmit = async (
    payload: UpdatePropertyPayload & { status?: string },
  ) => {
    setSubmissionError(null);
    if (!property) {
      toast.error("Property not found.");
      return undefined;
    }

    try {
      const changed = propertyEditPatch(property, payload);
      if (Object.keys(changed).length === 0) {
        toast.info('No changes to save.');
        return property;
      }
      const { media, ...otherChanges } = changed;
      const mediaEdit = media === undefined ? undefined :
        listingMediaEdit(property.media ?? [], media, property.canonicalFields, otherChanges.canonicalFieldMutations);
      const requestBody: UpdatePropertyRequest = { ...otherChanges,
        ...(mediaEdit ? { media: listingMediaReferences(mediaEdit.legacy),
          ...(mediaEdit.mutations.length ? { canonicalFieldMutations: mediaEdit.mutations } : {}) } : {}),
        ...(typeof property.version === 'number' ? { expectedVersion: property.version } : {}) };
      setStepUpPhase(requestBody.publicationAction === 'submit_for_review' ? 'requesting' : null);
      const propertyId = propertyRouteReference(property);
      const beginStepUp = async () => {
        setStepUpPhase('starting');
        const started = await stepUp.begin({
          method: 'PATCH',
          path: `/api/properties/${encodeURIComponent(propertyId)}`,
          body: requestBody,
          label: requestBody.publicationAction === 'submit_for_review' ? 'Submit these listing changes for review' : 'Save these property changes as a draft',
          execute: async (challengeId, exactBody) => {
            try {
              const updated = await updateProperty(propertyId, exactBody, challengeId);
              toast.success('Property updated successfully.');
              navigate('/dashboard/landlord/my-properties');
              return updated;
            } catch (error) {
              if (error instanceof ApiRequestError) setSubmissionError(error);
              throw error;
            }
          },
        });
        if (!started) setStepUpPhase(null);
      };

      try {
        const updated = await updateProperty(propertyId, requestBody);
        setStepUpPhase(null);
        toast.success("Property updated successfully");
        navigate("/dashboard/landlord/my-properties");
        return updated;
      } catch (raw) {
        if (raw instanceof ApiRequestError && raw.code === 'AUTH_STEP_UP_REQUIRED') {
          await beginStepUp();
          return undefined;
        }
        throw raw;
      }
    } catch (raw) {
      setStepUpPhase(null);
      if (raw instanceof ApiRequestError) setSubmissionError(raw);
      if (raw instanceof ApiRequestError && raw.status === 409 && raw.code !== 'LISTING_RESERVE_EXCEEDS_ASKING' && raw.code !== 'DECISION_POA_RESERVE_BOUND_REQUIRED') {
        setHasConflict(true);
        toast.error('This listing changed while you were editing. Review the latest owner details before saving again.');
        return undefined;
      }
      if (!(raw instanceof ApiRequestError && raw.code === 'AUTH_STEP_UP_REQUIRED')) toast.error(raw instanceof Error ? raw.message : 'Unable to save property changes.');
      throw raw;
    }
  };

  return (
    <>
    <LandlordPortalLayout active="my-properties" title="Edit Listing">
      <div className="p-8 lg:p-12 bg-surface min-h-screen">
        <header className="mb-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <nav className="flex items-center gap-2 mb-4 text-secondary text-xs font-semibold tracking-widest uppercase">
              <span>Properties</span>
              <span className="material-symbols-outlined text-[14px]">
                chevron_right
              </span>
              <span className="text-primary">Edit Listing</span>
            </nav>
            <h1 className="text-4xl font-extrabold text-primary tracking-tighter mb-2">
              {property?.title ?? "Edit Property"}
            </h1>
            <p className="text-secondary">
              {property
                ? `Editing property: ${propertyRouteReference(property)}`
                : "Loading property data..."}
            </p>
          </div>
          <button
            className="px-6 py-3 bg-surface-container-low text-on-surface font-semibold rounded-md hover:bg-surface-container transition-colors"
            type="button"
            onClick={() => navigate("/dashboard/landlord/my-properties")}
          >
            Back
          </button>
        </header>

        {error ? <ErrorState message={error} onRetry={() => void execute()} /> : null}
        <NotificationMessage kind="warning" message={hasConflict ? 'This listing changed elsewhere. Your draft is still here.' : null} actionLabel="Reload latest and discard draft" onAction={() => { setHasConflict(false); void execute(); }} />
        {stepUp.error && !stepUp.challenge ? <ErrorState message={stepUp.error} /> : null}
        {property && !error ? (
          <>
            <PropertyForm
              key={`${property._id}:${property.version ?? 'unversioned'}`}
              initialData={property}
              mode="edit"
              submissionError={submissionError}
              submitLabel="Save draft"
              allowSubmitForReview={!property.project}
              onSubmit={handleSubmit}
            />
            <TitleDocumentManagement propertyId={propertyRouteReference(property)} sold={property.status === 'sold'} />
            <PropertyProjectAssociation property={property} onChanged={async () => { await execute(); }} />
          </>
        ) : loading ? (
          <LoadingState label="Loading property..." />
        ) : !error ? <NotificationMessage message="The owner listing could not be loaded." actionLabel="Retry" onAction={() => void execute()} /> : null}
      </div>
    </LandlordPortalLayout>
    <StepUpDialog
      challenge={stepUp.challenge}
      busy={stepUp.busy}
      error={stepUp.error}
      status={!stepUp.challenge && (stepUp.busy || stepUpPhase !== null)
        ? stepUpPhase === 'checking'
          ? { title: 'Confirming listing changes', message: 'Your authenticator code is being checked. The listing update will continue automatically if it is accepted.' }
          : stepUpPhase === 'starting'
            ? { title: 'Preparing security confirmation', message: 'We’re preparing the authenticator confirmation for these listing changes.' }
            : { title: 'Submitting listing changes', message: 'Your listing update request is still being processed.' }
        : null}
      onCancel={() => { setStepUpPhase(null); stepUp.cancel(); }}
      onSubmit={async (code) => {
        setStepUpPhase('checking');
        const result = await stepUp.complete(code);
        if (!result.ok) setStepUpPhase(null);
        return result.ok;
      }}
    />
    </>
  );
};

const Editproperty = () => {
  const { activeProfile } = useAuth();
  return <EditPropertyWorkspace key={activeProfile?.id ?? 'no-profile'} />;
};

export default Editproperty;
