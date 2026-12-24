import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import StepUpDialog from '../../../components/auth/StepUpDialog';
import LandlordPortalLayout from '../../../components/layout/LandlordPortalLayout';
import ErrorState from '../../../components/ui/ErrorState';
import NotificationMessage from '../../../components/ui/NotificationMessage';
import { clearPropertyWizardDraft } from '../../../components/property/propertyWizardDraft';
import PropertyForm, { type PropertyFormPayload } from '../../../components/property/PropertyForm';
import { useBoundStepUp } from '../../../hooks/useBoundStepUp';
import { ApiRequestError } from '../../../lib/axios';
import { useAuth } from '../../../contexts/AuthContext';
import { useProperties } from '../../../contexts/PropertiesContext';
import type { CreatePropertyRequest, CreatePropertyResponse } from '../../../services/propertyService';
import { listingMediaReferences } from '../../../utils/listingMedia';
import type { Property } from '../../../types';
import { propertyService } from '../../../services/propertyService';
import { titleUploadService } from '../../../services/titleUploadService';
import type { TitleStagingRecovery } from '../../../components/title/TitleDocumentStaging';
import { isVerifiedOwner } from '../../../utils/landlordPropertyAccess';

const AddProperty = () => {
  const { user, activeProfile } = useAuth();
  const requestedProjectId = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('projectId') : null;
  const isProjectUnit = Boolean(requestedProjectId);
  const localDraftScope = user && activeProfile ? [user._id, activeProfile.id, 'create', requestedProjectId ?? 'listing'].join(':') : undefined;
  const canAddProperty = isProjectUnit ? activeProfile?.kind === 'developer' : isVerifiedOwner(user, activeProfile);
  const { addProperty, refreshProperties } = useProperties();
  const [creationUncertain, setCreationUncertain] = useState(false);
  const [titleRecoveryState, setTitleRecoveryState] = useState<'loading' | 'ready' | 'error' | null>(null);
  const [pendingRecovery, setPendingRecovery] = useState<TitleStagingRecovery>();
  const [titleRecovery, setTitleRecovery] = useState<TitleStagingRecovery>();
  const [submissionError, setSubmissionError] = useState<ApiRequestError | null>(null);
  const profileRef = useRef(activeProfile?.id);
  profileRef.current = activeProfile?.id;
  useEffect(() => {
    setCreationUncertain(false); setTitleRecoveryState(null); setPendingRecovery(undefined); setTitleRecovery(undefined); setSubmissionError(null);
  }, [activeProfile?.id]);
  const [stepUpPhase, setStepUpPhase] = useState<'requesting' | 'starting' | 'checking' | null>(null);
  const [mediaIssues, setMediaIssues] = useState<{ scope?: string; issues: Array<{ field: string; code?: string }> }>();
  const navigate = useNavigate();
  const stepUp = useBoundStepUp<CreatePropertyResponse>();

  const refreshTitleRecovery = async () => {
    const profileId = activeProfile?.id;
    if (!profileId) return;
    setTitleRecoveryState('loading');
    try {
      const result = await titleUploadService.assets(profileId);
      if (profileRef.current !== profileId) return;
      if (result.truncated) { setTitleRecoveryState('error'); return; }
      setPendingRecovery({ availableAssetIds: result.assets.filter(a => a.contentValidation?.state === 'valid' && Date.parse(a.expiresAt) > Date.now()).map(a => a.assetId), revision: Date.now() });
      setTitleRecoveryState('ready');
    } catch { if (profileRef.current === profileId) setTitleRecoveryState('error'); }
  };

  const toCreateRequest = (payload: PropertyFormPayload & { status?: string }): CreatePropertyRequest => {
    const { publicationAction, status: _status, media, ...fields } = payload;
    const canonicalFields = fields.canonicalFields ? { ...fields.canonicalFields } : undefined;
    if (canonicalFields && media?.length) delete canonicalFields.media;
    return {
      ...fields,
      ...(canonicalFields ? { canonicalFields } : {}),
      ...(media !== undefined ? { media: listingMediaReferences(media) } : {}),
      ...(publicationAction === 'save_draft' ? { publicationAction } : {}),
    };
  };

  const createSafely = async (ownerId: string, body: CreatePropertyRequest, challengeId?: string) => {
    try { return await (challengeId ? addProperty(ownerId, body, challengeId) : addProperty(ownerId, body)); }
    catch (error) {
      if (profileRef.current !== activeProfile?.id) throw error;
      if (error instanceof ApiRequestError && error.code !== 'AUTH_STEP_UP_REQUIRED') setSubmissionError(error);
      if (error instanceof ApiRequestError && error.invalidFieldIssues?.length) {
        setMediaIssues({ scope: localDraftScope, issues: error.invalidFieldIssues });
      }
      if (!(error instanceof ApiRequestError) || !error.status || error.status >= 500) {
        setCreationUncertain(true);
        await refreshProperties();
      } else if (body.titleDocuments?.length && ['CONFLICT_DOCUMENT_ASSET_UNAVAILABLE', 'CONFLICT_DOCUMENT_ASSET_REUSED',
        'CONFLICT_TITLE_DOCUMENT_TYPE_DUPLICATE', 'TITLE_SUBMISSION_CONFLICT'].includes(error.code ?? '')) {
        await refreshTitleRecovery();
      }
      throw error;
    }
  };

  const finishCreation = async (response: CreatePropertyResponse, isDraft: boolean, attachedDocuments = false): Promise<Property> => {
    if (profileRef.current !== activeProfile?.id) return response.property;
    if (localDraftScope) clearPropertyWizardDraft(localDraftScope);
    toast.success(response.message || (isDraft
      ? 'Draft saved. Review the listing and submit it when it is ready.'
      : 'Listing submitted for review. It will not appear publicly until the review and publication workflow is complete.'));
    if (response.titleDocumentSubmissionResults?.some(item => item.state === 'submission_required' || item.state === 'content_validation_required')) {
      toast.warning('Property saved. Check the property vault for title documents that need further action.');
    }
    if (response.riskDetected) {
      toast.warning('Title document risk signals were detected. Legal review is required before title verification can be published.');
    }
    if (attachedDocuments && response.property._id) {
      try { await propertyService.getPropertyOwnerDetail(response.property._id); } catch { /* The details page can retry the refresh. */ }
      if (profileRef.current === activeProfile?.id) navigate(`/dashboard/landlord/property-details/${encodeURIComponent(response.property._id)}`);
    } else navigate('/dashboard/landlord/my-properties');
    return response.property;
  };

  const handleSubmit = async (payload: PropertyFormPayload & { status?: string }) => {
    setSubmissionError(null);
    if (creationUncertain || titleRecoveryState) return undefined;
    if (!canAddProperty) {
      toast.error('Complete owner verification before adding a property.');
      return undefined;
    }

    if (!user) {
      toast.error('You must be logged in to create a property.');
      return undefined;
    }

    const createPayload = toCreateRequest(payload);
    const confirmCreate = async () => {
      setStepUpPhase('starting');
      const started = await stepUp.begin({
        method: 'POST', path: '/api/properties', body: createPayload,
        label: createPayload.publicationAction === 'save_draft' ? 'Save this property draft' : 'Submit this listing for review',
        execute: async (challengeId, exactBody) => {
          const created = await createSafely(user._id, exactBody, challengeId);
          await finishCreation(created, exactBody.publicationAction === 'save_draft', Boolean(exactBody.titleDocuments?.length));
          return created;
        },
      });
      if (!started) setStepUpPhase(null);
    };
    if (createPayload.titleDocuments?.length) {
      await confirmCreate();
      return undefined;
    }
    try {
      setStepUpPhase(createPayload.publicationAction === 'save_draft' ? null : 'requesting');
      const response = await createSafely(user._id, createPayload);
      setStepUpPhase(null);
      return response.property ? await finishCreation(response, createPayload.publicationAction === 'save_draft') : undefined;
    } catch (raw) {
      if (raw instanceof ApiRequestError && raw.code === 'AUTH_STEP_UP_REQUIRED') {
        setStepUpPhase('starting');
        const started = await stepUp.begin({
          method: 'POST',
          path: '/api/properties',
          body: toCreateRequest(payload),
          label: isProjectUnit ? 'Create this project unit' : payload.publicationAction === 'save_draft' ? 'Save this property draft' : 'Submit this listing for review',
          execute: async (challengeId, exactBody) => {
            const submitted = exactBody as CreatePropertyRequest;
            const created = await createSafely(user._id, submitted, challengeId);
            await finishCreation(created, submitted.publicationAction === 'save_draft');
            return created;
          },
        });
        if (!started) setStepUpPhase(null);
        return undefined;
      }
      setStepUpPhase(null);
      throw raw;
    }
  };

  return (
    <>
    <LandlordPortalLayout active="add-property" title="New Property Listing">
      <div className="p-8 lg:p-12 max-w-6xl mx-auto">
        <nav className="flex mb-8 gap-2 text-sm font-medium text-secondary">
          <span>Dashboard</span>
          <span className="material-symbols-outlined text-xs self-center">chevron_right</span>
          <span>Properties</span>
          <span className="material-symbols-outlined text-xs self-center">chevron_right</span>
          <span className="text-primary">Add New</span>
        </nav>

        {!canAddProperty ? (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-8 lg:p-12">
            <div className="mx-auto max-w-2xl space-y-4 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white text-amber-700">
                <span className="material-symbols-outlined text-3xl">verified_user</span>
              </div>
              <h3 className="text-3xl font-extrabold tracking-tight">Owner verification required</h3>
              <p className="text-sm text-secondary">
                {isProjectUnit
                  ? 'Select an authorized Developer profile before creating units for a project.'
                  : 'Your Owner account must be verified before you can add a property. Complete KYC to submit your verification.'}
              </p>
              <div className="flex justify-center pt-2">
                <Link
                  to={isProjectUnit ? '/dashboard/landlord/settings' : '/dashboard/landlord/settings/verification'}
                  className="rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-on-primary hover:opacity-90"
                >
                  {isProjectUnit ? 'Choose a Developer profile' : 'Go to verification'}
                </Link>
              </div>
            </div>
          </section>
        ) : activeProfile ? (
          <>
            <p className="mb-5 rounded-lg bg-surface-container-low p-4 text-sm text-secondary">{isProjectUnit ? 'This unit is saved as unpublished inventory. Manage unit readiness and publication from its project.' : 'Save an incomplete private draft at any time, or submit a completed listing for staff review. Your profile must be eligible and the listing must be ready before it can be published.'}</p>
            {stepUp.error && !stepUp.challenge ? <ErrorState message={stepUp.error} /> : null}
            <NotificationMessage kind="warning" message={creationUncertain ? 'Property creation could not be confirmed. Check your property list and its title documents before creating another listing.' : null} actionLabel="Open my properties" onAction={() => navigate('/dashboard/landlord/my-properties')} />
            {creationUncertain ? <button type="button" className="font-bold underline" onClick={() => setCreationUncertain(false)}>I checked the list</button> : null}
            {titleRecoveryState ? <section role="status" className="my-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
              <p>{titleRecoveryState === 'loading' ? 'Refreshing staged documents…' : titleRecoveryState === 'error' ? 'Staged documents could not be reconciled. Refresh before saving.' : 'Review the refreshed staged list before saving again.'}</p>
              {titleRecoveryState === 'error' ? <button type="button" className="font-bold underline" onClick={() => void refreshTitleRecovery()}>Refresh staged documents</button> : null}
              {titleRecoveryState === 'ready' && pendingRecovery ? <button type="button" className="font-bold underline" onClick={() => { setTitleRecovery(pendingRecovery); setPendingRecovery(undefined); setTitleRecoveryState(null); }}>Use refreshed document list</button> : null}
            </section> : null}
            <PropertyForm key={localDraftScope ?? activeProfile.id} localDraftScope={localDraftScope} submissionError={submissionError} submissionBlocked={creationUncertain || Boolean(titleRecoveryState)} titleStagingRecovery={titleRecovery}
              mediaIssues={mediaIssues?.scope === localDraftScope ? mediaIssues?.issues : undefined}
              onMediaIssuesCleared={() => setMediaIssues(undefined)}
              onSubmit={handleSubmit} submitLabel={isProjectUnit ? 'Save unit' : 'Save draft'} allowSubmitForReview={!isProjectUnit} isLoading={creationUncertain || stepUp.busy || Boolean(stepUp.challenge)} />
          </>
        ) : (
          <section className="rounded-2xl border border-dashed border-outline-variant/20 bg-surface-container-lowest p-8 lg:p-12 text-center">
            <div className="mx-auto max-w-2xl space-y-4">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                <span className="material-symbols-outlined text-3xl">verified_user</span>
              </div>
              <h3 className="text-3xl font-extrabold tracking-tight">Select a profile</h3>
              <p className="text-sm text-secondary">
                Select an authorized profile before creating a property.
              </p>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  className="rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-on-primary hover:opacity-90 transition-opacity"
                  onClick={() => navigate('/dashboard/landlord/settings')}
                >
                  View profiles
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </LandlordPortalLayout>
    <StepUpDialog
      challenge={stepUp.challenge}
      busy={stepUp.busy}
      error={stepUp.error}
      status={!stepUp.challenge && (stepUp.busy || stepUpPhase !== null)
        ? stepUpPhase === 'checking'
          ? { title: 'Confirming property submission', message: 'Your authenticator code is being checked. The listing will be submitted automatically if it is accepted.' }
          : stepUpPhase === 'starting'
            ? { title: 'Preparing security confirmation', message: 'We’re preparing the authenticator confirmation for this property submission.' }
            : { title: 'Submitting property for review', message: 'Your listing submission request is still being processed.' }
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

export default AddProperty;
