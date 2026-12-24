import { useEffect, useState } from 'react';
import {
  locationService,
  locationSuggestionFailureMessage,
  type GazetteerStatus,
  type LocationCascadeSelection,
  type LocationSuggestion,
  type LocationSuggestionLevel,
  type LocationSearchScope,
} from '../../services/locationService';
import LocationSuggestionInput from './LocationSuggestionInput';
import NotificationMessage from '../ui/NotificationMessage';

const levels: LocationSuggestionLevel[] = ['state', 'lga', 'area', 'estate'];
const labels: Record<LocationSuggestionLevel, string> = {
  state: 'State',
  lga: 'Local Government Area',
  area: 'Area',
  estate: 'Gated estate',
};

interface LocationCascadeFieldsProps {
  initialIds?: Partial<Record<LocationSuggestionLevel, string>>;
  initialLabels?: Partial<Record<LocationSuggestionLevel, string>>;
  className?: string;
  includeEstate?: boolean;
  scope?: LocationSearchScope;
  onChange: (selection: LocationCascadeSelection, labels: Partial<Record<LocationSuggestionLevel, string>>) => void;
}

const LocationCascadeFields = ({ initialIds = {}, initialLabels = {}, className = '', includeEstate = true, scope = 'directory', onChange }: LocationCascadeFieldsProps) => {
  const [selection, setSelection] = useState<LocationCascadeSelection>({});
  const [text, setText] = useState<Partial<Record<LocationSuggestionLevel, string>>>(initialLabels);
  const [status, setStatus] = useState<GazetteerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [error, setError] = useState('');
  const [resolvingSaved, setResolvingSaved] = useState(false);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setLoadingStatus(true);
    void locationService.gazetteerStatus(controller.signal)
      .then(async (response) => {
        if (!current) return;
        setStatus(response);
        if (response.state !== 'configured') {
          setError(locationSuggestionFailureMessage(new Error(response.errorCode ?? 'Location choices are unavailable right now. Please try again later.')));
          return;
        }
        setResolvingSaved(true);
        const resolved: LocationCascadeSelection = {};
        let stale = false;
        for (const level of ['state', 'lga'] as const) {
          const id = initialIds[level];
          if (!id) {
            if ((level === 'state' || level === 'lga') && initialLabels[level]) stale = true;
            continue;
          }
          const parentLevel = levels[levels.indexOf(level) - 1];
          const parent = parentLevel ? resolved[parentLevel] : undefined;
          if (level !== 'state' && !parent) { stale = true; continue; }
          try {
            const result = await locationService.resolve(id, controller.signal, scope);
            if (result.location.level !== level || (level !== 'state' && result.location.parentId !== parent?.id)) { stale = true; continue; }
            resolved[level] = result.location;
          } catch {
            stale = true;
          }
        }
        if (!current) return;
        setSelection(resolved);
        setText(Object.fromEntries(levels.flatMap((level) => resolved[level] ? [[level, resolved[level]!.name]] : initialLabels[level] ? [[level, initialLabels[level]!]] : [])));
        onChange(resolved, Object.fromEntries(levels.flatMap((level) => resolved[level] ? [[level, resolved[level]!.name]] : initialLabels[level] ? [[level, initialLabels[level]!]] : [])));
        if (stale) setError('A saved location could not be confirmed in the current directory. Select it again from current suggestions before saving.');
      })
      .catch((raw: unknown) => { if (current) setError(locationSuggestionFailureMessage(raw)); })
      .finally(() => { if (current) { setLoadingStatus(false); setResolvingSaved(false); } });
    return () => { current = false; controller.abort(); };
  // These are initial persisted values; the user’s subsequent selections are handled below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeText = (level: LocationSuggestionLevel, value: string) => {
    const index = levels.indexOf(level);
    const nextSelection = { ...selection };
    const nextText = { ...text, [level]: value };
    for (const child of levels.slice(index)) {
      delete nextSelection[child];
      if (child !== level) delete nextText[child];
    }
    setSelection(nextSelection);
    setText(nextText);
    setError('');
    onChange(nextSelection, nextText);
  };

  const choose = (level: LocationSuggestionLevel, suggestion: LocationSuggestion) => {
    if (typeof suggestion.revision !== 'number') {
      setError('The location list has changed. Search again before saving.');
      return;
    }
    const nextSelection: LocationCascadeSelection = { ...selection, [level]: { ...suggestion, revision: suggestion.revision } };
    const nextText = { ...text, [level]: suggestion.name };
    const index = levels.indexOf(level);
    for (const child of levels.slice(index + 1)) {
      delete nextSelection[child];
      delete nextText[child];
    }
    setSelection(nextSelection);
    setText(nextText);
    setError('');
    onChange(nextSelection, nextText);
  };

  const enabled = status?.state === 'configured' && !loadingStatus;
  return <fieldset className={className}>
    <legend className="mb-2 text-xs font-bold uppercase tracking-widest text-secondary">Location directory</legend>
    {loadingStatus ? <p role="status" className="mb-2 text-xs text-secondary">Checking the current location directory…</p> : null}
    <NotificationMessage kind="warning" message={status && status.state !== 'configured' ? 'Location choices are temporarily unavailable. Your saved details are kept. Please try again later.' : null} />
    <div className="grid gap-3 sm:grid-cols-2">
      {levels.map((level, index) => {
        const parentLevel = levels[index - 1];
        const parentId = parentLevel ? selection[parentLevel]?.id : undefined;
        const visible = level !== 'estate' || (includeEstate && (Boolean(text.area?.trim()) || Boolean(initialIds.estate || initialLabels.estate)));
        if (!visible) return null;
        if (level === 'area' || level === 'estate') {
          const canEnter = level === 'area' ? Boolean(selection.lga) : Boolean(text.area?.trim());
          return <label key={level} className="space-y-1 text-xs font-bold text-secondary">
            <span>{level === 'estate' ? 'Estate name' : 'Area'}</span>
            <input type="text" value={text[level] ?? ''} maxLength={120} disabled={!canEnter}
              placeholder={level === 'area' ? 'Enter the area name' : 'Enter the estate name'}
              onChange={(event) => changeText(level, event.target.value)}
              className="w-full rounded-lg bg-surface-container-low px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60" />
          </label>;
        }
        return <div key={level}>
          <span className="mb-1 block text-xs font-bold text-secondary">{labels[level]}</span>
          <LocationSuggestionInput
            label={labels[level]}
            level={level}
            value={text[level] ?? ''}
            parentId={parentId}
            scope={scope}
            enabled={enabled && (level === 'state' || Boolean(parentId))}
            onChange={(value) => changeText(level, value)}
            onSelect={(suggestion) => choose(level, suggestion)}
            className="w-full rounded-lg bg-surface-container-low px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>;
      })}
    </div>
    {resolvingSaved ? <p role="status" className="mt-2 text-xs text-secondary">Rechecking saved locations against the active directory…</p> : null}
    <NotificationMessage message={error} />
    <p className="mt-2 text-[11px] text-secondary">Choose a state and local government area from the directory, then enter the area name. Changing a parent clears its child details.</p>
  </fieldset>;
};

export default LocationCascadeFields;
