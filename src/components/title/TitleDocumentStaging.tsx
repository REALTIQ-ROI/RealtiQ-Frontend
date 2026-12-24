import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useBoundStepUp } from '../../hooks/useBoundStepUp';
import { useTitleUploadCooldown } from '../../hooks/useTitleUploadCooldown';
import { titleUploadBlocker, useTitleUploadContract } from '../../hooks/useTitleUploadContract';
import { titleUploadService, type TitleAsset } from '../../services/titleUploadService';
import type { TitleDocumentUploadMetadata } from '../../services/propertyService';
import type { TitleDocumentPolicyMode, TitleDocumentType } from '../../types';
import { digestTitleUpload, validateTitleUploadFile } from '../../utils/titleUploadStepUp';
import { formatTitleUploadLimit, titleUploadMimeLabels, validTitleUploadMaxBytes } from '../../utils/titleUploadLimits';
import { ApiRequestError } from '../../lib/axios';
import { titleUploadError } from '../../utils/titleUploadError';
import StepUpDialog from '../auth/StepUpDialog';
import { RequiredMark } from '../ui/RequiredMark';
import NotificationMessage from '../ui/NotificationMessage';

type Row = { key: string; file: File | null; type: string; title: string; mode: string; asset?: TitleAsset; uncertain?: boolean; attachUnknown?: boolean; priorIds?: string[]; error?: string };
type Props = { onChange: (documents: TitleDocumentUploadMetadata[], pending: boolean) => void; onBusyChange?: (busy: boolean) => void; propertyId?: string; unavailableTypes?: ReadonlySet<string>; onAttached?: () => void };
const field = 'mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm';
const button = 'rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary disabled:opacity-50';
const newRow = (): Row => ({ key: crypto.randomUUID(), file: null, type: '', title: '', mode: 'private' });
export const matchingTitleAssets = (assets: TitleAsset[], file: File) => assets.filter(a =>
  a.originalFileName === file.name && a.fileSizeBytes === file.size && a.mimeType === file.type && a.contentValidation?.state === 'valid' && Date.parse(a.expiresAt) > Date.now());

export function TitleDocumentStaging(props: Props) {
  const { activeProfile } = useAuth();
  return <StagingWorkspace key={activeProfile?.id ?? 'none'} {...props} />;
}

function StagingWorkspace({ onChange, onBusyChange, propertyId, unavailableTypes, onAttached }: Props) {
  const { profileId, contract, loading, error, refresh } = useTitleUploadContract();
  const cooldown = useTitleUploadCooldown();
  const step = useBoundStepUp<TitleAsset | Awaited<ReturnType<typeof titleUploadService.attach>>>();
  const [rows, setRows] = useState<Row[]>([]);
  const [working, setWorking] = useState(false);
  const [stagingKey, setStagingKey] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<{ key: string; assets: TitleAsset[] } | null>(null);
  const [notice, setNotice] = useState('');
  const [availableAssets, setAvailableAssets] = useState<TitleAsset[] | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const update = (key: string, patch: Partial<Row>) => setRows(old => old.map(r => r.key === key ? { ...r, ...patch } : r));
  useEffect(() => {
    onBusyChange?.(working || step.busy || Boolean(step.challenge));
  }, [onBusyChange, working, step.busy, step.challenge]);
  useEffect(() => {
    const ready = rows.filter(r => r.asset?.contentValidation?.state === 'valid' && r.type && Date.parse(r.asset.expiresAt) > Date.now());
    const docs = ready.map(r => ({ assetId: r.asset!.assetId, documentType: r.type as TitleDocumentType,
      title: r.title.trim() || undefined, accessPolicy: { mode: r.mode as TitleDocumentPolicyMode } }));
    onChange(docs, ready.length !== rows.length || Boolean(step.challenge) || working);
  }, [rows, onChange, step.challenge, working]);

  useEffect(() => {
    const expiry = rows.map(r => Date.parse(r.asset?.expiresAt ?? '')).filter(t => t > Date.now()).sort((a,b) => a-b)[0];
    if (!expiry) return;
    const timer = window.setTimeout(() => setRows(old => [...old]), Math.min(expiry - Date.now() + 20, 2147483647));
    return () => window.clearTimeout(timer);
  }, [rows]);

  const stage = async (row: Row) => {
    if (!row.file || !row.type || !contract?.stagedUpload.available || !validTitleUploadMaxBytes(contract.stagedUpload.file?.maxBytes) || row.uncertain || cooldown.seconds > 0 || working || step.busy || step.challenge) return;
    const file = row.file;
    const invalid = validateTitleUploadFile(file, contract.stagedUpload.file) || (!contract.stagedUpload.file.allowedMimeTypes.includes(file.type) ? 'This file format is not supported.' : null) ||
      (file.size > contract.stagedUpload.file.maxBytes ? 'This file exceeds the current upload limit.' : null);
    if (invalid) { update(row.key, { error: invalid }); return; }
    setStagingKey(row.key); setWorking(true); update(row.key, { error: '' });
    try {
      const digest = await digestTitleUpload(file);
      if (!alive.current) return;
      let priorIds: string[] | undefined;
      try {
        const prior = await titleUploadService.assets(profileId);
        if (!prior.truncated) priorIds = prior.assets.map(a => a.assetId);
      } catch { /* Recovery will require support if the baseline cannot be established. */ }
      if (!alive.current) return;
      update(row.key, { priorIds });
      const started = await step.begin({ method: 'POST', path: '/api/documents/title-asset-upload', body: { __stepUpFileSha256: digest },
        label: 'Stage private title document', execute: async (challenge, body) => {
          try {
            const asset = await titleUploadService.stage(file, body.__stepUpFileSha256, challenge, profileId);
            if (alive.current) {
              if (asset.contentValidation?.state === 'valid') update(row.key, { asset, file: null, uncertain: false, error: '' });
              else update(row.key, { uncertain: true, error: 'File validation has not been confirmed. Refresh staged uploads.' });
            }
            return asset;
          } catch (raw) {
            cooldown.record(raw);
            if (alive.current) update(row.key, { uncertain: !(raw instanceof ApiRequestError) || !raw.status || raw.status >= 500,
              error: titleUploadError(raw) });
            throw raw;
          }
        } });
      if (!started && alive.current) setStagingKey(null);
    } catch (raw) { if (alive.current) { setStagingKey(null); update(row.key, { error: raw instanceof Error ? raw.message : 'Could not prepare upload.' }); } }
    finally { if (alive.current) setWorking(false); }
  };
  const recover = async (row: Row) => {
    if (!row.file) return;
    setWorking(true);
    try {
      const result = await titleUploadService.assets(profileId);
      if (!alive.current) return;
      const matches = row.priorIds ? matchingTitleAssets(result.assets, row.file).filter(a => !row.priorIds!.includes(a.assetId)) : [];
      if (!result.truncated && matches.length === 1) setCandidates({ key: row.key, assets: matches });
      else { setCandidates(null); setNotice('The upload cannot be matched unambiguously yet. Wait and refresh again.'); }
    } catch { setNotice('Could not refresh staged documents. Try again.'); }
    finally { if (alive.current) setWorking(false); }
  };
  const listStaged = async () => {
    setWorking(true);
    try {
      const result = await titleUploadService.assets(profileId);
      if (!alive.current) return;
      setAvailableAssets(result.assets.filter(a => a.contentValidation?.state === 'valid' && Date.parse(a.expiresAt) > Date.now()));
      setNotice(result.truncated ? 'The staged file list is limited. Only the returned files are shown.' : '');
    } catch { if (alive.current) setNotice('Could not load staged documents. Try again.'); }
    finally { if (alive.current) setWorking(false); }
  };
  const attach = async (row: Row) => {
    if (!propertyId || !row.asset || !row.type || row.attachUnknown || unavailableTypes?.has(row.type) || Date.parse(row.asset.expiresAt) <= Date.now()) return;
    const body = { propertyId, documentType: row.type, assetId: row.asset.assetId,
      ...(row.title.trim() ? { title: row.title.trim() } : {}), accessPolicy: { mode: row.mode } };
    await step.begin({ method: 'POST', path: '/api/documents', body, label: 'Attach private title document',
      execute: async (challenge, exact) => {
        try {
          const result = await titleUploadService.attach(exact, challenge, profileId);
          setRows(old => old.filter(r => r.key !== row.key));
          setNotice(result.verification ? 'Document attached and submitted for review.' : 'Document attached. Check its review status in the vault.');
          onAttached?.(); return result;
        } catch (raw) {
          if (!(raw instanceof ApiRequestError) || !raw.status || raw.status >= 500) {
            update(row.key, { error: 'Attachment outcome is unknown. Check the property vault before taking another action.', attachUnknown: true });
            onAttached?.();
          }
          throw raw;
        }
      } });
  };
  const complete = async (code: string) => {
    const result = await step.complete(code);
    if (result.ok) setStagingKey(null);
    return result.ok;
  };
  const locked = working || step.busy || Boolean(step.challenge);
  const capability = contract?.stagedUpload;
  const limitLabel = formatTitleUploadLimit(capability?.file?.maxBytes);
  const mimeLabels = titleUploadMimeLabels(capability?.file?.allowedMimeTypes);
  const uploadReady = Boolean(capability?.available && limitLabel && mimeLabels);
  return <section className="space-y-4 rounded-2xl border border-outline-variant/20 bg-white p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-base font-black text-on-surface">Private title documents</h2>
      <p className="mt-1 text-xs text-secondary">Optional. Files are stored privately and require a separate legal review.</p></div>
      {capability?.available ? <button type="button" className={button} disabled={locked || !uploadReady} onClick={() => setRows(old => [...old, newRow()])}>Add document</button> : null}
    </div>
    {loading ? <p role="status">Checking upload availability…</p> : null}
    <NotificationMessage message={error} actionLabel="Retry" onAction={refresh} />
    <NotificationMessage kind="warning" message={capability && !capability.available ? (capability.blockingReasons?.length ? capability.blockingReasons : ['']).map(titleUploadBlocker).join(' ') : null} actionLabel="Refresh availability" onAction={refresh} />
    <NotificationMessage kind="warning" message={capability && !capability.authenticatorEnabled ? 'Set up your authenticator before uploading.' : null} actionLabel="Account security" onAction={() => { window.location.href = '/account/security'; }} />
    {capability && uploadReady ? <p className="text-xs text-secondary">{mimeLabels} · Maximum {limitLabel}</p> : null}
    <NotificationMessage kind="warning" message={capability?.available && !uploadReady ? 'The title upload limit or supported formats are unavailable.' : null} actionLabel="Refresh upload settings" onAction={refresh} />
    {cooldown.seconds > 0 ? <p role="status">Try uploading again in {cooldown.seconds} seconds.</p> : null}
    <NotificationMessage kind="info" message={notice} />
    {propertyId && capability?.available ? <button type="button" className={button} disabled={locked} onClick={() => void listStaged()}>Choose a staged document</button> : null}
    {availableAssets ? <div className="space-y-2" role="status">
      {!availableAssets.length ? <p>No valid staged documents are available.</p> : null}
      {availableAssets.map(a => <button type="button" key={a.assetId} className="block rounded border px-3 py-2 text-sm" disabled={locked || rows.some(r => r.asset?.assetId === a.assetId)}
        onClick={() => setRows(old => [...old, { ...newRow(), asset: a }])}>
        {a.originalFileName} · {Math.ceil(a.fileSizeBytes / 1024)} KB · Expires {new Date(a.expiresAt).toLocaleString()}
      </button>)}
    </div> : null}
    {rows.map((r, index) => <div key={r.key} className="space-y-3 rounded-xl border p-4">
      <div className="flex justify-between"><strong>Document {index + 1}</strong><button type="button" disabled={locked || r.uncertain} onClick={() => { setRows(old => old.filter(x => x.key !== r.key)); setCandidates(null); }}>Remove</button></div>
      <div className="grid gap-3 md:grid-cols-2">
        <label>Document type<select className={field} value={r.type} disabled={locked || r.uncertain || r.attachUnknown} onChange={e => update(r.key, { type: e.target.value, title: capability?.documentTypes.find(t => t.key === e.target.value)?.label ?? '' })}>
          <option value="">Choose a type</option>{capability?.documentTypes.map(t => <option key={t.key} value={t.key} disabled={unavailableTypes?.has(t.key) || rows.some(x => x.key !== r.key && x.type === t.key)}>{t.label}</option>)}</select><span className="block text-xs text-secondary">Choose a type to continue in this form.</span></label>
        <label>Title<input className={field} value={r.title} disabled={locked || r.uncertain || r.attachUnknown} onChange={e => update(r.key, { title: e.target.value })} /></label>
        <label>Access<select className={field} value={r.mode} disabled={locked || r.uncertain || r.attachUnknown} onChange={e => update(r.key, { mode: e.target.value })}>
          {(capability?.accessPolicy.allowedModes ?? ['private']).map(m => <option key={m} value={m}>{{ private: 'Private', paid_view_once: 'Paid — one view', paid_view_multiple: 'Paid — multiple views', on_request: 'On request' }[m] ?? m}</option>)}</select></label>
        {!r.asset ? <div>
          <label htmlFor={'title-file-' + r.key}>Restricted file<RequiredMark /></label>
          <input id={'title-file-' + r.key} aria-required="true" aria-describedby={r.error ? 'title-file-error-' + r.key : undefined} className={field} type="file" accept={uploadReady ? capability?.file?.allowedMimeTypes.join(',') : undefined} disabled={locked || r.uncertain || !uploadReady} onChange={e => update(r.key, { file: e.target.files?.[0] ?? null, error: '' })} />
          <NotificationMessage message={r.error} />
        </div> : null}
      </div>
      <NotificationMessage message={r.asset && Date.parse(r.asset.expiresAt) <= Date.now() ? 'This staged file has expired. Remove it and add the file again.' : null} />
      {r.asset ? <p role="status" className="text-sm text-emerald-700">Staged · {r.asset.originalFileName} · {Math.ceil(r.asset.fileSizeBytes / 1024)} KB · Expires {new Date(r.asset.expiresAt).toLocaleString()} · {r.asset.contentValidation?.state ?? 'Validation pending'}</p> : null}
      {r.attachUnknown ? <button type="button" className={button} onClick={() => { onAttached?.(); setRows(old => old.filter(x => x.key !== r.key)); setNotice('Vault refresh requested. Check its current records before attaching another document.'); }}>Refresh vault and close this attempt</button> : r.uncertain ? <button type="button" className={button} disabled={locked} onClick={() => void recover(r)}>Refresh staged uploads</button> :
        r.asset ? propertyId && Date.parse(r.asset.expiresAt) > Date.now() ? <button type="button" className={button} disabled={locked || !r.type} onClick={() => void attach(r)}>Attach to property</button> : null :
        <button type="button" className={button} disabled={locked || cooldown.seconds > 0 || !r.file || !r.type || !uploadReady || !capability?.available || !capability.authenticatorEnabled} onClick={() => void stage(r)}>{stagingKey === r.key && (working || step.busy) ? 'Staging document…' : 'Stage securely'}</button>}
      {candidates?.key === r.key ? <div role="status"><p>One matching staged file was found. Confirm it is the file you uploaded.</p>{candidates.assets.map(a => <button key={a.assetId} type="button" className={button} onClick={() => { update(r.key, { asset: a, file: null, uncertain: false, error: '' }); setCandidates(null); }}>Use {a.originalFileName}</button>)}</div> : null}
    </div>)}
    {!propertyId && rows.length > 0 ? <button type="button" disabled={locked} onClick={() => { setRows([]); setCandidates(null); setNotice('Documents removed from this form. Staged files expire automatically.'); }}>Remove all and save without documents</button> : null}
    <NotificationMessage message={!step.challenge ? step.error : null} />
    <StepUpDialog challenge={step.challenge} busy={step.busy || working} error={step.error} onCancel={() => { setStagingKey(null); step.cancel(); }} onSubmit={complete} />
  </section>;
}
