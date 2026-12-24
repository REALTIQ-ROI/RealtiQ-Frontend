import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { compareService, type CompareCategory, type CompareItem, type CompareSet, type Comparison } from '../services/compareService';
import { ApiRequestError } from '../lib/axios';
import { propertyService } from '../services/propertyService';
import type { Property } from '../types';
import { apiErrorMessage } from '../utils/apiErrorMessage';
import { comparisonCategory } from '../utils/compareCategory';

const GUEST_KEY = 'realtiq:compare:guest:v1';
const RETURN_KEY = 'realtiq:compare:return:v1';
const SCROLL_KEY = 'realtiq:compare:return-scroll:v1';
const LOCAL_KEY = 'realtiq:compare:selection:v1:';

const readLocalSelection = (scope: string): string[] | null => {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(LOCAL_KEY + scope) ?? 'null');
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && Boolean(id)))].slice(0, 4) : null;
  } catch { return null; }
};

interface GuestCompareState {
  propertyIds: string[];
  category: CompareCategory | null;
  displayCurrency: 'NGN' | 'USD' | null;
  buyerFxOverrideNgnPerUsd: number | null;
}

interface Candidate {
  id: string;
  title: string;
  category: CompareCategory | null;
  thumbnail?: string;
}

interface CompareContextValue {
  propertyIds: string[];
  category: CompareCategory | null;
  set: CompareSet | null;
  comparison: Comparison | null;
  items: CompareItem[];
  trayEntries: Candidate[];
  loading: boolean;
  busy: boolean;
  error: string;
  isBuyer: boolean;
  guest: boolean;
  isLocalComparison: boolean;
  saveLocalComparison: (category: CompareCategory) => Promise<void>;
  selectLocalProperties: (ids: string[]) => void;
  restoreSavedComparison: () => void;
  guestMergeAvailable: boolean;
  canUndo: boolean;
  guestIds: string[];
  guestCategory: CompareCategory | null;
  guestEntries: Candidate[];
  returnPath: string;
  returnScrollY: number;
  refresh: () => Promise<void>;
  toggle: (candidate: Candidate) => Promise<void>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
  undo: () => Promise<void>;
  replaceSelection: (ids: string[], category: CompareCategory, origin: 'manual' | 'top_matches' | 'similar', criterion?: string, replaceCategory?: boolean) => Promise<void>;
  mergeGuestSelection: (ids: string[], replaceCategory?: boolean) => Promise<void>;
  updatePresentation: (displayCurrency: 'NGN' | 'USD' | null, buyerFxOverrideNgnPerUsd: number | null) => Promise<void>;
}

const CompareContext = createContext<CompareContextValue | null>(null);

const readGuest = (): GuestCompareState => {
  try {
    const value = JSON.parse(localStorage.getItem(GUEST_KEY) ?? 'null') as Partial<GuestCompareState> | null;
    return {
      propertyIds: Array.isArray(value?.propertyIds) ? [...new Set(value.propertyIds.filter((id): id is string => typeof id === 'string'))].slice(0, 4) : [],
      category: value?.category === 'residential' || value?.category === 'commercial' ? value.category : null,
      displayCurrency: value?.displayCurrency === 'NGN' || value?.displayCurrency === 'USD' ? value.displayCurrency : null,
      buyerFxOverrideNgnPerUsd: typeof value?.buyerFxOverrideNgnPerUsd === 'number' && Number.isFinite(value.buyerFxOverrideNgnPerUsd) && value.buyerFxOverrideNgnPerUsd > 0 ? value.buyerFxOverrideNgnPerUsd : null,
    };
  } catch { return { propertyIds: [], category: null, displayCurrency: null, buyerFxOverrideNgnPerUsd: null }; }
};
const candidateCategory = comparisonCategory;
const asError = (raw: unknown, fallback: string) => raw instanceof Error ? raw : new Error(fallback);

export const CompareProvider = ({ children }: { children: ReactNode }) => {
  const { user, isAuthenticated, activeProfile } = useAuth();
  const location = useLocation();
  const isBuyer = Boolean(isAuthenticated && activeProfile?.kind === 'buyer');
  const scope = isBuyer ? `${user?._id ?? ''}:${activeProfile?.id ?? ''}` : '';
  const localScope = isAuthenticated ? `${user?._id ?? 'account'}:${activeProfile?.id ?? 'no-profile'}` : 'guest';
  const [localSelection, setLocalSelection] = useState<{ scope: string; ids: string[] | null }>(() => ({ scope: localScope, ids: readLocalSelection(localScope) }));
  const [localUndo, setLocalUndo] = useState<{ scope: string; ids: string[] } | null>(null);
  const localIds = localSelection.scope === localScope ? localSelection.ids : null;
  const isLocalComparison = localIds !== null;
  useEffect(() => {
    setLocalSelection({ scope: localScope, ids: readLocalSelection(localScope) });
    setLocalUndo(null);
  }, [localScope]);
  const writeLocalSelection = useCallback((ids: string[] | null) => {
    setLocalSelection({ scope: localScope, ids });
    try {
      if (ids === null) sessionStorage.removeItem(LOCAL_KEY + localScope);
      else sessionStorage.setItem(LOCAL_KEY + localScope, JSON.stringify(ids));
    } catch { /* Selection remains available in memory. */ }
  }, [localScope]);
  const [guestState, setGuestState] = useState<GuestCompareState>(() => readGuest());
  const [guestComparison, setGuestComparison] = useState<Comparison | null>(null);
  const [guestError, setGuestError] = useState('');
  const [accountState, setAccountState] = useState<{ scope: string; set: CompareSet; comparison: Comparison | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [labels, setLabels] = useState<Record<string, Candidate>>({});
  const requestId = useRef(0);
  const mountedScope = accountState?.scope === scope ? accountState : null;

  useEffect(() => {
    localStorage.setItem(GUEST_KEY, JSON.stringify(guestState));
  }, [guestState]);

  const refreshAccount = useCallback(async () => {
    if (!isBuyer || !scope) return;
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const response = await compareService.getActive();
      if (requestId.current !== id) return;
      setAccountState({ scope, set: response.set, comparison: response.comparison });
    } catch (raw) {
      if (requestId.current === id) {
        setAccountState(null);
        setError(apiErrorMessage(raw, 'Your saved comparison could not be loaded.'));
      }
    } finally { if (requestId.current === id) setLoading(false); }
  }, [isBuyer, scope]);

  useEffect(() => {
    requestId.current += 1;
    setAccountState(null);
    setError('');
    if (isBuyer && scope) void refreshAccount();
    return () => { requestId.current += 1; };
  }, [isBuyer, scope, refreshAccount]);

  useEffect(() => {
    if (isLocalComparison || isBuyer || guestState.propertyIds.length < 2) {
      setGuestComparison(null);
      setGuestError('');
      return;
    }
    let active = true;
    setGuestError('');
    void compareService.view({
      propertyIds: guestState.propertyIds,
      displayCurrency: guestState.displayCurrency,
      buyerFxOverrideNgnPerUsd: guestState.buyerFxOverrideNgnPerUsd,
    }).then((value) => { if (active) { setGuestComparison(value); setGuestState((current) => ({ ...current, category: value.category })); } })
      .catch((raw: unknown) => {
        if (!active) return;
        setGuestComparison(null);
        if (raw instanceof ApiRequestError && ['CONTENT_COMPARE_CATEGORY_UNAVAILABLE', 'CONTENT_COMPARE_CATEGORY_MISMATCH'].includes(raw.code ?? '')) {
          writeLocalSelection(guestState.propertyIds);
          return;
        }
        setGuestError(apiErrorMessage(raw, 'The selected listings cannot be compared right now.'));
      });
    return () => { active = false; };
  }, [guestState.buyerFxOverrideNgnPerUsd, guestState.displayCurrency, guestState.propertyIds, isBuyer, isLocalComparison, writeLocalSelection]);

  useEffect(() => {
    const itemList = mountedScope?.comparison?.items ?? guestComparison?.items ?? [];
    if (itemList.length) {
      setLabels((current) => ({ ...current, ...Object.fromEntries(itemList.map((item) => [item.id, { id: item.id, title: item.title, category: item.category, thumbnail: item.property?.media?.[0]?.url }])) }));
    }
  }, [guestComparison, mountedScope?.comparison]);

  const labelIdsKey = JSON.stringify([...new Set([...(mountedScope?.set.propertyIds ?? []), ...guestState.propertyIds, ...(localIds ?? [])])]);
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  useEffect(() => {
    const ids = JSON.parse(labelIdsKey) as string[];
    const missing = ids.filter((id) => !labelsRef.current[id]);
    if (!missing.length) return;
    let active = true;
    void Promise.allSettled(missing.map((id) => propertyService.getPublicProperty(id)))
      .then((results) => {
        if (!active) return;
        if (results.every(result => result.status !== 'fulfilled')) return;
        setLabels((current) => {
          const next = { ...current };
          results.forEach((result, index) => {
            if (result.status === 'fulfilled') {
              const property = result.value;
              next[missing[index]] = { id: missing[index], title: property.title || 'Property listing', category: candidateCategory(property), thumbnail: property.media?.[0]?.url };
            }
          });
          return next;
        });
      });
    return () => { active = false; };
  }, [labelIdsKey]);

  useEffect(() => {
    const isPropertySearch = location.pathname === '/properties' || location.pathname === '/properties/map';
    const isProjectSearch = location.pathname === '/projects' || location.pathname === '/projects/map' || /^\/projects\/[^/]+\/properties\/?$/.test(location.pathname);
    if (!isPropertySearch && !isProjectSearch) return;
    const current = `${location.pathname}${location.search}`;
    sessionStorage.setItem(RETURN_KEY, current);
    sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
    const update = () => sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, [location.pathname, location.search]);

  const savedPropertyIds = mountedScope?.set.propertyIds ?? (isBuyer ? [] : guestState.propertyIds);
  const propertyIds = localIds ?? savedPropertyIds;
  const set = mountedScope?.set ?? null;
  const comparison = isLocalComparison ? null : isBuyer ? mountedScope?.comparison ?? null : guestComparison;
  const category = isLocalComparison ? null : isBuyer ? set?.category ?? comparison?.category ?? null : guestState.category ?? guestComparison?.category ?? null;
  const currentLabels = propertyIds.map((id) => labels[id] ?? { id, title: 'Property listing', category: null });
  const guestLabels = guestState.propertyIds.map((id) => labels[id] ?? { id, title: 'Loading listing…', category: null });
  const guestMergeAvailable = Boolean(isBuyer && guestState.propertyIds.length && mountedScope);
  const returnPath = sessionStorage.getItem(RETURN_KEY) || '/properties';
  const returnScrollY = Number(sessionStorage.getItem(SCROLL_KEY) || 0);

  const applyAccountSet = useCallback((response: { set: CompareSet; comparison: Comparison | null }, targetScope = scope) => {
    setAccountState({ scope: targetScope, set: response.set, comparison: response.comparison });
  }, [scope]);

  const commit = useCallback(async (ids: string[], options?: { operation?: 'set' | 'replace'; origin?: 'manual' | 'top_matches' | 'similar'; criterion?: string; replaceCategory?: boolean; displayCurrency?: 'NGN' | 'USD' | null; buyerFxOverrideNgnPerUsd?: number | null; category?: CompareCategory | null }) => {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length > 4) throw new Error('Compare supports up to four listings. Choose which items to keep before saving.');
    if (isBuyer) {
      const current = mountedScope?.set;
      if (!current) throw new Error('Your current Buyer comparison is still loading or unavailable. Refresh it before making changes.');
      const currentCategory = current?.category ?? null;
      const categoryChanged = Boolean(options?.category && currentCategory && options.category !== currentCategory);
      if (categoryChanged && !options?.replaceCategory) throw new Error('Confirm starting a new comparison category before replacing the current set.');
      const body = {
        expectedVersion: current?.version ?? 0,
        propertyIds: uniqueIds,
        operation: options?.operation ?? 'set',
        confirmed: true as const,
        origin: options?.origin ?? 'manual',
        ...(options?.origin === 'top_matches' && options.criterion ? { criterion: options.criterion as never } : {}),
        displayCurrency: options?.displayCurrency !== undefined ? options.displayCurrency : current?.displayCurrency ?? null,
        buyerFxOverrideNgnPerUsd: options?.buyerFxOverrideNgnPerUsd !== undefined ? options.buyerFxOverrideNgnPerUsd : current?.buyerFxOverrideNgnPerUsd ?? null,
        ...(options?.replaceCategory || categoryChanged ? { replaceCurrentSet: true } : {}),
      };
      try {
        const response = await compareService.set(body);
        applyAccountSet(response);
      } catch (raw) {
        if (raw instanceof ApiRequestError && raw.code === 'CONFLICT_COMPARE_VERSION') {
          await refreshAccount();
          throw new Error('Your saved comparison changed elsewhere. The latest set has been refreshed; review it before trying again.');
        }
        throw asError(raw, 'Unable to save this comparison.');
      }
      return;
    }
    setGuestState((current) => {
      if (options?.operation === 'replace' || options?.replaceCategory) guestUndoRef.current = current;
      else if (uniqueIds.length < current.propertyIds.length) guestUndoRef.current = current;
      return {
        ...current,
        propertyIds: uniqueIds,
        category: uniqueIds.length ? options?.category ?? current.category : null,
        displayCurrency: options?.displayCurrency !== undefined ? options.displayCurrency : current.displayCurrency,
        buyerFxOverrideNgnPerUsd: options?.buyerFxOverrideNgnPerUsd !== undefined ? options.buyerFxOverrideNgnPerUsd : current.buyerFxOverrideNgnPerUsd,
      };
    });
  }, [applyAccountSet, isBuyer, mountedScope?.set, refreshAccount]);

  const guestUndoRef = useRef<GuestCompareState | null>(null);

  const remove = useCallback(async (id: string) => {
    const next = propertyIds.filter(propertyId => propertyId !== id);
    if (next.length === propertyIds.length) return;
    setLocalUndo({ scope: localScope, ids: propertyIds });
    writeLocalSelection(next);
  }, [localScope, propertyIds, writeLocalSelection]);

  const toggle = useCallback(async (candidate: Candidate) => {
    if (propertyIds.includes(candidate.id)) { await remove(candidate.id); return; }
    if (propertyIds.length >= 4) throw new Error('You can compare up to four properties. Remove one to add another.');
    setLabels(current => ({ ...current, [candidate.id]: candidate }));
    setLocalUndo({ scope: localScope, ids: propertyIds });
    writeLocalSelection([...propertyIds, candidate.id]);
  }, [localScope, propertyIds, remove, writeLocalSelection]);

  const clear = useCallback(async () => {
    if (!propertyIds.length) return;
    setLocalUndo({ scope: localScope, ids: propertyIds });
    writeLocalSelection([]);
  }, [localScope, propertyIds, writeLocalSelection]);

  const undo = useCallback(async () => {
    if (localUndo?.scope === localScope) {
      writeLocalSelection(localUndo.ids);
      setLocalUndo(null);
      return;
    }
    if (isBuyer && mountedScope?.set.canUndo) {
      setBusy(true);
      try { applyAccountSet(await compareService.undo(mountedScope.set.version)); }
      catch (raw) {
        await refreshAccount();
        setError(apiErrorMessage(raw, 'The previous comparison can no longer be restored.'));
      } finally { setBusy(false); }
    } else if (guestUndoRef.current) {
      setGuestState(guestUndoRef.current);
      guestUndoRef.current = null;
    }
  }, [applyAccountSet, isBuyer, localScope, localUndo, mountedScope, refreshAccount, writeLocalSelection]);

  const restoreSavedComparison = useCallback(() => {
    writeLocalSelection(null);
    setLocalUndo(null);
  }, [writeLocalSelection]);

  const selectLocalProperties = useCallback((ids: string[]) => {
    setLocalUndo({ scope: localScope, ids: propertyIds });
    writeLocalSelection([...new Set(ids)].slice(0, 4));
  }, [localScope, propertyIds, writeLocalSelection]);

  const saveLocalComparison = useCallback(async (nextCategory: CompareCategory) => {
    setBusy(true);
    try {
      await commit(propertyIds, { operation: mountedScope?.set.propertyIds.length ? 'replace' : 'set',
        origin: 'manual', category: nextCategory, replaceCategory: true });
      restoreSavedComparison();
    } finally { setBusy(false); }
  }, [commit, mountedScope?.set.propertyIds.length, propertyIds, restoreSavedComparison]);

  const replaceSelection = useCallback(async (ids: string[], nextCategory: CompareCategory, origin: 'manual' | 'top_matches' | 'similar', criterion?: string, replaceCategory = false) => {
    await commit(ids, { operation: propertyIds.length && !replaceCategory ? 'replace' : 'set', origin, criterion, category: nextCategory, replaceCategory });
  }, [commit, propertyIds.length]);

  const mergeGuestSelection = useCallback(async (ids: string[], replaceCategory = false) => {
    await commit(ids, { operation: propertyIds.length && !replaceCategory ? 'replace' : 'set', origin: 'manual', category: guestState.category, replaceCategory });
    setGuestState((current) => {
      const remaining = current.propertyIds.filter((id) => !ids.includes(id));
      return { ...current, propertyIds: remaining, category: remaining.length ? current.category : null };
    });
  }, [commit, guestState.category, propertyIds.length]);

  const updatePresentation = useCallback(async (displayCurrency: 'NGN' | 'USD' | null, buyerFxOverrideNgnPerUsd: number | null) => {
    if (isBuyer) await commit(propertyIds, { origin: mountedScope?.set.origin?.source ?? 'manual', criterion: mountedScope?.set.origin?.criterion, displayCurrency, buyerFxOverrideNgnPerUsd, category });
    else setGuestState((current) => ({ ...current, displayCurrency, buyerFxOverrideNgnPerUsd }));
  }, [category, commit, isBuyer, mountedScope?.set.origin, propertyIds]);

  const contextValue = useMemo<CompareContextValue>(() => ({
    propertyIds,
    category,
    set,
    comparison,
    items: comparison?.items ?? [],
    trayEntries: currentLabels,
    loading: isLocalComparison ? false : isBuyer ? loading || (!mountedScope && !error) : Boolean(guestState.propertyIds.length > 1 && !guestComparison && !guestError),
    busy,
    error: isLocalComparison ? '' : error || guestError,
    isBuyer,
    guest: !isBuyer,
    isLocalComparison,
    saveLocalComparison,
    selectLocalProperties,
    restoreSavedComparison,
    guestMergeAvailable,
    canUndo: localUndo?.scope === localScope || (isBuyer ? Boolean(set?.canUndo) : Boolean(guestUndoRef.current)),
    guestIds: guestState.propertyIds,
    guestCategory: guestState.category,
    guestEntries: guestLabels,
    returnPath,
    returnScrollY,
    refresh: async () => { if (isBuyer) await refreshAccount(); else if (guestState.propertyIds.length > 1) setGuestComparison(await compareService.view({ propertyIds: guestState.propertyIds, displayCurrency: guestState.displayCurrency, buyerFxOverrideNgnPerUsd: guestState.buyerFxOverrideNgnPerUsd })); },
    toggle,
    remove,
    clear,
    undo,
    replaceSelection,
    mergeGuestSelection,
    updatePresentation,
  }), [propertyIds, category, set, comparison, currentLabels, guestLabels, isBuyer, isLocalComparison, saveLocalComparison, selectLocalProperties, restoreSavedComparison, localUndo, localScope, loading, mountedScope, guestState, guestComparison, guestError, busy, error, guestMergeAvailable, returnPath, returnScrollY, refreshAccount, toggle, remove, clear, undo, replaceSelection, mergeGuestSelection, updatePresentation]);

  return <CompareContext.Provider value={contextValue}>{children}</CompareContext.Provider>;
};

export const useCompare = () => {
  const context = useContext(CompareContext);
  if (!context) throw new Error('useCompare must be used inside CompareProvider.');
  return context;
};

export const compareCandidateFromProperty = (property: Property): Candidate => ({
  id: property._id,
  title: property.title || property.publicReference || 'Property listing',
  category: candidateCategory(property),
  thumbnail: property.media?.[0]?.url,
});

export const compareCategoryFromItem = (item: CompareItem): CompareCategory | null => item.category;

