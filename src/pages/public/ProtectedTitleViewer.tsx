import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import PublicLayout from '../../components/layout/PublicLayout';
import { useAuth } from '../../contexts/AuthContext';
import { ApiRequestError } from '../../lib/axios';
import { titleDocumentService } from '../../services/titleDocumentService';
import type { PaidAccessMode, ViewerSession } from '../../types';
import { acquireTitleViewer, hasTitleViewerIntent, isCurrentTitleViewerScope, queueTitleViewer, queueVisitorTitleViewer } from '../../utils/titleViewerIntent';

const ProtectedPdfCanvas = lazy(() => import('../../components/title/ProtectedPdfCanvas'));

interface ViewerRouteState {
  viewerIntent?: string;
  documentId: string;
  propertyId: string;
  mode?: PaidAccessMode;
  returnPath?: string;
}
interface Display {
  blob: Blob;
  contentType: string;
  objectUrl: string | null;
  watermark: ViewerSession['watermark'];
  expiresAt: string;
}
interface Failure { message: string; requestId?: string; identityRequired?: boolean }

const ProtectedTitleViewer = () => {
  const location = useLocation();
  const state = location.state as ViewerRouteState | null;
  const { token, activeProfile, isLoading } = useAuth();
  const profileId = activeProfile?.id;
  const profileKind = activeProfile?.kind;
  const documentId = state?.documentId;
  const [display, setDisplay] = useState<Display | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loading, setLoading] = useState(Boolean(documentId));
  const [handoffMissing, setHandoffMissing] = useState(false);
  const [needsAccessRefresh, setNeedsAccessRefresh] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [viewerIntent, setViewerIntent] = useState(state?.viewerIntent);
  const automatic = useRef<{ key: string; documentId: string; token: string | null; profileId?: string; id: string } | null>(null);
  const initialScope = useRef<{ key: string; token: string | null; profileId?: string } | null>(null);
  const reopening = useRef(false);
  const waitingForAuth = Boolean(isLoading);

  useLayoutEffect(() => {
    setDisplay(null); setFailure(null); setHandoffMissing(false); setNeedsAccessRefresh(false); setLoading(Boolean(documentId));
    if (!documentId) return;
    // Profile hydration can finish after navigation. Keep the one-use intent
    // until the current session and profile are available.
    if (waitingForAuth) return;
    if (token && !profileId) {
      setLoading(false);
      setFailure({ message: 'Sign in and select your current profile before opening this document.' });
      return;
    }
    if (initialScope.current?.key !== location.key) {
      initialScope.current = { key: location.key, token, profileId };
    } else if (initialScope.current.token !== token || initialScope.current.profileId !== profileId) {
      setLoading(false);
      setFailure({ message: 'Your access changed. Return to the property to check it again.' });
      return;
    }
    const controller = new AbortController();
    let objectUrl: string | null = null;
    let expiry: number | undefined;
    // A refreshed page can retain router state after the in-memory intent is
    // gone. Check access again and continue automatically for this document.
    let intentId = viewerIntent;
    if (!hasTitleViewerIntent(intentId)) {
      const previous = automatic.current;
      if (previous?.key === location.key && previous.documentId === documentId &&
          previous.token === token && previous.profileId === profileId && hasTitleViewerIntent(previous.id)) {
        intentId = previous.id;
      } else {
        try {
          intentId = token ? queueTitleViewer(documentId) : queueVisitorTitleViewer(documentId);
          automatic.current = { key: location.key, documentId, token, profileId, id: intentId };
        } catch (raw) {
          setLoading(false);
          setFailure({ message: raw instanceof Error ? raw.message : 'Access could not be checked.' });
          return;
        }
      }
    }
    const checkFirst = automatic.current?.id === intentId;
    const lease = acquireTitleViewer(intentId, documentId, token, profileId,
      async (scope, signal) => {
        if (checkFirst) {
          const status = scope.guest
            ? await titleDocumentService.visitorAccessStatus(documentId, signal)
            : await titleDocumentService.accessStatus(documentId, signal);
          if (!status.hasAccess) throw new Error('Access is no longer available. Return to the property to check your options.');
          if (signal.aborted || !isCurrentTitleViewerScope(scope)) throw new Error('Your access changed.');
        }
        return titleDocumentService.openViewer(documentId, scope, signal);
      },
      (session, scope) => titleDocumentService.endViewer(session.sessionToken, scope));
    const release = () => {
      controller.abort();
      if (expiry !== undefined) window.clearTimeout(expiry);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null;
      lease?.release();
    };
    const sessionChanged = () => {
      release();
      lease?.discard(false);
      setDisplay(null); setLoading(false);
      setFailure({ message: 'Your access changed. Return to the property to check it again.' });
    };
    window.addEventListener('realtiq:session-changed', sessionChanged);

    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      if (!lease || !isCurrentTitleViewerScope(lease.scope)) {
        setLoading(false);
        setFailure({ message: 'Your access changed. Return to the property to check it again.' });
        return;
      }
      const scope = lease.scope;
      setLoading(true);
      try {
        const opened = await lease.opening;
        if (controller.signal.aborted || !isCurrentTitleViewerScope(scope)) return;
        const expiresAt = Date.parse(opened.expiresAt);
        if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
          throw new Error('Viewing time has ended. Check access to continue.');
        }
        expiry = window.setTimeout(() => {
          release();
          setDisplay(null); setLoading(false);
          setFailure({ message: 'Viewing time has ended. Check access to continue.' });
          setHandoffMissing(true); setNeedsAccessRefresh(true);
        }, Math.min(expiresAt - Date.now(), 2_147_483_647));
        const result = await titleDocumentService.fetchViewerContent(opened.contentUrl, scope, controller.signal);
        if (controller.signal.aborted || !isCurrentTitleViewerScope(scope)) return;
        const expected = opened.documentVersion;
        if (typeof expected === 'number' && expected !== result.submissionVersion ||
          typeof expected === 'object' && expected !== null &&
          (expected.versionId && expected.versionId !== result.documentVersionId ||
            expected.submissionVersion !== undefined && expected.submissionVersion !== result.submissionVersion ||
            expected.contentHash && expected.contentHash.toLowerCase() !== result.contentSha256)) {
          throw new Error('This document changed before it opened. Return to the document to check your access.');
        }
        if (result.contentType !== 'application/pdf' && !result.contentType.startsWith('image/')) {
          throw new Error('This protected file type cannot be displayed.');
        }
        objectUrl = result.contentType.startsWith('image/') ? URL.createObjectURL(result.blob) : null;
        setDisplay({ blob: result.blob, contentType: result.contentType, objectUrl, watermark: opened.watermark, expiresAt: opened.expiresAt });
      } catch (raw) {
        if (controller.signal.aborted) return;
        const identityRequired = raw instanceof ApiRequestError && raw.code === 'AUTH_KYC_REQUIRED';
        const error = identityRequired
          ? profileKind === 'staff'
            ? 'Your staff account does not currently meet the identity requirements for protected documents. Contact your administrator or support to check your verification and Legal Verification access.'
            : 'Verify your email, phone and identity before opening protected documents. Your current profile must also have access to this document.'
          : scope.guest ? 'This document is temporarily unavailable. Return to the property to check access.' : raw instanceof Error ? raw.message : 'The protected document could not be loaded.';
        const requestId = raw instanceof ApiRequestError ? raw.requestId : undefined;
        // A rejected session is discarded and never retried.
        if (raw instanceof ApiRequestError && ['DOCUMENT_SESSION_INVALID', 'DOCUMENT_SESSION_EXPIRED', 'DOCUMENT_SESSION_FORBIDDEN', 'CONFLICT_DOCUMENT_SESSION', 'AUTH_REQUIRED'].includes(raw.code ?? '')) {
          lease.discard(false);
          if (['DOCUMENT_SESSION_INVALID', 'DOCUMENT_SESSION_EXPIRED', 'CONFLICT_DOCUMENT_SESSION'].includes(raw.code ?? '')) {
            setHandoffMissing(true); setNeedsAccessRefresh(true);
          }
        }
        setLoading(false);
        release();
        setDisplay(null); setFailure({ message: error, requestId, identityRequired });
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    });
    return () => { window.removeEventListener('realtiq:session-changed', sessionChanged); release(); };
  }, [documentId, location.key, token, profileId, profileKind, waitingForAuth, attempt, viewerIntent]);

  const reopen = async () => {
    if (reopening.current || !documentId || localStorage.getItem('token') !== token || (token && (!profileId || localStorage.getItem('activeProfileId') !== profileId))) return;
    reopening.current = true;
    try {
      if (needsAccessRefresh) {
        const status = token ? await titleDocumentService.accessStatus(documentId) : await titleDocumentService.visitorAccessStatus(documentId);
        if (!status.hasAccess) { setFailure({ message: 'Access is no longer available. Return to the property to check your options.' }); setHandoffMissing(false); return; }
      }
      if (localStorage.getItem('token') !== token || (token && localStorage.getItem('activeProfileId') !== profileId)) return;
      setViewerIntent(token ? queueTitleViewer(documentId) : queueVisitorTitleViewer(documentId));
      setAttempt(value => value + 1);
    } catch (raw) {
      setFailure({ message: token && raw instanceof Error ? raw.message : 'This document is temporarily unavailable. Return to the property to check access.' });
    } finally { reopening.current = false; }
  };

  const propertyPath = state?.returnPath || (state?.propertyId ? `/properties/${state.propertyId}` : '/properties');
  const watermark = display?.watermark;
  const watermarkText = watermark ? [watermark.heading, watermark.viewer, watermark.access, watermark.property, watermark.timestamp].filter(Boolean).join(' • ') : '';

  return <PublicLayout>
    <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="mt-1 text-2xl font-extrabold">REALTIQ title-document viewer</h1>
          {display ? <p className="mt-1 text-xs text-secondary">Viewing available until {new Date(display.expiresAt).toLocaleString()}.</p> : null}
        </div>
        <Link to={propertyPath} className="rounded-lg bg-primary px-5 py-3 text-sm font-bold text-on-primary">Close viewer</Link>
      </div>
      {failure ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-800">
        <p>{failure.message}</p>
        {failure.requestId ? <p className="mt-2 text-xs">Reference: {failure.requestId}</p> : null}
        {failure.identityRequired && profileKind !== 'staff' && token
          ? <Link to="/dashboard/verification" className="mt-3 block font-bold underline">Check identity verification</Link> : null}
        {failure.identityRequired && profileKind === 'staff'
          ? <Link to="/contact" className="mt-3 block font-bold underline">Contact support</Link> : null}
        {handoffMissing && (!token || profileId) ? <button type="button" className="mt-3 rounded-lg bg-primary px-4 py-2 font-bold text-on-primary" onClick={() => void reopen()}>View document</button> : null}
        <Link to={propertyPath} className="mt-3 inline-block font-bold underline">Return to document</Link>
      </div> : loading ? <p role="status" className="rounded-xl bg-surface-container-low p-8 text-center text-sm">Loading protected content…</p>
        : display ? <div className="relative overflow-hidden rounded-xl bg-slate-900 p-2" onContextMenu={event => event.preventDefault()}>
          {display.contentType === 'application/pdf'
            ? <Suspense fallback={<p role="status" className="p-4 text-white">Preparing PDF…</p>}><ProtectedPdfCanvas blob={display.blob} /></Suspense>
            : <img src={display.objectUrl!} alt="Protected title document" className="mx-auto max-h-[78vh] max-w-full select-none object-contain" draggable={false} />}
          {display.contentType !== 'application/pdf' ? <div aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-2 place-items-center overflow-hidden">
            {Array.from({ length: 12 }, (_, index) => <span key={index} className="-rotate-12 select-none px-3 text-center text-[10px] font-black uppercase tracking-widest text-slate-500/40 sm:text-xs">{watermarkText}</span>)}
          </div> : null}
        </div> : <div className="rounded-xl border border-outline-variant/20 p-8 text-center">
          <p className="font-bold">No document is open.</p>
          <p className="mt-2 text-sm text-secondary">Return to the property to check available documents.</p>
        </div>}
    </main>
  </PublicLayout>;
};

export default ProtectedTitleViewer;
