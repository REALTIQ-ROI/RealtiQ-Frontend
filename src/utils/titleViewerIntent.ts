import type { TitleViewerScope } from '../services/titleDocumentService';
import type { ViewerSession } from '../types';

// Only an explicit click creates an intent. The router carries an opaque local
// identifier, never the login or viewer credentials.
interface Intent {
  documentId: string;
  scope: TitleViewerScope;
  controller: AbortController;
  timer: number;
  leases: number;
  opening?: Promise<ViewerSession>;
  session?: ViewerSession;
  end?: (session: ViewerSession, scope: TitleViewerScope) => Promise<unknown>;
}
const intents = new Map<string, Intent>();
export const hasTitleViewerIntent = (id: string | undefined): boolean => Boolean(id && intents.has(id));

export const isCurrentTitleViewerScope = (scope: TitleViewerScope): boolean =>
  scope.guest ? !localStorage.getItem('token') :
    localStorage.getItem('token') === scope.token && localStorage.getItem('activeProfileId') === scope.profileId;

function dispose(id: string, endSession = true) {
  const intent = intents.get(id);
  if (!intent) return;
  intents.delete(id);
  window.clearTimeout(intent.timer);
  intent.controller.abort();
  if (endSession && intent.session && intent.end && isCurrentTitleViewerScope(intent.scope)) {
    void intent.end(intent.session, intent.scope).catch(() => undefined);
  }
  if (!intents.size) window.removeEventListener('realtiq:session-changed', clearAll);
}
function clearAll() {
  for (const id of intents.keys()) dispose(id, false);
}
function enqueue(documentId: string, scope: TitleViewerScope): string {
  const id = crypto.randomUUID();
  const timer = window.setTimeout(() => dispose(id), 30_000);
  intents.set(id, { documentId, scope, timer, controller: new AbortController(), leases: 0 });
  window.addEventListener('realtiq:session-changed', clearAll);
  return id;
}
export function queueTitleViewer(documentId: string): string {
  const token = localStorage.getItem('token');
  const profileId = localStorage.getItem('activeProfileId');
  if (!token || !profileId) throw new Error('Sign in and select a profile before opening this document.');
  return enqueue(documentId, { token, profileId });
}
export function queueVisitorTitleViewer(documentId: string): string {
  if (localStorage.getItem('token')) throw new Error('Refresh your current profile before opening this document.');
  return enqueue(documentId, { guest: true });
}

// Share the single opening request across effect replay and remounts. A lease
// is released after the current commit so StrictMode can reacquire it.
export function acquireTitleViewer(
  id: string | undefined, documentId: string, token: string | null, profileId: string | undefined,
  open: (scope: TitleViewerScope, signal: AbortSignal) => Promise<ViewerSession>,
  end: (session: ViewerSession, scope: TitleViewerScope) => Promise<unknown>,
) {
  const intent = id ? intents.get(id) : undefined;
  if (!id || !intent || intent.documentId !== documentId || !isCurrentTitleViewerScope(intent.scope) ||
    (intent.scope.guest ? Boolean(token || profileId) : intent.scope.token !== token || intent.scope.profileId !== profileId)) return null;
  intent.leases++;
  window.clearTimeout(intent.timer);
  if (!intent.opening) {
    intent.end = end;
    intent.opening = Promise.resolve().then(() => {
      if (intent.controller.signal.aborted) throw new Error('Viewing was cancelled.');
      return open(intent.scope, intent.controller.signal);
    }).then(session => {
      if (intent.controller.signal.aborted || !isCurrentTitleViewerScope(intent.scope)) {
        if (isCurrentTitleViewerScope(intent.scope)) void end(session, intent.scope).catch(() => undefined);
        throw new Error('Your access changed. Return to the property to check it again.');
      }
      intent.session = session;
      return session;
    });
  }
  let released = false;
  return {
    scope: intent.scope,
    opening: intent.opening,
    release: () => {
      if (released) return;
      released = true;
      intent.leases--;
      queueMicrotask(() => { if (!intent.leases) dispose(id); });
    },
    discard: (endSession = true) => dispose(id, endSession),
  };
}
