import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../contexts/AuthContext';
import { ApiRequestError } from '../../lib/axios';
import { PROFILE_STRUCTURES_BY_KIND, profileService, type AccountProfileSummary, type CreateProfileKind, type ProfileStructure } from '../../services/profileService';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import Button from '../ui/Button';

const profileKinds: Array<{ value: CreateProfileKind; label: string }> = [
  { value: 'buyer', label: 'Buyer' }, { value: 'owner', label: 'Owner' },
  { value: 'agency', label: 'Agency' }, { value: 'developer', label: 'Developer' },
  { value: 'legal_partner', label: 'Legal Partner' },
  { value: 'engineering_survey_partner', label: 'Engineering & Survey Partner' },
  { value: 'inspection_partner', label: 'Inspection Partner' },
  { value: 'valuation_partner', label: 'Valuation Partner' },
  { value: 'buyers_agent', label: "Buyer’s Agent" }, { value: 'sellers_agent', label: "Seller’s Agent" },
];

const inputClass = 'mt-2 block min-h-12 w-full rounded-xl border border-outline-variant/35 bg-white px-3.5 py-2.5 text-sm font-normal text-on-surface transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-surface-container-low disabled:text-secondary';

export default function AddProfileDialog({ onClose, onOpen }: {
  onClose: () => void; onOpen: (profile: AccountProfileSummary) => Promise<void>;
}) {
  const { profiles, refreshProfiles, activeProfile } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const operation = useRef<{ signature: string; key: string } | null>(null);
  const [kind, setKind] = useState<CreateProfileKind | ''>('');
  const [structure, setStructure] = useState<ProfileStructure | ''>('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [created, setCreated] = useState<AccountProfileSummary | null>(null);
  const [error, setError] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [refreshWarning, setRefreshWarning] = useState(false);
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const availableStructures = kind ? PROFILE_STRUCTURES_BY_KIND[kind].filter((s) => !unavailable.includes(kind + ':' + s)) : [];
  const existing = conflict && kind ? profiles.find((p) => p.kind === kind && (kind === 'buyer' || p.structure === structure)) : undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = overflow; previous?.focus(); };
  }, []);

  const refresh = async () => {
    try { await refreshProfiles(); setRefreshWarning(false); }
    catch { setRefreshWarning(true); }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || created) return;
    setAttempted(true);
    if (!kind || !structure || !availableStructures.includes(structure) || !name.trim() || name.trim().length > 120) return;
    const payload = { kind, structure, name: name.trim() };
    const signature = JSON.stringify(payload);
    if (operation.current?.signature !== signature) operation.current = { signature, key: 'profile_' + crypto.randomUUID() };
    setBusy(true); setError(''); setConflict(false);
    try {
      const result = await profileService.create({ ...payload, operationKey: operation.current.key });
      setCreated(result.profile);
      await refresh();
    } catch (raw) {
      const code = raw instanceof ApiRequestError ? raw.code : undefined;
      if (code === 'CONFLICT_PROFILE_EXISTS') {
        setConflict(true);
        setError(kind === 'buyer' ? 'This sign-in already has a Buyer workspace. You can open it from your profile menu.' : apiErrorMessage(raw, 'This profile already exists.'));
        await refresh();
      } else if (code === 'FEATURE_PROFILE_TYPE_UNAVAILABLE') {
        setUnavailable((old) => [...old, kind + ':' + structure]);
        setStructure('');
        setError(apiErrorMessage(raw, 'This profile type and structure are unavailable. Choose another option.'));
      } else if (code === 'AUTH_CONTACT_VERIFICATION_REQUIRED') {
        setError('Verify the contact details required for your account before creating another workspace.');
      } else {
        setError(apiErrorMessage(raw, 'We could not confirm workspace creation. Refresh your profiles before trying again.'));
        if (!(raw instanceof ApiRequestError) || !raw.status || raw.status >= 500) await refresh();
      }
    } finally { setBusy(false); }
  };

  const open = async (profile: AccountProfileSummary) => {
    if (opening) return;
    setOpening(true); setError('');
    try { await onOpen(profile); }
    catch (raw) { setError(apiErrorMessage(raw, 'We could not open this workspace. Please try again.')); }
    finally { setOpening(false); }
  };

  return createPortal(<dialog ref={dialogRef} aria-labelledby="add-profile-title" aria-describedby="add-profile-description"
    className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-outline-variant/25 bg-white p-0 text-on-surface shadow-2xl backdrop:bg-slate-950/45"
    onCancel={(event) => { event.preventDefault(); if (!busy && !opening) onClose(); }}>
    <div>
      <header className="flex items-start justify-between gap-3 border-b border-outline-variant/20 bg-surface-container-low px-5 py-5 sm:px-7 sm:py-6">
        <div className="flex items-center gap-3.5">
          <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-primary/15 bg-white text-primary shadow-sm"><span className="material-symbols-outlined text-2xl">{created ? 'check_circle' : 'workspaces'}</span></span>
          <div><p className="text-[11px] font-bold uppercase tracking-[0.16em] text-secondary">Workspace settings</p>
            <h2 id="add-profile-title" className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">{created ? 'Workspace created' : 'Add another profile'}</h2></div>
        </div>
        <button type="button" aria-label="Close add profile" disabled={busy || opening} onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-outline-variant/20 bg-white text-secondary transition hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><span aria-hidden="true" className="material-symbols-outlined">close</span></button>
      </header>
      <div className="space-y-5 px-5 py-5 sm:px-7 sm:py-6">
      <div className="flex items-start gap-3 rounded-xl border border-primary/15 bg-surface-container-low p-4">
        <span aria-hidden="true" className="material-symbols-outlined mt-0.5 text-xl text-primary">info</span>
        <p id="add-profile-description" className="text-sm leading-6 text-on-surface">Each profile is a separate REALTIQ workspace under this sign-in. Creating one will not change or move anything in your current workspace. You can switch between profiles from the profile menu.</p>
      </div>
      {error ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {refreshWarning ? <div className="rounded-lg bg-amber-50 p-3 text-sm" role="status">Your profile list could not be refreshed. <button type="button" className="font-bold underline" onClick={() => void refresh()}>Refresh profiles</button></div> : null}
      {created ? <div className="space-y-4">
        <div role="status" className="rounded-xl border border-primary/15 bg-surface-container-low p-5"><p className="font-bold">Your new workspace is ready.</p><p className="mt-1 text-sm">{created.name} · {profileKinds.find((item) => item.value === created.kind)?.label ?? created.kind}</p><p className="mt-2 text-sm text-secondary">Verification and access to features are checked separately.</p></div>
        <div className="flex flex-col-reverse gap-2 border-t border-outline-variant/20 pt-5 sm:flex-row sm:justify-end"><Button type="button" variant="secondary" disabled={opening} onClick={onClose}>Stay in current workspace</Button><Button type="button" loading={opening} onClick={() => void open(created)}>Open new workspace</Button></div>
      </div> : <>
        <p className="text-sm leading-6 text-secondary">Each profile has its own role, verification status, records and settings. Personal identity checks may be reused across your profiles. Company and cooperative checks apply to the relevant organization profile.</p>
        <form noValidate onSubmit={(event) => void submit(event)} className="space-y-5">
          <div className="border-t border-outline-variant/20 pt-5">
            <h3 className="text-base font-bold tracking-tight">Workspace details</h3>
            <p className="mt-1 text-sm text-secondary">Choose the role and structure for your new workspace.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold">Profile type
            <select className={inputClass} value={kind} aria-invalid={attempted && !kind} onChange={(event) => {
              const next = event.target.value as CreateProfileKind | '';
              setKind(next); setStructure(next ? PROFILE_STRUCTURES_BY_KIND[next].find((s) => !unavailable.includes(next + ':' + s)) ?? '' : '');
              setError(''); setConflict(false);
            }}>
              <option value="">Select a profile type</option>
              {profileKinds.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            {attempted && !kind ? <span className="mt-1 block text-xs text-red-700">Choose a profile type.</span> : null}
          </label>
          <label className="block text-sm font-semibold">Structure
            <select className={inputClass} disabled={!kind || !availableStructures.length} value={structure} aria-invalid={attempted && !structure} onChange={(event) => { setStructure(event.target.value as ProfileStructure); setError(''); setConflict(false); }}>
              {!structure ? <option value="">Select a structure</option> : null}
              {availableStructures.map((option) => <option key={option} value={option}>{option[0].toUpperCase() + option.slice(1)}</option>)}
            </select>
            {attempted && !structure ? <span className="mt-1 block text-xs text-red-700">Choose an available structure.</span> : null}
          </label>
          </div>
          {kind ? <p className="rounded-xl border border-outline-variant/20 bg-surface-container-low p-3.5 text-sm leading-6 text-secondary">
            {kind === 'buyer' ? (activeProfile?.kind === 'owner' ? 'This creates a separate Buyer workspace. It will not be added inside your Owner workspace.' : 'This creates a separate Buyer workspace. It will not be added inside your current workspace.')
              : 'This creates a separate ' + (profileKinds.find((item) => item.value === kind)?.label ?? '') + ' workspace.'}
          </p> : null}
          <div className="text-sm font-semibold">
            <label htmlFor="workspace-name">Workspace name</label>
            <input id="workspace-name" className={inputClass} value={name} maxLength={120} required aria-invalid={attempted && !name.trim()} aria-describedby="workspace-name-help" onChange={(event) => setName(event.target.value)} />
            <span id="workspace-name-help" className="mt-1 block text-xs font-normal text-secondary">This name identifies the new profile in your profile menu.</span>
            {attempted && !name.trim() ? <span className="mt-1 block text-xs text-red-700">Enter a workspace name.</span> : null}
          </div>
          <p className="text-xs leading-5 text-secondary">Creating a workspace does not verify it or unlock features. Verification and feature access are checked separately.</p>
          {existing ? <Button type="button" variant="secondary" disabled={opening} onClick={() => void open(existing)}>Open existing workspace</Button> : null}
          <div className="flex flex-col-reverse gap-2 border-t border-outline-variant/20 pt-5 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy || opening}>Cancel</Button>
            <Button type="submit" loading={busy} loadingLabel="Creating workspace…" disabled={busy || opening}>Create workspace</Button>
          </div>
        </form>
      </>}
      </div>
    </div>
  </dialog>, document.body);
}
